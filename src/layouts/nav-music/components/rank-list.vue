<template>
  <div
    v-if="loading && !charts.length"
    class="flex items-center justify-center gap-2 mt-3.5 text-[12px] text-[var(--ui-fg-muted)]"
  >
    <LoaderCircle :size="14" class="animate-spin" />
    {{ t('common.loading') }}
  </div>
  <div
    v-else-if="!charts.length"
    class="mt-3.5 px-2 text-center text-[12px] leading-5 text-[var(--ui-fg-dim)]"
  >
    {{ error || t('rank.empty') }}
  </div>
  <div
    v-else
    ref="scrollRef"
    class="rank-list-scroll h-full overflow-y-auto overscroll-contain"
    @scroll.passive="onScroll"
  >
    <div
      v-for="item in charts"
      :key="item.id"
      class="item mt-3.5 flex items-center gap-2.5 p-2 rounded-[10px] bg-[var(--ui-chip)] border border-solid border-[var(--ui-line)] cursor-pointer transform transition-all duration-200"
      @click.stop="openMusicList(item)"
    >
      <div
        class="playlist-card group cursor-pointer rounded-xl box-border transition-all duration-200"
        :class="{
          'playlist-card-loading': playingId === item.id
        }"
        :title="item.name"
        @click.stop="onPlayChart(item)"
      >
        <div
          class="relative w-9.5 h-9.5 aspect-square rounded-md overflow-hidden bg-[#1a1f29]"
        >
          <img
            v-if="item.coverImgUrl"
            :src="item.coverImgUrl"
            alt=""
            :class="{
              'playlist-card-loading': playingId === item.id
            }"
            class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            loading="lazy"
          />
          <div v-else class="w-full h-full flex items-center justify-center">
            <ChartNoAxesColumn
              color="rgba(255,255,255,0.6)"
              :size="22"
            />
          </div>
          <div
            class="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
          >
            <LoaderCircle
              v-if="playingId === item.id"
              color="currentColor"
              :size="22"
              class="animate-spin"
            />
            <Play v-else color="currentColor" :size="22" :fill="'white'" />
          </div>
        </div>
      </div>
      <div class="min-w-0 flex-1">
        <div class="truncate text-[12px] text-[var(--ui-fg-soft)]">
          {{ item.name }}
        </div>
        <div class="truncate text-[10.5px] text-[var(--ui-fg-dim)]">
          {{
            item.updateFrequency ||
            t('unit.tracks', { value: item.trackCount })
          }}
        </div>
      </div>
      <ChevronRight
        :size="16"
        class="shrink-0 text-[var(--ui-fg-dim)]"
        aria-hidden="true"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  ChartNoAxesColumn,
  ChevronRight,
  LoaderCircle,
  Play
} from '@lucide/vue'
import { usePlayerStore } from '@src/stores/player'
import { useUserStore } from '@src/stores/user'
import type { NeteasePlaylist, NeteaseToplist } from '@src/utils/netease'
import { getActivePlaylistSongs, getActiveToplists } from '@src/utils/provider'
import { useI18n } from 'vue-i18n'

const { t } = useI18n({ useScope: 'global' })

const emits = defineEmits<{
  (e: 'open-music-list', playlist: NeteasePlaylist): void
  (e: 'at-bottom', value: boolean): void
}>()

const playerStore = usePlayerStore()
const userStore = useUserStore()

const scrollRef = ref<HTMLElement | null>(null)
const charts = ref<NeteaseToplist[]>([])
const loading = ref(true)
const error = ref('')
const playingId = ref<number | null>(null)

/** 榜单数据变化不频繁，缓存 60 秒，避免来回切 tab 重复拉取 */
const CACHE_MS = 60 * 1000
let cachedCharts: NeteaseToplist[] | null = null
let cachedAt = 0

const onScroll = (): void => {
  const el = scrollRef.value
  if (!el) return
  emits('at-bottom', el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
}

const load = async (force = false): Promise<void> => {
  if (!force && cachedCharts && Date.now() - cachedAt < CACHE_MS) {
    charts.value = cachedCharts
    loading.value = false
    await nextTick()
    onScroll()
    return
  }

  loading.value = true
  error.value = ''
  try {
    const list = await getActiveToplists()
    charts.value = list
    // 空列表（例如 QQ 音乐）不缓存，避免切回网易云时读到空结果
    if (list.length) {
      cachedCharts = list
      cachedAt = Date.now()
    }
  } catch (err) {
    charts.value = []
    error.value = err instanceof Error ? err.message : t('rank.failed')
  } finally {
    loading.value = false
    await nextTick()
    onScroll()
  }
}

/** 点击封面：直接播放整个榜单 */
const onPlayChart = async (chart: NeteasePlaylist): Promise<void> => {
  if (playingId.value !== null) return
  playingId.value = chart.id
  try {
    const songs = await getActivePlaylistSongs(chart)
    if (!songs.length) {
      playerStore.error = `榜单「${chart.name}」暂无可播放歌曲`
      return
    }
    await playerStore.playPlaylist(songs, 0)
  } catch (err) {
    playerStore.error = err instanceof Error ? err.message : '加载榜单失败'
  } finally {
    playingId.value = null
  }
}

/** 点击榜单条目：通知父级切换到歌曲列表视图 */
const openMusicList = (chart: NeteasePlaylist): void => {
  emits('open-music-list', chart)
}

onMounted(() => {
  void load()
})

// 切换音乐来源后按新的账号状态重新拉取
watch(
  () => userStore.activeProvider,
  () => void load(true)
)
</script>

<style scoped lang="scss">
.item {
  &:hover {
    background: var(--ui-hover);
  }
}
</style>
