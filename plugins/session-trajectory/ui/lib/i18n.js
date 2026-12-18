// Language choice for the panel: the browser's language on first use, then
// whatever the reader last picked, kept under a namespaced storage key.

import { STRINGS } from './strings.js'

export const LANG_KEY = 'ds-bot-plugin-session-trajectory:lang'
export const LANGS = ['en', 'zh']

function storageOf(storage) {
  if (storage !== undefined) return storage
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

export function detectLang() {
  const tag = globalThis.navigator?.language ?? ''
  return String(tag).toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

export function readLang(storage) {
  try {
    const stored = storageOf(storage)?.getItem(LANG_KEY)
    if (LANGS.includes(stored)) return stored
  } catch { /* an unreadable store falls back to the browser's language */ }
  return detectLang()
}

export function writeLang(storage, lang) {
  try {
    storageOf(storage)?.setItem(LANG_KEY, lang)
  } catch { /* a full or blocked store only costs the choice on the next open */ }
}

export function createT(lang) {
  const column = lang === 'zh' ? 1 : 0
  return (key, params) => {
    const entry = Object.hasOwn(STRINGS, key) ? STRINGS[key][column] : key
    if (params === undefined) return entry
    return entry.replace(/\{(\w+)\}/g, (match, name) => (Object.hasOwn(params, name) ? String(params[name]) : match))
  }
}
