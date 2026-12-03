// 网易云音乐接口适配层
//
// 数据来源：PC 客户端 eapi 接口（见《网易云音乐 PC 客户端 API 逆向分析文档》）。
// 前端只描述业务参数，请求统一交给 Rust 侧（`src-tauri/src/netease.rs`）：
//   - eapi 加密通道直连 `interface.music.163.com`，不需要 WebView2 桥接窗口；
//   - 设备指纹（deviceId / clientSign）与 `MUSIC_U` 登录态都由 Rust 持久化，
//     重启应用后依然有效。

import { invoke } from '@tauri-apps/api/core'

export type MusicProvider = 'netease' | 'qq'

export interface NeteaseProfile {
  provider: MusicProvider
  userId: number
  nickname: string
  avatarUrl: string
  vipType: number
  playbackKeyReady?: boolean
}

export interface NeteaseSong {
  provider: MusicProvider
  id: number
  name: string
  artist: string
  album: string
  duration: number
  coverUrl: string
  /** QQ 音乐歌曲 MID（网易云为空） */
  mid?: string
  /** QQ 音乐实际音频 MID（file.media_mid） */
  mediaMid?: string
  /**
   * 网易云收费类型：0 免费 / 1 VIP / 4 付费专辑 / 8 试听（高品质需会员）
   * 搜索与歌单接口都会带这个字段，用来在列表上打「VIP / 付费」标识
   */
  fee?: number
}

/** 歌单元信息 */
export interface NeteasePlaylist {
  provider: MusicProvider
  id: number
  name: string
  coverImgUrl: string
  trackCount: number
  playCount: number
  /** QQ 音乐歌单目录号（“我喜欢”为 201） */
  dirid?: number
  /** 网易云特殊歌单类型：5 = 我喜欢的音乐（红心歌单） */
  specialType?: number
}

/** 官方榜单：在歌单信息之外带上更新频率 */
export interface NeteaseToplist extends NeteasePlaylist {
  /** 更新频率，如「每天更新」「每周四更新」 */
  updateFrequency?: string
}

/** 网易云音质等级：对应 v1 接口的 level 参数 */
export type NeteaseQuality =
  'standard' | 'higher' | 'exhigh' | 'lossless' | 'hires'

export interface NeteaseQualityOption {
  value: NeteaseQuality
  label: string
  desc: string
  /** 旧版接口的 br 参数（bps） */
  br: number
}

/** 音质可选列表，按从低到高排列；getSongUrl 会从所选音质往下降级 */
export const NETEASE_QUALITY_OPTIONS: NeteaseQualityOption[] = [
  { value: 'standard', label: 'player.quality.standard', desc: 'player.quality.desc128', br: 128000 },
  { value: 'higher', label: 'player.quality.higher', desc: 'player.quality.desc192', br: 192000 },
  { value: 'exhigh', label: 'player.quality.highest', desc: 'player.quality.desc320', br: 320000 },
  { value: 'lossless', label: 'player.quality.lossless', desc: 'player.quality.descLossless', br: 740000 },
  { value: 'hires', label: 'player.quality.hires', desc: 'player.quality.descHires', br: 1500000 }
]

/** 默认音质：极高（与原 fallback 链顶层一致） */
export const DEFAULT_QUALITY: NeteaseQuality = 'exhigh'

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

