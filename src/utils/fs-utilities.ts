import { Stats } from 'node:fs'
import fs from 'node:fs/promises'

async function checkType(p: string, isMatching: (stats: Stats) => boolean): Promise<boolean> {
  try {
    const stats = await fs.stat(p)
    return isMatching(stats)
  } catch {
    return false
  }
}

export function fileExists(p: string): Promise<boolean> {
  return checkType(p, s => s.isFile())
}

export function directoryExists(p: string): Promise<boolean> {
  return checkType(p, s => s.isDirectory())
}

export function readFile(filePath: string, encoding: BufferEncoding = 'utf8'): Promise<string> {
  return fs.readFile(filePath, { encoding })
}

/**
 * Read and parse JSON. A missing file resolves to `undefined` (callers probe candidate
 * paths), but invalid JSON throws: silently degrading there hid malformed manifests and
 * language files behind downstream "not found" behavior.
 */
export async function readJson<T = unknown>(filePath: string): Promise<T | undefined> {
  let content: string
  try {
    content = await readFile(filePath)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined
    throw error
  }

  try {
    return JSON.parse(content) as T
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`Failed to parse JSON in ${filePath}: ${detail}`, { cause: error })
  }
}
