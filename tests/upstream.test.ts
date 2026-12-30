import type { Socket as Browser } from 'socket.io'
import { Manager } from 'socket.io-client'
import { afterEach, expect, it, vi } from 'vitest'

import { bindProxy } from '../src/server/socket-proxy'

afterEach(() => {
  vi.restoreAllMocks()
})

function fixture() {
  // Exercise the real Socket.IO buffers and callbacks without opening a network listener.
  vi.spyOn(Manager.prototype, 'open').mockReturnThis()
  const send = vi.spyOn(Manager.prototype, '_packet').mockImplementation(() => {})
  const browser = {
    handshake: {
      headers: { cookie: 'session=test' },
      query: { session: 'test', sid: 'old', transport: 'polling', EIO: '4' },
    },
    conn: { close: vi.fn<() => void>() },
    onAny: vi.fn<(handler: (event: string, ...args: unknown[]) => Promise<void>) => void>(),
    on: vi.fn<(event: string, handler: () => void) => void>(),
    emit: vi.fn<(event: string, ...args: unknown[]) => void>(),
  }
  const upstream = bindProxy('http://localhost:30000', browser as unknown as Browser)
  const [forward] = browser.onAny.mock.calls[0]
  const manager = upstream.io as unknown as { emit: (event: string, data: unknown) => void }
  const connect = () => manager.emit('packet', { type: 0, nsp: '/', data: { sid: 'fresh' } })
  return { upstream, browser, send, forward, manager, connect }
}

it('keeps session information and starts an independent websocket transport', () => {
  const { upstream } = fixture()
  expect(upstream.io.opts).toMatchObject({
    query: { session: 'test' },
    extraHeaders: { cookie: 'session=test' },
    transports: ['websocket'],
    forceNew: true,
  })
  expect(upstream.io.opts.query).not.toHaveProperty('sid')
})

it('preserves queued multi-value acknowledgements and never replays sent mutations', async () => {
  const { forward, send, connect, manager } = fixture()
  const ack = vi.fn<(...values: unknown[]) => void>()
  await forward('roll', 1, ack)
  manager.emit('close', 'transport close')
  connect()
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: 0, data: ['roll', 1] }))
  manager.emit('packet', { type: 3, nsp: '/', id: 0, data: [1, 2] })
  expect(ack).toHaveBeenCalledWith(1, 2)
  manager.emit('close', 'transport close')
  connect()
  expect(send).toHaveBeenCalledTimes(1)
})

it('preserves multi-value browser responses and ignores stale responses after reconnect', () => {
  const { browser, connect, manager, send } = fixture()
  connect()
  for (const id of [1, 2]) manager.emit('packet', { type: 2, nsp: '/', id, data: ['query'] })
  const [first, second] = browser.emit.mock.calls
  const answer = first[1] as (...args: unknown[]) => void
  const late = second[1] as (...args: unknown[]) => void
  answer('yes', 2)
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: 1, data: ['yes', 2] }))
  manager.emit('close', 'transport close')
  connect()
  late('old')
  expect(send).toHaveBeenCalledTimes(1)
})

it('limits the disconnected queue and closes the browser transport on overflow', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { forward, browser, upstream } = fixture()
  await Promise.all(Array.from({ length: 257 }, () => forward('upload', Buffer.from('ok'))))
  expect(upstream.sendBuffer).toHaveLength(256)
  expect(browser.conn.close).toHaveBeenCalledOnce()
})

it('closes the browser transport when Foundry rejects the namespace', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { browser, manager } = fixture()
  manager.emit('packet', { type: 4, nsp: '/', data: { message: 'world unavailable' } })
  expect(browser.conn.close).toHaveBeenCalledOnce()
})

it('stops forwarding and closes the client when the browser leaves', async () => {
  const { browser, upstream, forward, connect, send } = fixture()
  connect()
  const [, disconnect] = browser.on.mock.calls[0]
  disconnect()
  expect(upstream.active).toBe(false)
  await forward('refresh')
  expect(upstream.sendBuffer).toHaveLength(0)
  expect(send).toHaveBeenCalledTimes(1)
})