const toHttps = (url: string): string => url.replace(/^http:\/\//, 'https://')

/** 调用 Rust 侧的网易云接口代理 */
async function api<T = any>(
  path: string,
  data: Record<string, unknown> = {}
): Promise<T> {
  return invoke<T>('netease_request', { path, data })
}

/** 把接口返回的一首歌标准化成项目内的歌曲结构 */
function normalizeSong(raw: any): NeteaseSong {
  const artists: any[] = Array.isArray(raw?.ar)
    ? raw.ar
    : Array.isArray(raw?.artists)
      ? raw.artists
      : raw.artist
        ? [raw.artist]
        : []
  return {
    provider: 'netease',
    id: raw.id,
    name: raw.name ?? '未知歌曲',
    artist: artists
      .map((a: any) => a?.name)
      .filter(Boolean)
      .join(' / '),
    album: raw.album?.name ?? raw.al?.name ?? '',
    duration: raw.duration ?? raw.dt ?? 0,
    coverUrl: toHttps(raw.album?.picUrl ?? raw.al?.picUrl ?? ''),
    fee: raw.fee ?? raw.privilege?.fee ?? 0
  }
}

/** 解析账号接口中的用户资料 */
function normalizeProfile(data: any): NeteaseProfile | null {
  const profile = data?.profile
  if (!profile?.userId) return null
  return {
    provider: 'netease',
    userId: profile.userId,
    nickname: profile.nickname ?? '网易云用户',
    avatarUrl: toHttps(profile.avatarUrl ?? ''),
    vipType: profile.vipType ?? 0
  }
}

/** 二维码登录接口返回的扫码 payload */
interface QrCodeLogin {
  unikey: string
  url: string
}

/** legacy 扫码页：仅在后端没给出 qrcodeUrl 时兜底（新版风控已不认） */
function legacyQrCodeUrl(unikey: string): string {
  return `https://music.163.com/login?codekey=${encodeURIComponent(unikey)}`
}

/** 二维码登录第一步：拿 key 和真正要编码进二维码的地址 */
export async function getQrCodeKey(): Promise<QrCodeLogin> {
  const data: any = await invoke('netease_qr_begin')
  if (data?.code !== 200 || !data?.unikey) {
    throw new Error(data?.message || data?.msg || '获取二维码 key 失败')
  }
  const unikey = data.unikey as string
  // 官方 3.x 的二维码指向 st 平台授权页，chainId 里绑定了本机 deviceId；
  // 旧的 music.163.com/login?codekey= 已经不被新版风控认可。
  const url =
    typeof data.qrcodeUrl === 'string' && data.qrcodeUrl.startsWith('https://')
      ? (data.qrcodeUrl as string)
      : legacyQrCodeUrl(unikey)
  return { unikey, url }
}

/** 二维码扫码状态码 */
export type QrCodeState = 800 | 801 | 802 | 803 | 8821

export interface QrCodeStatus {
  code: QrCodeState
  message: string
}

/**
 * 二维码扫码状态查询。
 * - 800 已过期 / 801 等待扫码 / 802 待确认 / 803 授权成功（已登录）
 * 授权成功后 Cookie 由 Rust 侧保存，可直接调用 fetchProfile 取资料。
 */
export async function getQrCodeStatus(
  unikey: string,
  secureCaptcha?: string
): Promise<QrCodeStatus> {
  const data: any = await invoke('netease_qr_check', {
    key: unikey,
    secureCaptcha: secureCaptcha ?? ''
  })
  // 开发期诊断：把服务端原始回执打出来，便于定位「设备环境不稳定」这类风控拒绝
  if (import.meta.env.DEV) {
    console.info('[netease] qr check', data)
  }
  return {
    code: (data?.code ?? 0) as QrCodeState,
    message: data?.message ?? data?.msg ?? ''
  }
}

/** 用当前登录 Cookie 拉取用户资料；未登录返回 null，不抛错 */
export async function fetchProfile(): Promise<NeteaseProfile | null> {
  const data: any = await invoke('netease_account')
  return normalizeProfile(data)
}

/** 拼接二维码图片地址（无需接口，codekey 参数即扫码 key） */
export function buildQrCodeImageUrl(unikey: string): string {
  return `https://music.163.com/login?codekey=${encodeURIComponent(unikey)}`
}

/** 扫码登录：拿到 key 和要编码进二维码的地址（地址由 Rust 侧按官方规则生成） */
export async function beginQrLogin(): Promise<{
  unikey: string
  url: string
}> {
  return getQrCodeKey()
}

export interface QrWaitOptions {
  /** 801 等待扫码 / 802 已扫码待确认，状态变化时回调 */
  onState?: (state: 'waiting' | 'scanned') => void
  /** 取消等待（关闭弹窗 / 切换来源时 abort） */
  signal?: AbortSignal
  /** 轮询间隔，默认 2 秒 */
  intervalMs?: number
  /** 超时，默认 3 分钟（二维码本身约 5 分钟过期） */
  timeoutMs?: number
}

/**
 * 等待扫码结果。
 * - 803 授权成功 → 返回用户资料
 * - 800 二维码过期 / 8821 需要换新码 → 返回 null（调用方重新取 key 生成新码）
 * - 取消 / 超时 → 抛错
 */
export async function waitForQrLogin(
  unikey: string,
  options: QrWaitOptions = {}
): Promise<NeteaseProfile | null> {
  const { onState, signal, intervalMs = 2000, timeoutMs = 3 * 60 * 1000 } = options
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new Error('已取消扫码登录')
    const { code, message } = await getQrCodeStatus(unikey)
    if (code === 803) {
      const profile = await fetchProfile()
      if (profile) return profile
      throw new Error('扫码成功但读取用户资料失败')
    }
    if (code === 802) onState?.('scanned')
    // 800 过期 / 8821 需要重新取码（旧客户端协议会被服务端这样拒绝）→ 让调用方换新码
    else if (code === 800 || code === 8821) return null
    else if (code === 801) onState?.('waiting')
    // 其它错误码（如风控 3009 / 400）直接上抛，避免一直被当成「等待扫码」
    else throw new Error(message || `扫码登录失败（${code}）`)
    await sleep(intervalMs)
  }
  throw new Error('登录超时，请重试')
}

