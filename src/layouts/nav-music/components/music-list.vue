<template>
  <div
    v-if="loading"
    class="flex items-center justify-center gap-2 mt-3.5 text-[12px] text-[var(--ui-fg-muted)]"
  >
    <LoaderCircle :size="14" class="animate-spin" />
    {{ t('common.loading') }}
  </div>
  <div
    v-else-if="!musicList.length"
    class="mt-3.5 text-center text-[12px] text-[var(--ui-fg-dim)]"
  >
    {{ t('queue.empty') }}
  </div>
  <div
    v-else
    ref="scrollRef"
    class="music-list-scroll h-full overflow-y-auto overscroll-contain"
    @scroll.passive="onScroll"
  >
    <!-- 撑起总高度，让滚动条反映真实列表长度 -->
    <div :style="{ height: `${totalHeight}px`, position: 'relative' }">
      <!-- 渲染窗口：所有可见项放在这个容器里，整体 translateY 平移，
           避免给每个 item 单独改 top 触发几十次 layout -->
      <div
        :style="{
          transform: windowTransform,
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          willChange: 'transform'
        }"
      >
        <div
          v-for="entry in visibleEntries"
          :key="entry.id"
          :style="{
            height: `${ITEM_CONTENT}px`,
            marginBottom: `${GAP}px`
          }"
          class="item mt-3.5 flex items-center gap-2.5 p-2 rounded-[10px] bg-[var(--ui-chip)] border border-solid border-[var(--ui-line)] cursor-pointer transform transition-all duration-200"
          :class="{
            'bg-[var(--ui-chip)]! border-[var(--ui-line)]!':
              playerStore.current?.id === entry.id
          }"
          @click="onPlaySong(entry._index)"
        >
          <img
            :src="entry.coverUrl"
            :alt="entry.name"
            class="w-9.5 h-9.5 rounded-md object-cover bg-[var(--ui-chip)]"
            loading="lazy"
            @error="hideBrokenCover"
          />
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span
                v-if="songBadge(entry)"
                class="shrink-0 rounded-[4px] px-1 py-[1px] text-[10px] leading-none"
                :class="badgeClass(entry)"
              >
                {{ t(songBadgeLabelKey(songBadge(entry))) }}
              </span>
              <span class="text-[12px] text-[var(--ui-fg-soft)] truncate">
                {{ entry.name }}
              </span>
            </div>
            <div class="text-[10.5px] text-[var(--ui-fg-dim)] truncate">
              {{ entry.artist }}
            </div>
          </div>
          <div
            class="text-[10px] text-[var(--ui-fg-dim)] tabular-nums pr-1"
          >
            {{ formatPlayTime(entry.duration / 1000) }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { LoaderCircle } from '@lucide/vue'
import { usePlayerStore, formatPlayTime } from '@src/stores/player'
import { useUserStore } from '@src/stores/user'
import type {
  NeteasePlaylist,
  NeteaseSong
} from '@src/utils/netease'
import { getActivePlaylistSongs } from '@src/utils/provider'
import { songBadge, songBadgeLabelKey } from '@src/utils/song-badge'
import { useI18n } from 'vue-i18n'

const { t } = useI18n({ useScope: 'global' })

const props = defineProps<{
  playlist: NeteasePlaylist | null
  songs: NeteaseSong[] | null
}>()

const emits = defineEmits<{
  (e: 'at-bottom', value: boolean): void
}>()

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

const playerStore = usePlayerStore()
const userStore = useUserStore()

/** 歌单分支自己拉的曲目；queue 分支直接用父组件传进来的 songs */
const loadedSongs = ref<NeteaseSong[]>([])
const musicList = computed<NeteaseSong[]>(() =>
  props.songs?.length ? props.songs : loadedSongs.value
)
const loading = ref(false)

/** 封面 404 时隐藏，避免出现浏览器破图图标 */
const hideBrokenCover = (event: Event): void => {
  const img = event.target as HTMLImageElement
  img.style.visibility = 'hidden'
}

/** 每项内容高度：img 38 + padding 16 + border 2 */
const ITEM_CONTENT = 56
/** 项与项之间的间距 */
const GAP = 14
/** 单项总步进 = 内容 + 间距，用于 spacer 高度与 translateY 计算 */
const ITEM_HEIGHT = ITEM_CONTENT + GAP
/** 上下额外渲染的缓冲项数，覆盖快速滚动一帧的位移 */
const BUFFER = 6

const scrollRef = ref<HTMLElement | null>(null)
const renderStart = ref(0)
const renderCount = ref(20)

const totalHeight = computed(() => musicList.value.length * ITEM_HEIGHT)

const windowTransform = computed(
  () => `translateY(${renderStart.value * ITEM_HEIGHT}px)`
)

interface RenderEntry extends NeteaseSong {
  _index: number
}

const visibleEntries = computed<RenderEntry[]>(() => {
  const start = renderStart.value
  const end = Math.min(musicList.value.length, start + renderCount.value)
  const arr: RenderEntry[] = []
  for (let i = start; i < end; i++) {
    const song = musicList.value[i]
    if (!song) continue
    arr.push({ ...song, _index: i })
  }
  return arr
})

let rafId: number | null = null

const applyScroll = (): void => {
  rafId = null
  const el = scrollRef.value
  if (!el) return
  const visible = Math.max(1, Math.ceil(el.clientHeight / ITEM_HEIGHT))
  // 期望渲染窗口起点：让可视区位于窗口中部，上下都有缓冲
  const desiredStart = Math.max(
    0,
    Math.floor(el.scrollTop / ITEM_HEIGHT) - BUFFER
  )
  const desiredCount = visible + BUFFER * 2
  // 仅在区间变化时更新 renderStart/renderCount，
  // 否则 Vue patch 会重复触发不必要的 vnode diff
  if (
    desiredStart !== renderStart.value ||
    desiredCount !== renderCount.value
  ) {
    renderStart.value = desiredStart
    renderCount.value = desiredCount
  }
  emits('at-bottom', el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
}

const onScroll = (): void => {
  // rAF 节流：一帧内多次 scroll 事件只跑一次重算
  if (rafId !== null) return
  rafId = requestAnimationFrame(applyScroll)
}

const loadSongs = async (): Promise<void> => {
  loading.value = true
  try {
    // 外部直接传了歌曲（每日推荐 / 最近播放 / 播放器队列）就不用拉接口
    if (!props.songs?.length && props.playlist) {
      loadedSongs.value = await getActivePlaylistSongs(props.playlist)
    } else if (!props.songs?.length) {
      loadedSongs.value = []
    }
    renderStart.value = 0
    if (scrollRef.value) scrollRef.value.scrollTop = 0
    await nextTick()
    applyScroll()
  } catch (error) {
    loadedSongs.value = []
    playerStore.error = error instanceof Error ? error.message : '加载歌单失败'
  } finally {
    loading.value = false
  }
}

/** 点击歌曲：在当前歌单曲目队列中播放 */
const onPlaySong = (index: number): void => {
  if (!musicList.value.length) return
  void playerStore.playPlaylist(musicList.value, index)
}

onMounted(() => {
  void loadSongs()
  applyScroll()
})

// 队列内容变化（播放器里换歌、追加歌曲）时重置渲染窗口
watch(
  () => [props.songs, props.songs?.length] as const,
  () => {
    renderStart.value = 0
    void nextTick(applyScroll)
  }
)

// 歌单切换时重新拉取
watch(
  () => props.playlist,
  () => void loadSongs()
)

// 收藏 / 取消收藏后：只有正在查看的歌单发生变化时才重新拉取
watch(
  () => userStore.playlistVersion,
  () => {
    if (props.playlist && props.playlist.id === userStore.playlistChangedId) {
      void loadSongs()
    }
  }
)

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId)
})

defineExpose({ scrollRef })
</script>

<style scoped lang="scss">
.item {
  &:hover {
    background: var(--ui-hover);
  }
}
</style>
