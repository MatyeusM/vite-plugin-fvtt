import type { RawData } from 'ws'

const PLACEHOLDER_KEY = '_placeholder'

export interface ParsedPacket {
  type: string
  attachments: number
  id?: number
  data: unknown
}

function isBinaryValue(value: unknown): value is ArrayBuffer | Uint8Array {
  return value instanceof ArrayBuffer || ArrayBuffer.isView(value)
}

function toBuffer(value: ArrayBuffer | Uint8Array): Buffer {
  if (Buffer.isBuffer(value)) return value
  if (value instanceof ArrayBuffer) return Buffer.from(value)
  return Buffer.from(value.buffer, value.byteOffset, value.byteLength)
}

export function rawDataToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data
  if (Array.isArray(data)) return Buffer.concat(data)
  return Buffer.from(data)
}

/** Replace binary values with numbered placeholders, mirroring socket.io-parser. */
function deconstruct(value: unknown, buffers: Buffer[], fromToJSON = false): unknown {
  if (isBinaryValue(value)) {
    buffers.push(toBuffer(value))
    return { [PLACEHOLDER_KEY]: true, num: buffers.length - 1 }
  }
  if (Array.isArray(value)) return value.map(entry => deconstruct(entry, buffers))
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const withToJSON = value as { toJSON?: () => unknown }
    if (!fromToJSON && typeof withToJSON.toJSON === 'function')
      return deconstruct(withToJSON.toJSON(), buffers, true)
    const result: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) result[key] = deconstruct(entry, buffers)
    return result
  }
  return value
}

/** Inverse of `deconstruct`, applied to freshly parsed JSON. */
export function reconstruct(value: unknown, buffers: Buffer[]): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(entry => reconstruct(entry, buffers))
  const record = value as Record<string, unknown>
  if (record[PLACEHOLDER_KEY] === true) {
    const num = record.num
    return typeof num === 'number' && buffers[num] ? buffers[num] : value
  }
  const result: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(record)) result[key] = reconstruct(entry, buffers)
  return result
}

/** Encode a socket.io EVENT (`2`) or ACK (`3`) packet as Engine.IO frames. */
export function encodePacket(
  type: '2' | '3',
  id: number | undefined,
  data: unknown[],
): Array<string | Buffer> {
  const buffers: Buffer[] = []
  const payload = deconstruct(data, buffers)
  const idPart = id === undefined ? '' : String(id)
  if (buffers.length === 0) return [`4${type}${idPart}${JSON.stringify(payload)}`]
  const binaryType = type === '2' ? '5' : '6'
  const header = `4${binaryType}${buffers.length}-${idPart}${JSON.stringify(payload)}`
  return [header, ...buffers]
}

export function parsePacket(str: string): ParsedPacket | undefined {
  const type = str.charAt(0)
  let rest = str.slice(1)
  let attachments = 0
  if (type === '5' || type === '6') {
    const dash = rest.indexOf('-')
    if (dash < 0) return undefined
    attachments = Number(rest.slice(0, dash))
    rest = rest.slice(dash + 1)
  }
  if (rest.startsWith('/')) {
    const comma = rest.indexOf(',')
    if (comma < 0 || rest.slice(0, comma) !== '/') return undefined
    rest = rest.slice(comma + 1)
  }
  const idMatch = /^(\d*)/u.exec(rest)
  const idText = idMatch?.[1] ?? ''
  const json = rest.slice(idText.length)
  let data: unknown
  if (json) {
    try {
      data = JSON.parse(json) as unknown
    } catch {
      return undefined
    }
  }
  return { type, attachments, id: idText ? Number(idText) : undefined, data }
}
