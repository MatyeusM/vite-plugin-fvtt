import fs from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import path from 'node:path'

import { Server as FakeFoundry, type Socket as UpstreamSocket } from 'socket.io'
import { io as browserIO, type Socket as BrowserSocket } from 'socket.io-client'
import { defineConfig, type ViteDevServer } from 'vite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import foundryVTT from '../src/index'
import { CSS, JS, LANGUAGE, MANIFEST } from './fixture-data'
import {
  createTestFiles,
  createTestServer,
  generateTemporaryDirectory,
  stopTestServer,
  writeManifest,
} from './test-utilities'

const TEMPORARY_TEST_DIRECTORY = generateTemporaryDirectory()
const UPSTREAM_PORT = 32100
const DEV_PORT = UPSTREAM_PORT + 1

const testContext = {
  server: undefined as ViteDevServer | undefined,
  upstream: undefined as FakeFoundry | undefined,
  upstreamSocket: undefined as UpstreamSocket | undefined,
  browser: undefined as BrowserSocket | undefined,
}

async function startFakeUpstream(): Promise<void> {
  const http = createHttpServer()
  const upstream = new FakeFoundry(http)
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject)
    http.listen(UPSTREAM_PORT, () => resolve())
  })
  upstream.on('connection', socket => {
    testContext.upstreamSocket = socket
  })
  testContext.upstream = upstream
}

async function createProxyServer(): Promise<void> {
  const config = defineConfig({
    plugins: [await foundryVTT()],
    build: { lib: { entry: './src/main.js' } },
  })
  testContext.server = await createTestServer(config)
}

/** Recursive rather than a loop, to satisfy `no-await-in-loop`. */
async function waitFor(condition: () => boolean, deadline = Date.now() + 30_000): Promise<void> {
  if (condition()) return
  if (Date.now() > deadline) throw new Error('Timed out waiting for condition')
  await new Promise<void>(resolve => {
    setTimeout(() => resolve(), 50)
  })
  return waitFor(condition, deadline)
}

async function connectBrowser(): Promise<void> {
  const browser = browserIO(`http://localhost:${DEV_PORT}`, { transports: ['websocket'] })
  await waitFor(() => browser.connected)
  testContext.browser = browser
}

beforeEach(async () => {
  vi.spyOn(process, 'cwd').mockReturnValue(TEMPORARY_TEST_DIRECTORY)
  await createTestFiles(TEMPORARY_TEST_DIRECTORY, { ...JS, ...CSS, ...LANGUAGE })
  await writeManifest(MANIFEST, TEMPORARY_TEST_DIRECTORY, true)
  await fs.writeFile(
    path.join(TEMPORARY_TEST_DIRECTORY, '.env.foundryvtt'),
    'FOUNDRY_URL=localhost\nFOUNDRY_PORT=32100',
  )
  await startFakeUpstream()
  await createProxyServer()
  await connectBrowser()
  await waitFor(() => testContext.upstreamSocket !== undefined)
}, 120_000)

afterEach(async () => {
  testContext.browser?.close()
  testContext.upstream?.close()
  if (testContext.server) await stopTestServer(testContext.server)
  testContext.server = undefined
  testContext.upstream = undefined
  testContext.upstreamSocket = undefined
  testContext.browser = undefined
  await fs.rm(TEMPORARY_TEST_DIRECTORY, { recursive: true, force: true })
  vi.restoreAllMocks()
}, 60_000)

describe('socket proxy without ack', () => {
  it('forwards browser events with the original arguments', { timeout: 60_000 }, async () => {
    const received: Array<Array<unknown>> = []
    testContext.upstreamSocket?.onAny((...args: Array<unknown>) => {
      received.push(args)
    })
    testContext.browser?.emit('cursor-move', { x: 1, y: 2 })

    await waitFor(() => received.length === 1)
    expect(received[0]).toEqual(['cursor-move', { x: 1, y: 2 }])
  })

  it('forwards Foundry events with the original arguments', { timeout: 60_000 }, async () => {
    const received: Array<Array<unknown>> = []
    testContext.browser?.onAny((...args: Array<unknown>) => {
      received.push(args)
    })
    testContext.upstreamSocket?.emit('chat-message', { text: 'hello' })

    await waitFor(() => received.length === 1)
    expect(received[0]).toEqual(['chat-message', { text: 'hello' }])
  })
})

