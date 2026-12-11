import { AbstractFileTracker } from './abstract-file-tracker'

export class HandlebarsTracker extends AbstractFileTracker<string> {
  protected readonly updateEvent = 'foundryvtt-template-update'

  protected getEventData(changedPath: string, value: string): object {
    return { path: value }
  }
}

export const handlebarsTracker: HandlebarsTracker = new HandlebarsTracker()
