/**
 * Process and polling helpers for the Foundry e2e suites: booting an instance through `mise`,
 * starting the Vite dev server, and waiting for a URL to answer.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { LOCAL_DIR } from './constants'

const execFileAsync = promisify(execFile)
/** The parent repo tracks `local/`, so git commands run from its root, not from `local/`. */
const repoRoot = fileURLToPath(new URL('../../', import.meta.url))

export async function isUp(url: string): Promise<boolean> {
  try {
    const response = await fetch(url)
    return response.status < 500
  } catch {
    return false
  }
}

/**
 * Foundry starts listening *before* it finishes launching the world, so the port alone is not a
 * readiness signal: joining during startup authenticates and then drops the session, because
 * `world` is still null. Its own "no active game session" page is the honest signal instead.
 */
export async function isWorldReady(url: string): Promise<boolean> {
  try {
    const body = await (await fetch(`${url}/join`)).text()
    return !/Critical Failure|no active game session/iu.test(body)
  } catch {
    return false
  }
}

/** Recursive rather than a loop, to satisfy `no-await-in-loop`. */
export async function waitUntil(
  check: () => Promise<boolean>,
  label: string,
  ms: number,
): Promise<void> {
  const deadline = Date.now() + ms
  if (await check()) return
  if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`)
  await delay(500)
  return waitUntil(check, label, Math.max(0, deadline - Date.now()))
}

export function kill(child: ChildProcess | undefined): void {
  if (child?.pid) process.kill(-child.pid, 'SIGTERM')
}

/** `mise run start-v<n>` resolves the Node version the Foundry build wants and boots the world. */
export function startFoundry(id: string): ChildProcess {
  return spawn('mise', ['-C', LOCAL_DIR, 'run', `start-${id}`], {
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit'],
  })
}

/**
 * Foundry rewrites the world's LevelDB (and `lastPlayed` in `world.json`) on every boot, so
 * restore the frozen seed. Scoped to this version's worlds dir, unlike the `reset-data` mise task
 * which covers every version: safe to run unattended before and after a suite's own instance.
 */
export type GitRunner = (args: Array<string>, options: { cwd: string }) => Promise<void>

async function execGit(args: Array<string>, options: { cwd: string }): Promise<void> {
  await execFileAsync('git', args, options)
}

export async function restoreWorldData(
  id: string,
  root: string = repoRoot,
  git: GitRunner = execGit,
): Promise<void> {
  const worlds = `local/data-${id}/Data/worlds`
  await git(['restore', worlds], { cwd: root })
  await git(['clean', '-fdq', worlds], { cwd: root })
}

/**
 * The suites overwrite template/language sources inside the frozen system copy in place and roll
 * back from memory in `FoundrySession.stop()`; a hard kill (or a throw before that rollback) leaves
 * them dirty. Restoring the tracked sources from git covers those paths. Scoped to the system dir
 * and safe for `dist/`: ignored files are untouched by `clean -fdq`.
 */
export async function restoreSystemSources(
  id: string,
  root: string = repoRoot,
  git: GitRunner = execGit,
): Promise<void> {
  const system = `local/${id}-system`
  await git(['restore', system], { cwd: root })
  await git(['clean', '-fdq', system], { cwd: root })
}

/**
 * Stop an instance this suite started and restore the seed it rewrote plus the system sources the
 * suite overwrote. Waits for the process to exit first: restoring LevelDB files Foundry still
 * holds open would corrupt them. Skips the restore when the process refuses to die within 30s —
 * a dirty tree beats a corrupt one.
 */
export async function stopFoundry(
  child: ChildProcess | undefined,
  id: string,
  root: string = repoRoot,
  git: GitRunner = execGit,
): Promise<void> {
  if (!child?.pid) return
  if (child.exitCode === null) {
    kill(child)
    const exited = await Promise.race([
      new Promise<boolean>(resolve => {
        child.once('exit', () => resolve(true))
      }),
      delay(30_000).then(() => false),
    ])
    if (!exited) return
  }
  await restoreWorldData(id, root, git)
  await restoreSystemSources(id, root, git)
}

export function startDevServer(systemDir: string): Promise<ChildProcess> {
  // --strictPort matters here: the dev server wants foundryPort + 1, which is the *other* version's
  // Foundry port. Without it Vite silently drifts to the next free port, and the suite would then
  // talk to whatever else happens to be listening on the port it expects.
  const child = spawn('npx', ['vite', '--strictPort'], { cwd: systemDir, detached: true })
  const ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('dev server did not report ready')), 120_000)
    const onData = (chunk: Buffer): void => {
      const text = String(chunk)
      process.stderr.write(text)
      if (/ready in/iu.test(text)) {
        clearTimeout(timer)
        resolve()
      } else if (/error/iu.test(text)) {
        // A startup error must fail here, not resolve as "ready" and fail obscurely later.
        clearTimeout(timer)
        reject(new Error(`dev server failed to start:\n${text}`))
      }
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
  })
  return ready.then(() => child)
}

/** `vite build --watch` rebuilds `dist/`, which Foundry (booted with --hotReload) picks up itself. */
export function startWatch(systemDir: string): Promise<ChildProcess> {
  const child = spawn('npx', ['vite', 'build', '--watch'], { cwd: systemDir, detached: true })
  const ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('watch build did not report ready')), 180_000)
    const onData = (chunk: Buffer): void => {
      const text = String(chunk)
      process.stderr.write(text)
      if (/built in/iu.test(text)) {
        clearTimeout(timer)
        resolve()
      } else if (/Database failed to open|LOCK:/u.test(text)) {
        // Pack LevelDB lock failures are tolerated as ready: Foundry holds the locks while
        // serving dist, so watch rebuilds can fail at pack compilation after emitting
        // everything else — downstream assertions check the emitted outputs themselves.
        clearTimeout(timer)
        resolve()
      } else if (/error|failed/iu.test(text)) {
        clearTimeout(timer)
        reject(new Error(`watch build failed to start:\n${text}`))
      }
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
  })
  return ready.then(() => child)
}
