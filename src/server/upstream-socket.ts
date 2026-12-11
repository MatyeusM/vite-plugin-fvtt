import { WebSocket } from 'ws'

import { encodePacket, parsePacket, rawDataToBuffer, reconstruct } from './socket-codec'

type AckCallback = (...response: unknown[]) => void
type AnyHandler = (event: string, ...args: unknown[]) => void
type ConnectHandler = () => void
type ErrorHandler = (error: Error) => void

export interface UpstreamSocketOptions {
  headers: Record<string, string>
  query: Record<string, string | string[] | undefined>
}

interface PendingBinaryPacket {
  type: string
  id?: number
  data: unknown
  buffers: Buffer[]
  remaining: number
}

/**
 * Minimal Engine.IO/Socket.IO client for the single upstream connection to Foundry, over `ws`.
 * Replaces `socket.io-client`: its `engine.io-client` pins a vulnerable `ws`, and a published
 * package cannot force patched transitives on consumers (overrides are root-only). This covers
 * exactly what the proxy needs — connect with forwarded query/headers, bidirectional event and
 * ack forwarding (binary included), ping/pong, and reconnect with backoff.
 */
export class UpstreamSocket {
  readonly #url: string
  readonly #headers: Record<string, string>
  #ws: WebSocket | undefined = undefined
  #connected = false
  #closed = false
  #attempt = 0
  #timer: ReturnType<typeof setTimeout> | undefined = undefined
  #nextAckId = 0
  #pendingAcks = new Map<number, AckCallback>()
  #queue: Array<string | Buffer> = []
  #connectHandlers = new Set<ConnectHandler>()
  #errorHandlers = new Set<ErrorHandler>()
  #anyHandlers = new Set<AnyHandler>()
  #binaryPacket: PendingBinaryPacket | undefined = undefined

  constructor(url: string, options: UpstreamSocketOptions) {
    this.#headers = options.headers
    const wsUrl = new URL(url)
    wsUrl.protocol = 'ws:'
    wsUrl.pathname = '/socket.io/'
    wsUrl.searchParams.set('EIO', '4')
    wsUrl.searchParams.set('transport', 'websocket')
    for (const [key, value] of Object.entries(options.query)) {
      if (key === 'EIO' || key === 'transport' || key === 'sid') continue
      for (const entry of [value].flat())
        if (entry !== undefined) wsUrl.searchParams.append(key, entry)
    }
    this.#url = wsUrl.toString()
    this.#connect()
  }

  onConnect(handler: ConnectHandler): void {
    this.#connectHandlers.add(handler)
  }

  onConnectError(handler: ErrorHandler): void {
    this.#errorHandlers.add(handler)
  }

  onAny(handler: AnyHandler): void {
    this.#anyHandlers.add(handler)
  }

  emit(event: string, ...args: unknown[]): void {
    const maybeAck = args.at(-1)
    const ack = typeof maybeAck === 'function' ? (args.pop() as AckCallback) : undefined
    let id: number | undefined
    if (ack) {
      id = this.#nextAckId++
      this.#pendingAcks.set(id, ack)
    }
    this.#send(encodePacket('2', id, [event, ...args]))
  }

