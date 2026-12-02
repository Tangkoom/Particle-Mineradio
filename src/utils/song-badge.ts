import type { NeteaseSong } from './netease'

/** 列表右侧的收费标识 */
export type SongBadge = 'vip' | 'pay' | 'free' | null

/**
 * 网易云歌曲的收费标识
 *
 * fee：0 免费 / 1 VIP / 4 付费专辑 / 8 试听（高品质需会员）
 * QQ 音乐目前不返回等价字段，直接返回 null。
 */
export function songBadge(
  song: Pick<NeteaseSong, 'fee' | 'provider'>
): SongBadge {
  if (song.provider !== 'netease') return null
  switch (song.fee) {
    case 1:
      return 'vip'
    case 4:
      return 'pay'
    case 8:
      return 'free'
    default:
      return null
  }
}

/** 标识对应的 i18n key */
export function songBadgeLabelKey(badge: SongBadge): string {
  switch (badge) {
    case 'vip':
      return 'common.vip'
    case 'pay':
      return 'common.pay'
    case 'free':
      return 'common.free'
    default:
      return ''
  }
}
