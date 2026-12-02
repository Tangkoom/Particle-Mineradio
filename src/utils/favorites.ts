// 「我喜欢的音乐」本地缓存
//
// 登录后拉一次全量收藏 ID，之后红心状态直接读缓存；
// 切换歌曲不会重复请求，点红心时先写服务端、成功后再更新缓存。

import { reactive } from 'vue'
import { getLikedSongIds, setSongLiked } from './netease'

const likedIds = reactive(new Set<number>())
let loadedUid = 0
let loading: Promise<void> | null = null

/** 当前歌曲是否已收藏（读响应式 Set，模板里可直接用） */
export function isSongLiked(songId: number): boolean {
  return likedIds.has(songId)
}

/** 登录后按 uid 拉取收藏列表；同一账号只拉一次 */
export async function ensureLikedLoaded(uid: number): Promise<void> {
  if (!uid || loadedUid === uid) return
  if (loading) return loading
  loading = getLikedSongIds(uid)
    .then((ids) => {
      likedIds.clear()
      for (const id of ids) likedIds.add(id)
      loadedUid = uid
    })
    .catch(() => {
      // 拉取失败不阻塞播放；下次调用会重试
    })
    .finally(() => {
      loading = null
    })
  return loading
}

/** 切换收藏：服务端成功后才更新本地红心状态 */
export async function toggleSongLiked(
  uid: number,
  songId: number
): Promise<boolean> {
  const next = !likedIds.has(songId)
  await setSongLiked(songId, next, uid)
  if (next) likedIds.add(songId)
  else likedIds.delete(songId)
  return next
}
