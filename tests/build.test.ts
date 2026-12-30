import fs from 'node:fs/promises'

import { build } from 'vite'
import { vi, describe, expect, it, beforeEach, afterEach } from 'vitest'

import { MANIFEST, JS, CSS, LANGUAGE, VITE_CONFIG } from './fixture-data'
import { createTestFiles, generateTemporaryDirectory, writeManifest } from './test-utilities'

const TEMPORARY_TEST_DIRECTORY = generateTemporaryDirectory()

const BuildTestCases = [
  { description: 'System Manifest Build', isSystem: true },
  { description: 'Module Manifest Build', isSystem: false },
]

beforeEach(async () => {
  vi.spyOn(process, 'cwd').mockReturnValue(TEMPORARY_TEST_DIRECTORY)
  const files = { ...JS, ...CSS, ...LANGUAGE }
  await createTestFiles(TEMPORARY_TEST_DIRECTORY, files)
})

afterEach(async () => {
  await fs.rm(TEMPORARY_TEST_DIRECTORY, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('Vite Plugin Build Process', () => {
  it.each(BuildTestCases)(
    'should generate all required files for $description',
    async ({ isSystem }) => {
      await writeManifest(MANIFEST, TEMPORARY_TEST_DIRECTORY, isSystem)

      const result = await build(VITE_CONFIG)
      await expect(result).toBeDefined()
      await expect(TEMPORARY_TEST_DIRECTORY).toHaveCoreFiles(MANIFEST, isSystem)
      await expect(TEMPORARY_TEST_DIRECTORY).toHaveWellFormedLanguages(MANIFEST)
    },
  )
})

it('targets the first ES module when the manifest includes additional scripts as modules', async () => {
  const manifest = { ...MANIFEST, esmodules: ['scripts/index.js', 'vendor.js'] }
  await writeManifest(manifest, TEMPORARY_TEST_DIRECTORY, true)
  await createTestFiles(TEMPORARY_TEST_DIRECTORY, { 'src/main.js': 'export const value = 42' })
  await build(VITE_CONFIG)
  expect(await fs.readFile(`${TEMPORARY_TEST_DIRECTORY}/dist/scripts/index.js`, 'utf8')).toContain(
    'export',
  )
})
