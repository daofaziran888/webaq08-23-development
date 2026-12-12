import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'gazette-edit-desk:entries'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  // 归档复核决定独立存放，不占用工作台的通用模块
  if (!fallback['archive-review']) {
    fallback['archive-review'] = []
  }
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    return { ...fallback, ...parsed }
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: Record<string, EntryRow[]> | null = null

/** 数据写入后的通知事件：同页组件与跨标签页都要据此重算。 */
export const DATA_CHANGED_EVENT = 'gazette-edit-desk:data-changed'

function notifyDataChanged(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(DATA_CHANGED_EVENT))
  }
}

// 另一个标签页写入后，当前标签的缓存要作废，否则归档复核看不到别的标签刚办结的撤回/发布。
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      cache = null
      notifyDataChanged()
    }
  })
}

/** 订阅数据变化（含跨标签页写入），返回取消订阅函数。 */
export function onDataChanged(handler: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {}
  }
  const wrapped = () => handler()
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) handler()
  }
  window.addEventListener(DATA_CHANGED_EVENT, wrapped)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(DATA_CHANGED_EVENT, wrapped)
    window.removeEventListener('storage', onStorage)
  }
}

/** 丢掉内存缓存，下一次读取重新走 localStorage。 */
export function refreshFromStorage(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    cache = null
  }
}

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    cache = readStorage()
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  // 先并入最新数据，再只覆盖当前模块：否则先在别的标签页打开、后写入的页面
  // 会把自己启动时读到的旧数据整份写回去。没有 localStorage（如测试环境）时用内存缓存。
  const latest = typeof window !== 'undefined' && window.localStorage ? readStorage() : (cache ?? readStorage())
  const next = { ...latest, [key]: rows }
  cache = next
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }
  notifyDataChanged()
}

/** 在最新数据上做一次读取—变换—写回，避免并发写入互相覆盖。 */
export function updateRows(key: string, transform: (rows: EntryRow[]) => EntryRow[]): EntryRow[] {
  if (typeof window !== 'undefined' && window.localStorage) {
    cache = null
  }
  const rows = transform(listRows(key))
  saveRows(key, rows)
  return rows
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}
