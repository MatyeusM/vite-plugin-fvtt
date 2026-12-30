import path from 'node:path'

import { compilePack } from '@foundryvtt/foundryvtt-cli'
import { glob } from 'tinyglobby'

import { context } from '@/context'
import * as Logger from '@/utils/logger'
import * as PathUtils from '@/utils/path-utilities'

export async function compileManifestPacks(): Promise<void> {
  if (!context.manifest?.packs) return

  await Promise.all(
    context.manifest.packs.map(async pack => {
      const sourceCandidates = [
        path.resolve(PathUtils.getSourceDirectory(), pack.path),
        path.resolve(PathUtils.getRoot(), pack.path),
      ]
      const destination = path.resolve(PathUtils.getOutDirectory(), pack.path)

      const chosenSource = await PathUtils.findFirstExistingDirectory(sourceCandidates)

      if (!chosenSource) {
        Logger.warn(`Pack path not found for ${pack.path}, skipped.`)
        return
      }

      const entries = await glob(['**/*.yaml', '**/*.yml'], { cwd: chosenSource, absolute: true })
      const hasYaml = entries.length > 0

      try {
        await compilePack(chosenSource, destination, { yaml: hasYaml, recursive: true })
      } catch (error) {
        // Foundry holds its loaded LevelDB packs open during live watch builds.
        if (!PathUtils.isWatchBuild() || !isPackLocked(error)) throw error
        Logger.warn(`Skipping locked pack ${pack.path}. Stop Foundry and rebuild to update it.`)
        return
      }
      Logger.info(`Compiled pack ${pack.path} (${hasYaml ? 'YAML' : 'JSON'}) from ${chosenSource}`)
    }),
  )
}

function isPackLocked(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined
  return cause instanceof Error && 'code' in cause && cause.code === 'LEVEL_LOCKED'
}
