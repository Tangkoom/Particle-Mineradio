<template>
  <div
    id="playlist-panel"
    class="w-75 h-full p-2 box-border transform transition-all duration-300 rounded-2xl"
    @click.stop
  >
    <div class="playlist-panel-sticky rounded-2xl p-[8px_12px]">
      <div class="flex items-center font-bold text-[var(--ui-fg)] text-[14px]">
        {{ t('queue.title') }}
      </div>
      <div class="text-[12px] text-[var(--ui-fg-dim)] mt-1">
        {{ t('queue.hint') }}
      </div>
      <div class="flex items-center gap-1.5 mt-2">
        <div
          v-for="item in tabList"
          :key="item.value"
          :class="{
            active: currentActive === item.value
          }"
          class="flex-1 min-w-0 text-center whitespace-nowrap p-[4px_5px] rounded-4xl border border-solid border-[var(--ui-line)] bg-[var(--ui-chip)] text-[var(--ui-fg-muted)] cursor-pointer text-[12px]"
          @click="activeClick(item.value)"
        >
          {{ t(item.name) }}
        </div>
      </div>
    </div>
    <div class="w-full h-[calc(100%-92.5px)] relative overflow-hidden">
      <MusicList
        v-if="currentActive === 1"
        :key="selectedPlaylist?.id ?? 'queue'"
        :playlist="selectedPlaylist"
        :songs="currentQueueSongs"
        @at-bottom="(v) => (isAtBottom = v)"
      />
      <MyPlaylist
        v-else-if="currentActive === 2"
        @open-music-list="onOpenMusicList"
        @at-bottom="(v) => (isAtBottom = v)"
      />
      <RankList
        v-else-if="currentActive === 4"
        @open-music-list="onOpenMusicList"
        @at-bottom="(v) => (isAtBottom = v)"
      />
      <div
        class="absolute bottom-0 z-10 w-full h-6 bg-linear-to-b from-transparent to-[var(--ui-panel)] transition-opacity duration-200 pointer-events-none"
        :class="{ 'opacity-0': isAtBottom }"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import MyPlaylist from './components/my-playlist.vue'
import RankList from './components/rank-list.vue'
import MusicList from './components/music-list.vue'
import { type NeteasePlaylist, type NeteaseSong } from '@src/utils/netease'
import { usePlayerStore } from '@src/stores/player'
import { useI18n } from 'vue-i18n'

const { t } = useI18n({ useScope: 'global' })

const playerStore = usePlayerStore()

const currentActive = ref<number>(1)
const tabList = ref<Record<string, any>[]>([
  { name: 'queue.tabQueue', value: 1 },
  { name: 'queue.tabMine', value: 2 },
  { name: 'queue.tabPodcast', value: 3 },
  { name: 'queue.tabRank', value: 4 }
])

const selectedPlaylist = ref<NeteasePlaylist | null>(null)
const selectedSongs = ref<NeteaseSong[] | null>(null)

/**
 * 「当前队列」tab 展示的歌曲来源：
 * 初始化或点击「每日推荐/最近播放」时使用外部注入的 songs；
 * 点击歌单时 selectedPlaylist 有值，此时不注入 songs，
 * 让 MusicList 落到 playlist 分支拉取歌单曲目；
 * 都为空时回退到播放器当前队列，让用户启动后即可看到正在播放的列表
 */
const currentQueueSongs = computed<NeteaseSong[] | null>(() => {
  // 选中歌单时走 playlist 分支，避免 songs 抢占
  if (selectedPlaylist.value) return null
  if (selectedSongs.value && selectedSongs.value.length)
    return selectedSongs.value
  if (playerStore.queue.length) return playerStore.queue
  return null
})

const isAtBottom = ref<boolean>(false)

const activeClick = (id: number): void => {
  currentActive.value = id
}

/** 点击歌单条目：保存选中歌单并切换到音乐列表视图 */
const onOpenMusicList = (playlist: NeteasePlaylist): void => {
  selectedPlaylist.value = playlist
  selectedSongs.value = null
  currentActive.value = 1
  // 切换视图后回到顶部，避免沿用上一次滚动位置
  isAtBottom.value = false
}

/** 直接传入歌曲数组（每日推荐/最近播放）并切换到音乐列表视图 */
const openSongsView = (songs: NeteaseSong[]): void => {
  selectedSongs.value = songs
  selectedPlaylist.value = null
  currentActive.value = 1
  isAtBottom.value = false
}

defineExpose({ currentActive, openSongsView })
</script>

<style scoped lang="scss">
#playlist-panel {
  --playlist-panel-open-ms: var(--mineradio-playlist-panel-open-ms, 280ms);
  --playlist-panel-close-ms: var(--mineradio-playlist-panel-close-ms, 180ms);
  --playlist-panel-motion-ms: var(--playlist-panel-open-ms);
  --playlist-sticky-blur: 38px;
  --playlist-toolbar-blur: 28px;
  --playlist-sticky-a1: 0.94;
  --playlist-sticky-a2: 0.9;
  --playlist-sticky-a3: 0.78;
  --playlist-toolbar-a1: 0.88;
  --playlist-toolbar-a2: 0.82;
  --playlist-toolbar-a3: 0.68;
  background: var(--ui-panel);
  border: 1px solid var(--ui-line);
  backdrop-filter: blur(40px) saturate(1.4);
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.45);
  overscroll-behavior: contain;
  will-change: transform, opacity;
  contain: layout paint;
  .playlist-panel-sticky {
    background:
      linear-gradient(
        180deg,
        color-mix(in srgb, var(--ui-panel) 94%, transparent),
        color-mix(in srgb, var(--ui-panel) 90%, transparent) 70%,
        color-mix(in srgb, var(--ui-panel) 78%, transparent)
      ),
      linear-gradient(
        135deg,
        color-mix(in srgb, var(--ui-fg) 6%, transparent),
        color-mix(in srgb, var(--ui-fg) 2%, transparent) 42%,
        rgba(var(--fc-accent-rgb), 0.048)
      );
    border: 1px solid var(--ui-line);
    border-top-color: color-mix(in srgb, var(--ui-fg) 16%, transparent);
    backdrop-filter: blur(var(--playlist-sticky-blur, 38px)) saturate(1.34)
      brightness(1.06);
    -webkit-backdrop-filter: blur(var(--playlist-sticky-blur, 38px))
      saturate(1.34) brightness(1.06);
    box-shadow:
      0 18px 46px rgba(0, 0, 0, 0.44),
      inset 0 1px 0 rgba(255, 255, 255, 0.11),
      inset 0 -1px 0 rgba(255, 255, 255, 0.045);
    isolation: isolate;
    &::after {
      content: '';
      position: absolute;
      left: 14px;
      right: 14px;
      bottom: 0;
      height: 1px;
      background: linear-gradient(
        90deg,
        transparent,
        rgba(255, 255, 255, 0.24),
        rgba(var(--fc-accent-rgb), 0.22),
        transparent
      );
      pointer-events: none;
    }
  }
}

.active {
  background: var(--ui-chip-active);
  border-color: color-mix(in srgb, var(--ui-fg) 26%, transparent);
  color: var(--ui-fg);
}

.item {
  will-change: transform, opacity;
  &:hover {
    background: var(--ui-hover);
  }
}
</style>
