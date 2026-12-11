import path from 'node:path'

import { FSWatcher, ViteDevServer } from 'vite'

import * as Logger from '@/utils/logger'

interface FileUpdateEvent {
  type: 'custom'
  event: string
  data?: object
}

export abstract class AbstractFileTracker<T> {
  private server: ViteDevServer | undefined = undefined
  private readonly tracked = new Map<string, T>()
  private watcher: FSWatcher | undefined = undefined
  protected abstract readonly updateEvent: string

  protected abstract getEventData(filePath: string, value: T): object

  private readonly onChange = (changedPath: string): void => {
    const server = this.server
    const value = this.tracked.get(changedPath)
    if (!server || !value) return

    Logger.info(`Attempting to hot reload ${changedPath}`)

    server.ws.send({
      type: 'custom',
      event: this.updateEvent,
      data: this.getEventData(changedPath, value),
    } as FileUpdateEvent)
  }

  initialize(server: ViteDevServer): void {
    if (this.server === server) return
    this.detach()
    this.server = server
    this.watcher = server.watcher
    this.watcher.on('change', this.onChange)
    // Files registered before a dev server existed (build-time loads) still need watching.
    for (const trackedPath of this.tracked.keys()) this.watcher.add(trackedPath)
  }

  dispose(): void {
    this.detach()
    this.tracked.clear()
    this.server = undefined
    this.watcher = undefined
  }

  private detach(): void {
    this.watcher?.off('change', this.onChange)
  }

  addFile(value: T, filePath: string): void {
    const absPath = path.resolve(filePath)
    const isNew = !this.tracked.has(absPath)
    // Always refresh the value: the same file may be registered from a newer
    // project/server after a restart, and the stale mapping must not win.
    this.tracked.set(absPath, value)
    if (isNew) this.watcher?.add(absPath)
  }
}