/**
 * 旧版“打开登录窗口”入口。
 * 现在网易云统一走内嵌二维码登录，这里只抛错提示调用方改用扫码流程。
 */
export async function loginWithNetease(): Promise<NeteaseProfile> {
  const profile = await fetchProfile()
  if (profile) return profile
  throw new Error('请使用扫码登录')
}

/** 搜索单曲：优先新版 cloudsearch（带封面），失败退回旧版搜索 */
export async function searchSongs(keyword: string): Promise<NeteaseSong[]> {
  const kw = keyword.trim()
  if (!kw) return []

  try {
    const fresh: any = await api('/api/cloudsearch/pc', {
      s: kw,
      type: 1,
      limit: 20,
      offset: 0,
      total: true
    })
    const freshSongs: any[] = fresh?.result?.songs ?? []
    if (fresh?.code === 200 && freshSongs.length) {
      return freshSongs.map(normalizeSong).filter((song) => song.id)
    }
  } catch {
    // 新版接口不可用时继续走旧版；旧版没有封面，但至少能搜到歌
  }

  const data: any = await api('/api/search/get/web', {
    s: kw,
    type: 1,
    limit: 20,
    offset: 0,
    total: true
  })
  if (data?.code !== 200) {
    throw new Error(data?.msg || '搜索失败')
  }
  const songs: any[] = data?.result?.songs ?? []
  return songs.map(normalizeSong).filter((song) => song.id)
}

/**
 * 获取歌曲可播放地址。
 * 按所选音质优先 v1 level 接口，失败时按 br 降级到更低码率，
 * 最后兜底 v1 standard，确保尽量返回一个可用 URL。
 */
export async function getSongUrl(
  id: number,
  quality: NeteaseQuality = DEFAULT_QUALITY
): Promise<string> {
  const v1Ids = JSON.stringify([String(id)])
  const legacyIds = JSON.stringify([id])

  const chosenIdx = NETEASE_QUALITY_OPTIONS.findIndex(
    (o) => o.value === quality
  )
  const startIdx = chosenIdx >= 0 ? chosenIdx : 2 // 默认 exhigh
  const downgradeChain = NETEASE_QUALITY_OPTIONS.slice(
    0,
    startIdx + 1
  ).reverse()

  // 候选请求：先 v1 level（与所选音质一致），再按 br 从所选降到最低，最后 standard 兜底
  const candidates: Array<{ path: string; data: Record<string, unknown> }> = [
    {
      path: '/api/song/enhance/player/url/v1',
      data: { ids: v1Ids, level: quality, encodeType: 'flac' }
    },
    ...downgradeChain.map((opt) => ({
      path: '/api/song/enhance/player/url',
      data: { ids: legacyIds, br: opt.br }
    })),
    {
      path: '/api/song/enhance/player/url/v1',
      data: { ids: v1Ids, level: 'standard', encodeType: 'flac' }
    }
  ]

  let lastData: any
  for (const candidate of candidates) {
    const data: any = await api(candidate.path, candidate.data)
    lastData = data
    const url = data?.data?.[0]?.url
    if (url) return toHttps(url)
  }
  throw new Error(
    lastData?.data?.[0]?.message || '该歌曲暂无播放版权，换一首试试吧'
  )
}

/** 获取当前登录用户的歌单列表（含「我喜欢的音乐」等） */
export async function getUserPlaylists(
  uid: number
): Promise<NeteasePlaylist[]> {
  const data: any = await api('/api/user/playlist', {
    uid,
    limit: 1000,
    offset: 0
  })
  if (data?.code !== 200) {
    throw new Error(data?.msg || '获取歌单列表失败')
  }
  const list: any[] = data?.playlist ?? []
  return list.map((p) => ({
    provider: 'netease',
    id: p.id,
    name: p.name ?? '未知歌单',
    coverImgUrl: toHttps(p.coverImgUrl ?? ''),
    trackCount: p.trackCount ?? 0,
    playCount: p.playCount ?? 0,
    specialType: p.specialType ?? 0
  }))
}

