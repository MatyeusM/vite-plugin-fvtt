import fs from 'node:fs/promises'
import path from 'node:path'

import { describe, it, expect, beforeEach, afterEach } from 'vitest'

import * as FsUtilities from '../src/utils/fs-utilities'

let directory = ''

beforeEach(async () => {
  directory = await fs.mkdtemp(path.join('tests', 'fvtt-fs-'))
})

afterEach(async () => {
  await fs.rm(directory, { recursive: true, force: true })
})

describe('readJson', () => {
  it('resolves to undefined for a missing file', async () => {
    await expect(
      FsUtilities.readJson(path.join(directory, 'missing.json')),
    ).resolves.toBeUndefined()
  })

  it('parses a valid JSON file', async () => {
    const file = path.join(directory, 'valid.json')
    await fs.writeFile(file, JSON.stringify({ hello: 'world' }))

    await expect(FsUtilities.readJson(file)).resolves.toEqual({ hello: 'world' })
  })

  it('throws a contextual error for invalid JSON instead of resolving undefined', async () => {
    const file = path.join(directory, 'broken.json')
    await fs.writeFile(file, '{not json')

    await expect(FsUtilities.readJson(file)).rejects.toThrowError(
      /Failed to parse JSON in .*broken\.json/u,
    )
  })
})