describe('socket proxy with ack', () => {
  it('delivers a browser-requested ack from Foundry', { timeout: 60_000 }, async () => {
    testContext.upstreamSocket?.on(
      'roll',
      (payload: unknown, acknowledge: (...values: unknown[]) => void) => {
        acknowledge({ success: true, payload }, 2)
      },
    )
    const response = await new Promise<unknown>(resolve => {
      testContext.browser?.emit('roll', { dice: '1d20' }, (...values: unknown[]) => {
        resolve(values)
      })
    })
    expect(response).toEqual([{ success: true, payload: { dice: '1d20' } }, 2])
  })

  it('delivers a Foundry-requested ack from the browser', { timeout: 60_000 }, async () => {
    testContext.browser?.on(
      'query',
      (payload: unknown, acknowledge: (...values: unknown[]) => void) => {
        acknowledge({ echo: payload }, 3)
      },
    )
    const response = await new Promise<unknown>(resolve => {
      testContext.upstreamSocket?.emit('query', { ping: 1 }, (...values: unknown[]) => {
        resolve(values)
      })
    })
    expect(response).toEqual([{ echo: { ping: 1 } }, 3])
  })
})

describe('socket proxy binary forwarding', () => {
  it('forwards binary payloads from the browser to Foundry', { timeout: 60_000 }, async () => {
    let received: unknown
    testContext.upstreamSocket?.on(
      'upload',
      (payload: unknown, acknowledge: (value: unknown) => void) => {
        received = payload
        acknowledge({ received: true })
      },
    )

    const response = await new Promise<unknown>(resolve => {
      testContext.browser?.emit('upload', Buffer.from('hello-binary'), (value: unknown) => {
        resolve(value)
      })
    })
    expect(response).toEqual({ received: true })
    expect(Buffer.isBuffer(received)).toBe(true)
    expect((received as Buffer).toString()).toBe('hello-binary')
  })

  it('forwards binary payloads from Foundry to the browser', { timeout: 60_000 }, async () => {
    const received = new Promise<unknown>(resolve => {
      testContext.browser?.on('download', (payload: unknown) => {
        resolve(payload)
      })
    })
    testContext.upstreamSocket?.emit('download', Buffer.from('from-upstream'))

    const payload = await received
    expect(Buffer.isBuffer(payload)).toBe(true)
    expect((payload as Buffer).toString()).toBe('from-upstream')
  })
})

describe('socket proxy template interception', () => {
  it('serves a local template instead of forwarding', { timeout: 60_000 }, async () => {
    const templateDirectory = path.join(TEMPORARY_TEST_DIRECTORY, 'public/templates')
    await fs.mkdir(templateDirectory, { recursive: true })
    await fs.writeFile(path.join(templateDirectory, 'probe.hbs'), '<p>probe</p>')

    const response = await new Promise<unknown>(resolve => {
      testContext.browser?.emit(
        'template',
        'systems/test-id/templates/probe.hbs',
        (value: unknown) => {
          resolve(value)
        },
      )
    })
    expect(response).toEqual({ html: '<p>probe</p>', success: true })
  })

  it(
    'forwards non-template paths upstream instead of serving local files',
    { timeout: 60_000 },
    async () => {
      testContext.upstreamSocket?.on(
        'template',
        (requestedPath: unknown, acknowledge: (value: unknown) => void) => {
          acknowledge({ forwarded: requestedPath })
        },
      )

      const requested = 'systems/test-id/.env.foundryvtt'
      const response = await new Promise<unknown>(resolve => {
        testContext.browser?.emit('template', requested, (value: unknown) => {
          resolve(value)
        })
      })
      expect(response).toEqual({ forwarded: requested })
    },
  )
})
