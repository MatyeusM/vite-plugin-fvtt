import fs from 'node:fs/promises'
import path from 'node:path'

import { build } from 'vite'
import { vi, describe, expect, it, beforeEach, afterEach } from 'vitest'

import { MANIFEST, JS, CSS, LANGUAGE, VITE_CONFIG } from './fixture-data'
import { createTestFiles, generateTemporaryDirectory } from './test-utilities'

const TEMPORARY_TEST_DIRECTORY = generateTemporaryDirectory()

const PACKS = {
  'src/packs/test-items/item-one.json': JSON.stringify({
    _id: 'aaaaaaaaaaaaaaaa',
    name: 'Test Item',
    type: 'loot',
  }),
  'src/packs/test-yaml/item-two.yaml': '_id: bbbbbbbbbbbbbbbb\nname: Yaml Item\ntype: loot\n',
}

const MANIFEST_WITH_PACKS = {
  ...MANIFEST,
  packs: [{ path: 'packs/test-items' }, { path: 'packs/test-yaml' }],
}

beforeEach(async () => {
  vi.spyOn(process, 'cwd').mockReturnValue(TEMPORARY_TEST_DIRECTORY)
  await createTestFiles(TEMPORARY_TEST_DIRECTORY, { ...JS, ...CSS, ...LANGUAGE, ...PACKS })
  await fs.writeFile(
    path.join(TEMPORARY_TEST_DIRECTORY, 'public/system.json'),
    JSON.stringify(MANIFEST_WITH_PACKS, undefined, 2),
  )
})

afterEach(async () => {
  await fs.rm(TEMPORARY_TEST_DIRECTORY, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('Pack compilation', () => {
  it('Compiles JSON and YAML pack sources into LevelDB under dist', async () => {
    await build(VITE_CONFIG)

    const jsonPack = path.join(TEMPORARY_TEST_DIRECTORY, 'dist/packs/test-items')
    const yamlPack = path.join(TEMPORARY_TEST_DIRECTORY, 'dist/packs/test-yaml')
    await expect(fs.access(path.join(jsonPack, 'CURRENT'))).resolves.toBeUndefined()
    await expect(fs.access(path.join(yamlPack, 'CURRENT'))).resolves.toBeUndefined()
    expect(await fs.readdir(jsonPack)).toContain('LOCK')
    expect(await fs.readdir(yamlPack)).toContain('LOCK')
  })
})
