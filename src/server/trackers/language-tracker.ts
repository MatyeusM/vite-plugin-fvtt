import { AbstractFileTracker } from './abstract-file-tracker'

export class LanguageTracker extends AbstractFileTracker<string> {
  protected readonly updateEvent = 'foundryvtt-language-update'

  protected getEventData(): object {
    return {}
  }
}

export const languageTracker: LanguageTracker = new LanguageTracker()
