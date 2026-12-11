import { fileURLToPath } from 'node:url'

export const LOCAL_DIR = fileURLToPath(new URL('../../local/', import.meta.url))
/** Both systems ship one merged English file under public/, so a single path covers them. */
export const LANGUAGE_FILE = 'public/locale/en/config.json'
