import fs from 'node:fs/promises'
import path from 'node:path'

import type { ResolvedConfig, ViteDevServer } from 'vite'
import { expect, it, vi } from 'vitest'

import { context, resetContext } from '../src/context'
import httpMiddleware from '../src/server/http-middleware'

it('passes complete public translations through the middleware unchanged', async () => {
  const root = path.resolve(await fs.mkdtemp(path.join('tests', 'fvtt-language-')))
  try {
    context.config = {
      root,
      base: '/systems/demo/',
      publicDir: path.join(root, 'public'),
      build: { lib: { entry: './src/main.js' } },
    } as unknown as ResolvedConfig
    context.manifest = {
      id: 'demo',
      manifestType: 'system',
      esmodules: ['main.js'],
      scripts: [],
      styles: [],
      packs: [],
      languages: [{ lang: 'en', path: 'en.json' }],
    }
    const body = '{"key.with.dots": "literal"}'
    await fs.mkdir(context.config.publicDir)
    await fs.writeFile(path.join(context.config.publicDir, 'en.json'), body)
    const use =
      vi.fn<(handler: (request: object, response: object, next: () => void) => void) => void>()
    httpMiddleware({ middlewares: { use } } as unknown as ViteDevServer)
    const [handle] = use.mock.calls[0]
    const result = await new Promise<string>(resolve => {
      handle(
        { url: '/systems/demo/en.json?t=1' },
        { setHeader: vi.fn<() => void>(), end: resolve },
        () => resolve('unhandled'),
      )
    })
    expect(result).toBe(body)
  } finally {
    resetContext()
    await fs.rm(root, { recursive: true, force: true })
  }
})
