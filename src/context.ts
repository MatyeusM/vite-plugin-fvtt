import { ResolvedConfig } from 'vite'

export type FoundryVTTManifest = {
  manifestType: 'module' | 'system'
  id: string
  esmodules: string[]
  scripts: string[]
  styles: string[]
  languages: { lang: string; path: string }[]
  packs: { path: string }[]
}

export type OverwriteKind = 'css' | 'js'

export type ENVOptions = { foundryUrl: string; foundryPort: number }

export const context: {
  env?: ENVOptions
  manifest?: FoundryVTTManifest
  config?: ResolvedConfig
  overwrite?: Set<OverwriteKind>
} = {}

/**
 * Clear all singleton state. Used by tests for isolation; the plugin factory intentionally
 * does not call this (see `src/index.ts`) so a restarting server never sees empty state.
 */
export function resetContext(): void {
  context.env = undefined
  context.manifest = undefined
  context.config = undefined
  context.overwrite = undefined
}
