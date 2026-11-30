import type { NeteaseSong } from './netease'

const RECENT_PLAYED_KEY = 'particle.recent-played'
const RECENT_PLAYED_MAX = 100

/** 同一首歌在不同平台可能有相同的数字 id，必须带上 provider 与 mid */
export function recentSongKey(song: NeteaseSong): string {
  return `${song.provider}:${song.mid || song.id}`
}

export function loadRecentPlayed(): NeteaseSong[] {
  try {
    const raw = localStorage.getItem(RECENT_PLAYED_KEY)
    if (!raw) return []
    const list = JSON.parse(raw) as NeteaseSong[]
    if (!Array.isArray(list)) return []
    return list
      .filter((song) => song && typeof song.id === 'number' && typeof song.name === 'string')
      .slice(0, RECENT_PLAYED_MAX)
  } catch {
    return []
  }
}

export function recordRecentPlayed(song: NeteaseSong): void {
  try {
    const key = recentSongKey(song)
    const next = [song, ...loadRecentPlayed().filter((item) => recentSongKey(item) !== key)].slice(
      0,
      RECENT_PLAYED_MAX
    )
    localStorage.setItem(RECENT_PLAYED_KEY, JSON.stringify(next))
  } catch {
    // 本地存储不可用时忽略
  }
}

/**
 * 本地最近播放优先：刚在应用里播放过的歌曲即使还没写入服务端记录，
 * 也应立即出现在“最近播放”列表顶部。
 */
export function mergeRecentPlayed(serverSongs: NeteaseSong[]): NeteaseSong[] {
  const seen = new Set<string>()
  const merged: NeteaseSong[] = []
  for (const song of [...loadRecentPlayed(), ...serverSongs]) {
    if (!song) continue
    const key = recentSongKey(song)
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(song)
  }
  return merged.slice(0, RECENT_PLAYED_MAX)
}
