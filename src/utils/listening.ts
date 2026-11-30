import type { NeteaseSong } from './netease'

const LISTENING_KEY = 'particle.listening-today'
const PERSIST_INTERVAL = 3000

interface ListeningState {
  date: string
  seconds: number
  plays: number
  artists: Record<string, number>
}

let state: ListeningState = load()
let lastPersist = 0

function dayKey(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function emptyState(): ListeningState {
  return { date: dayKey(), seconds: 0, plays: 0, artists: {} }
}

function load(): ListeningState {
  try {
    const raw = localStorage.getItem(LISTENING_KEY)
    if (!raw) return emptyState()
    const value = JSON.parse(raw) as ListeningState
    if (!value || typeof value.seconds !== 'number' || typeof value.plays !== 'number') {
      return emptyState()
    }
    return {
      date: value.date === dayKey() ? value.date : dayKey(),
      seconds: value.date === dayKey() ? Math.max(0, value.seconds) : 0,
      plays: value.date === dayKey() ? Math.max(0, value.plays) : 0,
      artists: value.date === dayKey() && value.artists ? value.artists : {}
    }
  } catch {
    return emptyState()
  }
}

function ensureToday(): void {
  if (state.date === dayKey()) return
  state = emptyState()
  persist(true)
}

function persist(force = false): void {
  const now = Date.now()
  if (!force && now - lastPersist < PERSIST_INTERVAL) return
  lastPersist = now
  try {
    localStorage.setItem(LISTENING_KEY, JSON.stringify(state))
  } catch {
    // 本地存储不可用时忽略
  }
}

/** 按真实播放时间累计，避免用歌曲时长推算造成虚高 */
export function addListeningSeconds(seconds: number): void {
  ensureToday()
  if (!Number.isFinite(seconds) || seconds <= 0) return
  state.seconds += Math.min(seconds, 2)
  persist()
}

/** 一首歌开始播放时记录一次，并累计歌手频次 */
export function recordListeningPlay(song: NeteaseSong): void {
  ensureToday()
  state.plays += 1
  for (const name of (song.artist || '').split(' / ')) {
    const artist = name.trim()
    if (!artist) continue
    state.artists[artist] = (state.artists[artist] ?? 0) + 1
  }
  persist(true)
}

export interface TodayListeningStats {
  minutes: number
  count: number
  topArtist: string
}

export function getTodayListeningStats(): TodayListeningStats {
  ensureToday()
  let topArtist = '—'
  let max = 0
  for (const [artist, count] of Object.entries(state.artists)) {
    if (count > max) {
      max = count
      topArtist = artist
    }
  }
  return {
    minutes: Math.round(state.seconds / 60),
    count: state.plays,
    topArtist
  }
}
