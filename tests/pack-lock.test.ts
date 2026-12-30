import * as cli from '@foundryvtt/foundryvtt-cli'
import type { ResolvedConfig } from 'vite'
import { afterEach, expect, it, vi } from 'vitest'

import { context, resetContext } from '../src/context'
import { compileManifestPacks } from '../src/packs/compile-packs'
import * as paths from '../src/utils/path-utilities'

vi.mock('@foundryvtt/foundryvtt-cli', () => ({ compilePack: vi.fn<typeof cli.compilePack>() }))

afterEach(() => {
  vi.restoreAllMocks()
  resetContext()
})

function fixture(watch: boolean, code: string) {
  context.config = {
    root: '/project',
    build: { lib: { entry: 'src/main.ts' }, outDir: 'dist', watch: watch ? {} : null },
  } as unknown as ResolvedConfig
  context.manifest = {
    manifestType: 'system',
    id: 'test',
    languages: [],
    scripts: [],
    esmodules: [],
    styles: [],
    packs: [{ path: 'packs/items' }],
  }
  vi.spyOn(paths, 'findFirstExistingDirectory').mockResolvedValue('/project/packs')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const error = new Error('Database failed to open', {
    cause: Object.assign(new Error('lock'), { code }),
  })
  const compile = vi
    .mocked(cli.compilePack)
    .mockReset()
    .mockRejectedValueOnce(error)
    .mockImplementation(() => Promise.resolve())
  return { compile, error }
}

it('skips only locked packs during watch and still builds other packs', async () => {
  const { compile } = fixture(true, 'LEVEL_LOCKED')
  context.manifest?.packs.push({ path: 'packs/actors' })
  await compileManifestPacks()
  expect(compile).toHaveBeenCalledTimes(2)
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('packs/'))
})

it.each([
  [false, 'LEVEL_LOCKED'],
  [true, 'LEVEL_IO_ERROR'],
  [true, 'LEVEL_CORRUPTION'],
] as const)('propagates watch=%s error %s', async (watch, code) => {
  const { error } = fixture(watch, code)
  await expect(compileManifestPacks()).rejects.toBe(error)
})