/** 把榜单接口返回的条目标准化成项目内的榜单结构 */
function normalizeToplist(raw: any): NeteaseToplist {
  return {
    provider: 'netease',
    id: Number(raw?.id ?? 0),
    name: raw?.name ?? '未知榜单',
    coverImgUrl: toHttps(raw?.coverImgUrl ?? raw?.coverUrl ?? ''),
    trackCount: Number(raw?.trackCount ?? 0),
    playCount: Number(raw?.playCount ?? 0),
    updateFrequency: raw?.updateFrequency ?? ''
  }
}

/**
 * 获取官方榜（PC 客户端排行榜页「官方榜」分组的歌单）。
 *
 * 数据源是 `/api/toplist/detail/v2`：返回 7 个分组，其中 `OFFICIAL` 就是官方榜，
 * 这里只取可播放的歌单（飙升榜 / 新歌榜 / 热歌榜 / 原创榜）；
 * 畅销榜、全民热推榜、有声书榜是 H5 页面，没有歌单 ID，不进入列表。
 * v2 结构异常时退回旧接口，取前四个官方榜。
 */
export async function getOfficialToplists(): Promise<NeteaseToplist[]> {
  const data: any = await api('/api/toplist/detail/v2')
  const groups: any[] = Array.isArray(data?.data) ? data.data : []
  const official = groups.find((group) => group?.categoryCode === 'OFFICIAL')
  const list: any[] = Array.isArray(official?.list) ? official.list : []

  const charts = list
    .filter(
      (item) =>
        item?.targetType === 'PLAYLIST' && Number(item?.id ?? 0) > 0
    )
    .map(normalizeToplist)

  if (charts.length) return charts

  const legacy: any = await api('/api/toplist/detail')
  const legacyList: any[] = Array.isArray(legacy?.list) ? legacy.list : []
  return legacyList
    .slice(0, 4)
    .map(normalizeToplist)
    .filter((item) => item.id > 0)
}

/** 收藏 / 取消收藏歌曲（红心） */
export async function setSongLiked(
  songId: number,
  liked: boolean,
  uid?: number
): Promise<void> {
  const data: any = await api('/api/song/like', {
    trackId: songId,
    like: liked ? 'true' : 'false',
    ...(uid ? { userid: uid } : {})
  })
  if (data?.code === 301) {
    throw new Error('登录状态已失效，请重新登录')
  }
  if (data?.code !== 200) {
    throw new Error(data?.message || data?.msg || '收藏失败')
  }
}

/** 拉取「我喜欢的音乐」全部歌曲 ID（用于初始化红心状态） */
export async function getLikedSongIds(uid: number): Promise<number[]> {
  const data: any = await api('/api/song/like/get', { uid })
  if (data?.code !== 200) {
    throw new Error(data?.message || data?.msg || '获取收藏列表失败')
  }
  const ids: any[] = data?.ids ?? data?.data?.ids ?? []
  return ids
    .map((id: any) => Number(id))
    .filter((id: number) => Number.isFinite(id) && id > 0)
}

/** 收藏歌曲到指定歌单（op=add） */
export async function addSongToPlaylist(
  playlistId: number,
  songId: number
): Promise<void> {
  const data: any = await api('/api/playlist/manipulate/tracks', {
    op: 'add',
    pid: playlistId,
    trackIds: JSON.stringify([songId]),
    imme: 'true'
  })
  if (data?.code === 301) {
    throw new Error('登录状态已失效，请重新登录')
  }
  if (data?.code !== 200) {
    throw new Error(data?.message || data?.msg || '收藏到歌单失败')
  }
}

/** 创建歌单：privacy 0 公开 / 10 私密；返回新歌单 ID */
export async function createPlaylist(
  name: string,
  privacy: 0 | 10 = 0
): Promise<number | null> {
  const data: any = await api('/api/playlist/create', {
    name,
    privacy: String(privacy),
    type: 'NORMAL'
  })
  if (data?.code === 301) {
    throw new Error('登录状态已失效，请重新登录')
  }
  if (data?.code !== 200) {
    throw new Error(data?.message || data?.msg || '创建歌单失败')
  }
  const id = Number(data?.id ?? data?.playlist?.id ?? 0)
  return id > 0 ? id : null
}

