import { Server as SocketServer, type Socket as ServerSocket } from 'socket.io'
import { io as ClientIO, type Socket as ClientSocket } from 'socket.io-client'
import { HttpServer, ViteDevServer } from 'vite'

import { context, ENVOptions } from '@/context'
import { handlebarsTracker } from '@/server/trackers/handlebars-tracker'
import * as FsUtilities from '@/utils/fs-utilities'
import * as Logger from '@/utils/logger'
import * as PathUtilities from '@/utils/path-utilities'

type Acknowledge = (...response: unknown[]) => void

function createUpstream(upstreamUrl: string, socket: ServerSocket): ClientSocket {
  // Foundry VTT 14.366+ authenticates via the session cookie instead of the query param.
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(socket.handshake.headers)) {
    if (typeof value === 'string') headers[name] = value
  }

  const query = { ...socket.handshake.query }
  for (const key of ['EIO', 'transport', 'sid']) delete query[key]
  const upstream = ClientIO(upstreamUrl, {
    transports: ['websocket'],
    upgrade: false,
    forceNew: true,
    query,
    extraHeaders: headers,
  })

  let warnedAboutUnreachable = false
  upstream.on('connect_error', error => {
    // Namespace rejection disables automatic reconnect. Start a fresh browser session.
    if (!upstream.active) socket.conn.close()
    if (warnedAboutUnreachable) return
    warnedAboutUnreachable = true
    Logger.warn(`Cannot reach Foundry VTT at ${upstreamUrl} — is it running? (${error.message})`)
  })
  upstream.on('connect', () => {
    warnedAboutUnreachable = false
  })
  return upstream
}

async function tryServeLocalTemplate(
  requestPath: unknown,
  acknowledge?: Acknowledge,
): Promise<boolean> {
  // Only Handlebars templates are intercepted; any other path forwards upstream untouched.
  if (typeof requestPath !== 'string' || !requestPath.endsWith('.hbs')) return false

  const localPath = await PathUtilities.foundryVTTUrlToLocal(requestPath)
  if (!localPath) return false

  try {
    const html = await FsUtilities.readFile(localPath)
    if (acknowledge) acknowledge({ html, success: true })
    handlebarsTracker.addFile(requestPath, localPath)
    return true
  } catch (error) {
    Logger.warn(`Failed to read local template "${localPath}", forwarding to Foundry: ${error}`)
    return false
  }
}

export function bindProxy(upstreamUrl: string, socket: ServerSocket): ClientSocket {
  const upstream = createUpstream(upstreamUrl, socket)
  let generation = 0
  let closed = false
  socket.onAny(async (event, ...parameters) => {
    const last = parameters.at(-1)
    const maybeAck = typeof last === 'function' ? last : undefined
    if (event === 'template' && (await tryServeLocalTemplate(parameters[0], maybeAck))) return
    if (closed) return
    if (upstream.sendBuffer.length >= 256) {
      Logger.warn('Foundry event queue full. Closing the browser connection so it can reconnect.')
      socket.conn.close()
      return
    }
    upstream.emit(event, ...parameters)
  })

  upstream.onAny((event, ...parameters) => {
    // Foundry may reuse an acknowledgement ID after reconnecting.
    const last = parameters.at(-1)
    if (typeof last === 'function') {
      const current = generation
      parameters[parameters.length - 1] = (...response: unknown[]) => {
        if (upstream.connected && generation === current) last(...response)
      }
    }
    socket.emit(event, ...parameters)
  })
  upstream.on('disconnect', reason => {
    generation++
    if (reason === 'io server disconnect') socket.conn.close()
  })
  socket.on('disconnect', () => {
    closed = true
    upstream.close()
  })
  return upstream
}

export default function socketProxy(server: ViteDevServer): void {
  const environment = context.env as ENVOptions
  const ioProxy = new SocketServer(server.httpServer as HttpServer, { path: '/socket.io' })
  ioProxy.on('connection', socket => {
    bindProxy(`http://${environment.foundryUrl}:${environment.foundryPort}`, socket)
  })
}
