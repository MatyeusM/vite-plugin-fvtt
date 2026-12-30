import path from 'node:path'

import { LibraryOptions, ResolvedConfig, ViteDevServer } from 'vite'

import { context, FoundryVTTManifest } from '@/context'
import loadLanguage from '@/language/loader'
import { transform } from '@/language/transformer'
import { readFile } from '@/utils/fs-utilities'
import * as Logger from '@/utils/logger'
import * as PathUtils from '@/utils/path-utilities'

import { languageTracker } from './trackers/language-tracker'

/** Request pathname with any query/fragment removed, normalized for path comparisons. */
function normalizedRequestPath(requestUrl: string): string {
  const pathname = requestUrl.split(/[?#]/u)[0] ?? ''
  return path.posix.normalize(pathname)
}

function shouldBlockCss(requestUrl: string): boolean {
  const config = context.config as ResolvedConfig
  const cssEntryName = (config.build.lib as LibraryOptions).cssFileName
  const cssEntry = cssEntryName ? PathUtils.localToFoundryVTTUrl(`${cssEntryName}.css`) : undefined
  const cssFileName = context.manifest?.styles[0] ?? 'styles/bundle.css'
  const cssFile = cssFileName ? PathUtils.localToFoundryVTTUrl(cssFileName) : undefined

  const normalizedPath = normalizedRequestPath(requestUrl)
  return normalizedPath === cssEntry || normalizedPath === cssFile
}

interface ClosableResponse {
  setHeader: (name: string, value: string) => void
  end: (chunk: string) => void
  statusCode: number
}

async function handleLanguageRequest(
  language: FoundryVTTManifest['languages'][number],
  response: ClosableResponse,
) {
  try {
    const file = await PathUtils.getPublicDirectoryFile(language.path)
    const body = file
      ? await readFile(file)
      : JSON.stringify(transform(await loadLanguage(language.lang)), undefined, 2)
    if (file) languageTracker.addFile(language.lang, file)
    response.setHeader('Content-Type', 'application/json')
    response.end(body)
  } catch (error) {
    Logger.error(error)
    response.statusCode = 500
    response.end('Internal Server Error')
  }
}

export default function httpMiddlewareHook(server: ViteDevServer): void {
  server.middlewares.use((request, response, next) => {
    const requestUrl = request.url ?? ''
    if (!PathUtils.isFoundryVTTUrl(requestUrl)) {
      next()
      return
    }

    if (shouldBlockCss(requestUrl)) {
      Logger.info(`Blocking CSS entry to ${request.url}`)
      response.setHeader('Content-Type', 'text/css')
      response.end('/* The cake is in another castle. */')
      return
    }

    const normalizedUrl = normalizedRequestPath(requestUrl)
    const languages = (context.manifest as FoundryVTTManifest).languages.filter(
      lang => PathUtils.localToFoundryVTTUrl(lang.path) === normalizedUrl,
    )

    if (languages.length !== 1) {
      next()
      return
    }

    void handleLanguageRequest(languages[0], response)
  })
}
