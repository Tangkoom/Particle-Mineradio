<template>
  <div
    v-if="loading"
    class="px-3 py-3 text-center text-xs font-medium text-[var(--ui-fg-muted)]"
  >
    搜索中…
  </div>

  <div
    v-else-if="error"
    class="px-3 py-3 text-center text-xs font-medium text-red-400"
  >
    {{ error }}
  </div>

  <div
    v-else-if="!total"
    class="px-3 py-3 text-center text-xs font-medium text-[var(--ui-fg-muted)]"
  >
    没有找到相关歌曲
  </div>

  <div v-for="group in groups" :key="group.name">
    <div
      class="px-3 pb-1 pt-2 text-[12px] font-medium tracking-wide text-[var(--ui-fg-dim)]"
    >
      {{ group.name }}
    </div>

    <button
      v-for="(option, index) in group.children"
      :key="option.song.id"
      type="button"
      data-result
      class="flex w-full cursor-pointer select-none items-center gap-3 rounded-xl py-2 pl-3 pr-3 text-left text-[13px] leading-none text-[var(--ui-fg-soft)] outline-none transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-fg)]"
      :class="{
        'bg-[var(--ui-chip-active)] text-[var(--ui-fg)]':
          activeIndex === startIndex(group) + index
      }"
      @mouseenter="emit('activate', startIndex(group) + index)"
      @mousedown.prevent
      @click="emit('select', option)"
    >
      <img
        v-if="option.song.coverUrl && !broken.has(option.song.id)"
        :src="thumb(option.song.coverUrl)"
        alt=""
        loading="lazy"
        class="h-8 w-8 shrink-0 rounded-md object-cover"
        @error="markBroken(option.song.id)"
      />
      <span v-else class="h-8 w-8 shrink-0 rounded-md bg-[var(--ui-chip)]" />
      <span
        v-if="songBadge(option.song)"
        class="shrink-0 rounded-[4px] px-1 py-[1px] text-[12px] leading-none"
        :class="badgeClass(option.song)"
      >
        {{ t(songBadgeLabelKey(songBadge(option.song))) }}
      </span>
      <span class="min-w-0 flex-1 truncate">{{ option.name }}</span>
      <span
        class="max-w-[45%] shrink-0 truncate text-[12px] text-[var(--ui-fg-dim)]"
      >
        {{ option.song.artist }}
      </span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import type { NeteaseSong } from '@src/utils/netease'
import { songBadge, songBadgeLabelKey } from '@src/utils/song-badge'
export interface SearchSongOption {
  name: string
  song: NeteaseSong
}

export type SearchGroup = {
  name: string
  children: SearchSongOption[]
}

const { t } = useI18n({ useScope: 'global' })

/** VIP 金色、付费橙色、试听灰色 */
const badgeClass = (song: NeteaseSong): string => {
  switch (songBadge(song)) {
    case 'vip':
      return 'bg-[rgba(245,199,126,0.16)] text-[#f5c77e]'
    case 'pay':
      return 'bg-[rgba(255,138,76,0.16)] text-[#ff9a5c]'
    default:
      return 'bg-[var(--ui-chip)] text-[var(--ui-fg-dim)]'
  }
}

const props = defineProps<{
  loading: boolean
  error: string
  groups: SearchGroup[]
  total: number
  activeIndex: number
}>()

const emit = defineEmits<{
  select: [option: SearchSongOption]
  activate: [index: number]
}>()

/** 海报加载失败的歌曲，失败后退回占位块，避免破图图标 */
const broken = reactive(new Set<number>())

const markBroken = (id: number): void => {
  broken.add(id)
}

/** 网易云图片支持 ?param=WxH 取缩略图，减少首屏流量 */
const thumb = (url: string): string =>
  `${url}${url.includes('?') ? '&' : '?'}param=72y72`

/** 跨分组累加的起始下标，和父组件的键盘导航保持一致 */
const startIndex = (group: SearchGroup): number => {
  let start = 0
  for (const item of props.groups) {
    if (item.name === group.name) break
    start += item.children.length
  }
  return start
}
</script>
