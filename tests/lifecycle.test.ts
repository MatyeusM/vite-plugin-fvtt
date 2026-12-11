import fs from 'node:fs/promises'
import path from 'node:path'

import { ResolvedConfig, ViteDevServer } from 'vite'
import { vi, describe, it, expect, afterEach } from 'vitest'

import loadManifest from '../src/config/foundryvtt-manifest'
import { context, resetContext } from '../src/context'
import foundryVTT from '../src/index'
import validateI18nBuild from '../src/language/validator'
import { HandlebarsTracker } from '../src/server/trackers/handlebars-tracker'
import * as PathUtilities from '../src/utils/path-utilities'

function fakeConfig(root: string, base: string): ResolvedConfig {
  return {
    root,
    base,
    publicDir: path.join(root, 'public'),
    build: { outDir: path.join(root, 'dist'), lib: { entry: './src/main.js' } },
  } as unknown as ResolvedConfig
}

type ChangeHandler = (changedPath: string) => void

class FakeWatcher {
  readonly added: string[] = []
  private readonly handlers = new Set<ChangeHandler>()

  add(filePath: string): void {
    this.added.push(filePath)
  }

  on(_event: string, handler: ChangeHandler): void {
    this.handlers.add(handler)
  }

  off(_event: string, handler: ChangeHandler): void {
    this.handlers.delete(handler)
  }

  emitChange(filePath: string): void {
    for (const handler of this.handlers) handler(filePath)
  }
}

function fakeServer() {
  const watcher = new FakeWatcher()
  const send = vi.fn<(payload: unknown) => void>()
  const server = { watcher, ws: { send } } as unknown as ViteDevServer
  return { server, watcher, send }
}

afterEach(() => {
  resetContext()
  vi.restoreAllMocks()
})

describe('Plugin factory state', () => {
  it('Replaces env and overwrite without clearing manifest or config', async () => {
    const directory = await fs.mkdtemp(path.join('tests', 'fvtt-lifecycle-'))
    vi.spyOn(process, 'cwd').mockReturnValue(path.resolve(directory))
    try {
      const staleConfig = fakeConfig('/tmp/fvtt-a', '/systems/a/')
      context.env = { foundryUrl: 'stale', foundryPort: 1 }
      context.overwrite = new Set(['css'])
      context.config = staleConfig
      context.manifest = {
        manifestType: 'system',
        id: 'stale-id',
        esmodules: [],
        scripts: [],
        styles: [],
        languages: [],
        packs: [],
      }

      await foundryVTT({ overwrite: ['js'] })

      expect(context.env).toEqual({ foundryUrl: 'localhost', foundryPort: 30000 })
      expect(context.overwrite).toEqual(new Set(['js']))
      // The Vite hooks own manifest/config: clearing them in the factory would break
      // requests still being served by a previous server during a restart.
      expect(context.manifest?.id).toBe('stale-id')
      expect(context.config).toBe(staleConfig)
    } finally {
      await fs.rm(directory, { recursive: true, force: true })
    }
  })
})

describe('Path utilities cache', () => {
  it('Recomputes every derived path when the resolved config changes', () => {
    context.config = fakeConfig('/tmp/fvtt-a', '/systems/a/')
    expect(PathUtilities.getRoot()).toBe('/tmp/fvtt-a')
    expect(PathUtilities.getDecodedBase()).toBe('/systems/a/')
    expect(PathUtilities.getPublicDirectory()).toBe('/tmp/fvtt-a/public')
    expect(PathUtilities.getOutDirectory()).toBe('/tmp/fvtt-a/dist')
    expect(PathUtilities.getSourceDirectory()).toBe('/tmp/fvtt-a/src')

    context.config = fakeConfig('/tmp/fvtt-b', '/modules/b/')
    expect(PathUtilities.getRoot()).toBe('/tmp/fvtt-b')
    expect(PathUtilities.getDecodedBase()).toBe('/modules/b/')
    expect(PathUtilities.getPublicDirectory()).toBe('/tmp/fvtt-b/public')
    expect(PathUtilities.getOutDirectory()).toBe('/tmp/fvtt-b/dist')
    expect(PathUtilities.getSourceDirectory()).toBe('/tmp/fvtt-b/src')
  })
})

describe('Manifest loading', () => {
  it('loadManifest re-reads the manifest instead of returning a cached one', async () => {
    const directory = await fs.mkdtemp(path.join('tests', 'fvtt-lifecycle-'))
    vi.spyOn(process, 'cwd').mockReturnValue(path.resolve(directory))
    try {
      const writeManifestWithId = (id: string) =>
        fs.writeFile(
          path.join(directory, 'system.json'),
          JSON.stringify({ id, esmodules: ['scripts/main.js'] }),
        )

      await writeManifestWithId('first-id')
      expect((await loadManifest({})).id).toBe('first-id')

      await writeManifestWithId('second-id')
      expect((await loadManifest({})).id).toBe('second-id')
    } finally {
      await fs.rm(directory, { recursive: true, force: true })
    }
  })
})

describe('File tracker lifecycle', () => {
  it('Rebinds events to the newest dev server and refreshes re-registered values', () => {
    const tracker = new HandlebarsTracker()
    const first = fakeServer()
    const second = fakeServer()
    const template = '/tmp/fvtt-template.hbs'

    tracker.initialize(first.server)
    tracker.addFile('systems/x/templates/a.hbs', template)
    first.watcher.emitChange(template)
    expect(first.send).toHaveBeenCalledTimes(1)

    tracker.addFile('systems/x/templates/b.hbs', template)
    tracker.initialize(second.server)
    expect(second.watcher.added).toContain(template)
    first.watcher.emitChange(template)
    expect(first.send).toHaveBeenCalledTimes(1)
    expect(second.send).not.toHaveBeenCalled()

    second.watcher.emitChange(template)
    expect(second.send).toHaveBeenCalledTimes(1)
    expect(second.send).toHaveBeenCalledWith(
      expect.objectContaining({ data: { path: 'systems/x/templates/b.hbs' } }),
    )
  })

  it('Dispose detaches and clears, and the tracker can be re-initialized', () => {
    const tracker = new HandlebarsTracker()
    const first = fakeServer()
    const template = '/tmp/fvtt-template.hbs'

    tracker.initialize(first.server)
    tracker.addFile('systems/x/templates/a.hbs', template)
    first.watcher.emitChange(template)
    expect(first.send).toHaveBeenCalledTimes(1)

    tracker.dispose()
    first.watcher.emitChange(template)
    expect(first.send).toHaveBeenCalledTimes(1)

    tracker.initialize(first.server)
    first.watcher.emitChange(template)
    expect(first.send).toHaveBeenCalledTimes(1)

    tracker.addFile('systems/x/templates/a.hbs', template)
    first.watcher.emitChange(template)
    expect(first.send).toHaveBeenCalledTimes(2)
  })
})

describe('I18n validation', () => {
  it('Skips validation when the manifest has no English language', async () => {
    context.manifest = {
      manifestType: 'system',
      id: 'no-english',
      esmodules: [],
      scripts: [],
      styles: [],
      languages: [{ lang: 'de', path: 'i18n/de.json' }],
      packs: [],
    }

    await expect(validateI18nBuild()).resolves.toBeUndefined()
  })
})