/** 获取歌单内全部歌曲 ID（优先 trackIds，兼容 tracks） */
export async function getPlaylistTrackIds(
  playlistId: number
): Promise<number[]> {
  const data: any = await api('/api/v6/playlist/detail', {
    id: playlistId,
    n: 1000,
    s: 8
  })
  if (data?.code !== 200) {
    throw new Error(data?.msg || '获取歌单详情失败')
  }
  const playlist = data?.playlist ?? {}
  const trackIds: any[] = playlist.trackIds ?? playlist.tracks ?? []
  return trackIds
    .map((t: any) => (typeof t === 'number' ? t : t?.id))
    .filter((id: any): id is number => typeof id === 'number')
}

/** 批量获取歌曲详情（每次最多 100 首） */
export async function getSongDetails(ids: number[]): Promise<NeteaseSong[]> {
  if (!ids.length) return []
  const result: NeteaseSong[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    // v3 详情带用户态权限，缺失时退回 v1
    let data: any
    try {
      data = await api('/api/v3/song/detail', {
        c: JSON.stringify(chunk.map((id) => ({ id })))
      })
    } catch {
      data = null
    }
    if (!data?.songs?.length) {
      data = await api('/api/song/detail', { ids: JSON.stringify(chunk) })
    }
    if (data?.code !== 200) continue
    const songs: any[] = data?.songs ?? []
    result.push(...songs.map(normalizeSong).filter((s) => s.id))
  }
  return result
}

/** 一次性加载歌单的全部可播放歌曲 */
export async function getPlaylistSongs(
  playlistId: number
): Promise<NeteaseSong[]> {
  // v6 详情直接带 tracks，省一次批量详情请求
  const data: any = await api('/api/v6/playlist/detail', {
    id: playlistId,
    n: 1000,
    s: 8
  })
  const tracks: any[] = data?.playlist?.tracks ?? []
  if (data?.code === 200 && tracks.length) {
    return tracks.map(normalizeSong).filter((song) => song.id)
  }
  const ids = await getPlaylistTrackIds(playlistId)
  return getSongDetails(ids)
}

/** 获取每日推荐歌曲 */
export async function getDailySongs(): Promise<NeteaseSong[]> {
  const data: any = await api('/api/v1/discovery/recommend/songs')
  if (data?.code !== 200) {
    throw new Error(data?.msg || '获取每日推荐失败')
  }
  const songs: any[] = data?.data?.dailySongs ?? data?.data?.songs ?? []
  return songs.map(normalizeSong).filter((s) => s.id)
}

/** 获取最近播放歌曲（去重，按播放时间倒序） */
export async function getRecentSongs(uid: number): Promise<NeteaseSong[]> {
  const data: any = await api('/api/v1/play/record', {
    uid,
    type: 0,
    limit: 200,
    offset: 0,
    total: true
  })
  if (data?.code !== 200) {
    throw new Error(data?.msg || '获取最近播放失败')
  }
  const all: any[] = data?.allData ?? data?.weekData ?? []
  const seen = new Set<number>()
  const result: NeteaseSong[] = []
  for (const r of all) {
    const song = r?.song
    if (!song?.id || seen.has(song.id)) continue
    seen.add(song.id)
    result.push(normalizeSong(song))
  }
  return result
}

/** 网易云歌词行：[时间ms, 文本] */
export interface NeteaseLyricLine {
  time: number
  text: string
}

/** 拉取歌词，返回按时间排序的行数组（无歌词时返回空） */
export async function getLyric(songId: number): Promise<NeteaseLyricLine[]> {
  const data: any = await api('/api/song/lyric', {
    id: songId,
    lv: -1,
    tv: -1,
    kv: -1
  })
  if (data?.code !== 200) return []
  const raw: string = data?.lrc?.lyric ?? ''
  const lines: NeteaseLyricLine[] = []
  // 行格式：[mm:ss.xxx]文本，可能多个时间戳共用一行
  const re = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
  for (const seg of raw.split('\n')) {
    const stamps: number[] = []
    let m: RegExpExecArray | null
    while ((m = re.exec(seg)) !== null) {
      const min = parseInt(m[1], 10)
      const sec = parseInt(m[2], 10)
      const ms = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) : 0
      stamps.push(min * 60 + sec + ms / 1000)
    }
    const text = seg.replace(re, '').trim()
    for (const t of stamps) {
      lines.push({ time: t, text })
    }
  }
  lines.sort((a, b) => a.time - b.time)
  return lines
}

/** 退出登录：通知服务端失效并清掉 Rust 侧保存的 Cookie */
export async function logoutNetease(): Promise<void> {
  try {
    await invoke('netease_logout')
  } catch {
    /* 未登录时忽略 */
  }
}