  close(): void {
    this.#closed = true
    if (this.#timer) clearTimeout(this.#timer)
    if (this.#connected) this.#sendRaw('41')
    this.#connected = false
    this.#ws?.close()
    this.#pendingAcks.clear()
    this.#queue = []
  }

  #connect(): void {
    const ws = new WebSocket(this.#url, { headers: this.#headers })
    this.#ws = ws
    ws.on('message', (data, isBinary) => this.#onMessage(data, isBinary))
    ws.on('error', error => {
      for (const handler of this.#errorHandlers) handler(error)
    })
    ws.on('close', () => this.#onClose())
  }

  #onClose(): void {
    this.#connected = false
    this.#pendingAcks.clear()
    this.#binaryPacket = undefined
    if (this.#closed) return
    const delay = Math.min(1000 * 2 ** this.#attempt, 5000)
    this.#attempt++
    this.#timer = setTimeout(() => {
      if (!this.#closed) this.#connect()
    }, delay)
  }

  #sendRaw(frame: string | Buffer): void {
    if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(frame)
  }

  #send(frames: Array<string | Buffer>): void {
    if (this.#connected) {
      for (const frame of frames) this.#sendRaw(frame)
    } else {
      this.#queue.push(...frames)
    }
  }

  #flushQueue(): void {
    const queued = this.#queue
    this.#queue = []
    for (const frame of queued) this.#sendRaw(frame)
  }

  #onMessage(data: string | Buffer | ArrayBuffer | Buffer[], isBinary: boolean): void {
    // ws delivers text frames as Buffers too (under the default binaryType), so the
    // frame's binary flag — not the JS type — decides text packet vs binary attachment.
    if (typeof data === 'string' || !isBinary) {
      const text = typeof data === 'string' ? data : rawDataToBuffer(data).toString('utf8')
      for (const packet of text.split('\u001E')) if (packet) this.#onEnginePacket(packet)
      return
    }
    this.#onBinaryFrame(rawDataToBuffer(data))
  }

  #onEnginePacket(packet: string): void {
    switch (packet.charAt(0)) {
      case '0':
        // Engine.IO handshake done: join the default namespace (auth rides URL + headers).
        this.#sendRaw('40')
        break
      case '1':
        this.#ws?.close()
        break
      case '2':
        this.#sendRaw('3')
        break
      case '4':
        this.#onSocketPacket(packet.slice(1))
        break
      default:
        break
    }
  }

  #onSocketPacket(str: string): void {
    const parsed = parsePacket(str)
    if (!parsed) return
    if (parsed.type === '5' || parsed.type === '6') {
      this.#binaryPacket = {
        type: parsed.type === '5' ? '2' : '3',
        id: parsed.id,
        data: parsed.data,
        buffers: [],
        remaining: parsed.attachments,
      }
      if (parsed.attachments === 0) this.#completeBinaryPacket()
      return
    }
    this.#deliver(parsed.type, parsed.id, parsed.data)
  }

  #onBinaryFrame(buffer: Buffer): void {
    const pending = this.#binaryPacket
    if (!pending) return
    pending.buffers.push(buffer)
    pending.remaining--
    if (pending.remaining === 0) this.#completeBinaryPacket()
  }

  #completeBinaryPacket(): void {
    const pending = this.#binaryPacket
    if (!pending) return
    this.#binaryPacket = undefined
    this.#deliver(pending.type, pending.id, reconstruct(pending.data, pending.buffers))
  }

  #deliver(type: string, id: number | undefined, data: unknown): void {
    switch (type) {
      case '0': {
        this.#connected = true
        this.#attempt = 0
        this.#flushQueue()
        for (const handler of this.#connectHandlers) handler()
        break
      }
      case '1': {
        this.#connected = false
        break
      }
      case '2': {
        if (!Array.isArray(data)) break
        const [event, ...args] = data as unknown[]
        if (typeof event !== 'string') break
        const ack =
          id === undefined
            ? undefined
            : (...response: unknown[]) => this.#send(encodePacket('3', id, response))
        for (const handler of this.#anyHandlers) handler(event, ...(ack ? [...args, ack] : args))
        break
      }
      case '3': {
        if (id === undefined) break
        const ack = this.#pendingAcks.get(id)
        this.#pendingAcks.delete(id)
        if (ack) ack(...(Array.isArray(data) ? (data as unknown[]) : []))
        break
      }
      case '4': {
        const message = (data as { message?: unknown } | undefined)?.message
        const error = new Error(typeof message === 'string' ? message : 'connect_error')
        for (const handler of this.#errorHandlers) handler(error)
        break
      }
      default:
        break
    }
  }
}
