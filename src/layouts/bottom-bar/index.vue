<template>
  <div class="w-full p-[20px_100px] box-border">
    <div
      id="common-transparent"
      class="relative border border-solid border-[#171717] shadow-lg rounded-4xl p-[8px_15px] flex items-center justify-between overflow-visible"
    >
      <div class="w-60 flex items-center">
        <!-- 圆环进度 + 居中旋转封面：点击封面进入 3D 歌词 / 唱片舞台 -->
        <div
          class="relative w-12 h-12 flex items-center justify-center shrink-0 cursor-pointer"
          :title="t('player.lyrics')"
          @click.stop="openLyricsStage"
        >
          <svg
            class="absolute inset-0 -rotate-90 cursor-pointer cover-ring"
            viewBox="0 0 48 48"
          >
            <circle
              cx="24"
              cy="24"
              r="22"
              fill="none"
              stroke-width="2"
              class="cover-ring-track"
            />
            <circle
              cx="24"
              cy="24"
              r="22"
              fill="none"
              stroke-width="2"
              stroke-linecap="round"
              :stroke-dasharray="CIRCUMFERENCE"
              :stroke-dashoffset="CIRCUMFERENCE * (1 - progressPct / 100)"
              class="cover-ring-progress"
            />
          </svg>
          <img
            v-if="playerStore.current?.coverUrl && !coverError"
            :src="playerStore.current.coverUrl"
            :alt="playerStore.current.name"
            class="w-10 h-10 rounded-full object-cover bg-[var(--ui-field)] cover-img"
            :class="{ 'is-playing': playerStore.isPlaying }"
            @error="coverError = true"
          />
          <div
            v-else
            class="w-10 h-10 rounded-full bg-[var(--ui-field)] flex items-center justify-center"
          >
            <Music color="currentColor" :size="18" />
          </div>
        </div>
        <div class="ml-1.5 min-w-0">
          <div class="text-[var(--ui-fg)] text-[14px] truncate w-31.5">
            {{ playerStore.current?.name || t('player.notPlaying') }}
          </div>
          <div class="text-[var(--ui-fg)] text-[12px] truncate w-31.5">
            {{ playerStore.current?.artist || '--' }}
          </div>
        </div>
        <!-- 红心收藏 / 收藏到歌单：仅网易云歌曲可用，尺寸与中间控制按钮对齐 -->
        <div
          v-if="playerStore.current?.provider === 'netease'"
          class="ml-auto flex items-center gap-0.5"
        >
          <div
            class="cursor-pointer p-1 rounded-lg common-transparent flex items-center justify-center"
            :title="liked ? t('favorite.unlike') : t('favorite.like')"
            @click.stop="toggleLike"
          >
            <Heart
              :size="18"
              :fill="liked ? 'currentColor' : 'none'"
              :class="{ 'heart-liked': liked }"
            />
          </div>
          <div class="relative">
            <div
              class="cursor-pointer p-1 rounded-lg common-transparent flex items-center justify-center"
              :class="{ 'bg-[var(--ui-chip)]': showPlaylistMenu }"
              :title="t('favorite.addToPlaylist')"
              @click.stop="togglePlaylistMenu"
            >
              <ListPlus :size="18" color="currentColor" />
            </div>
            <Transition name="quality-menu">
              <div
                v-if="showPlaylistMenu"
                class="absolute bottom-full left-0 mb-2 w-56 max-h-64 overflow-y-auto rounded-xl border border-[var(--ui-line)] bg-[var(--ui-panel)] backdrop-blur-xl shadow-2xl z-50 p-1"
                @click.stop
              >
                <div class="px-2.5 py-1.5 text-[12px] text-[var(--ui-fg-dim)]">
                  {{ t('favorite.addToPlaylist') }}
                </div>
                <div
                  v-for="playlist in addablePlaylists"
                  :key="playlist.id"
                  class="flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer hover:bg-[var(--ui-chip)] transition"
                  :class="{ 'pointer-events-none opacity-50': addBusy }"
                  @click.stop="addToPlaylist(playlist)"
                >
                  <img
                    v-if="playlist.coverImgUrl"
                    :src="playlist.coverImgUrl"
                    alt=""
                    class="w-6 h-6 rounded object-cover shrink-0"
                    loading="lazy"
                  />
                  <div
                    v-else
                    class="w-6 h-6 rounded bg-[var(--ui-field)] flex items-center justify-center shrink-0"
                  >
                    <ListMusic :size="12" color="currentColor" />
                  </div>
                  <span class="text-[12px] text-[var(--ui-fg)] truncate">
                    {{ playlist.name }}
                  </span>
                </div>
                <div
                  v-if="!addablePlaylists.length"
                  class="px-2.5 py-2 text-[12px] text-[var(--ui-fg-dim)]"
                >
                  {{ t('favorite.noPlaylists') }}
                </div>
              </div>
            </Transition>
          </div>
        </div>
      </div>
      <div class="flex items-center">
        <div
          class="cursor-pointer p-1 rounded-lg common-transparent mx-2"
          @click="playerStore.cyclePlayOrder()"
        >
          <Repeat
            v-if="playerStore.playOrder === 'repeat'"
            color="currentColor"
            :size="18"
          />
          <Repeat1
            v-else-if="playerStore.playOrder === 'repeat1'"
            color="currentColor"
            :size="18"
          />
          <Shuffle
            v-else-if="playerStore.playOrder === 'shuffle'"
            color="currentColor"
            :size="18"
          />
        </div>
        <div
          class="cursor-pointer p-1 rounded-lg common-transparent mx-2"
          @click="playerStore.playPrev()"
        >
          <SkipBack color="currentColor" :size="18" />
        </div>
        <div
          id="common-transparent"
          class="cursor-pointer p-3 rounded-4xl"
          @click="playerStore.togglePlay()"
        >
          <LoaderCircle
            v-if="playerStore.loading"
            color="currentColor"
            :size="18"
            class="animate-spin"
          />
          <Pause
            v-else-if="playerStore.isPlaying"
            color="currentColor"
            :size="18"
          />
          <Play v-else color="currentColor" :size="18" />
        </div>
        <div
          class="cursor-pointer p-1 rounded-lg common-transparent mx-2"
          @click="playerStore.playNext()"
        >
          <SkipForward color="currentColor" :size="18" />
        </div>
        <div class="cursor-pointer p-1 rounded-lg common-transparent mx-2">
          <ListMusic
            color="currentColor"
            :size="18"
            @click.stop="openMusicList"
          />
        </div>
      </div>
      <div class="flex items-center justify-between w-60">
        <div
          @click.stop="toggleQualityMenu"
          class="relative text-[var(--ui-fg)] text-[14px] font-500 cursor-pointer p-1 rounded-lg common-transparent"
          :class="{ 'bg-[var(--ui-chip)]': showQualityMenu }"
        >
          {{ qualityLabelText }}
          <Transition name="quality-menu">
            <div
              v-if="showQualityMenu"
              class="absolute bottom-full mb-2 right-0 w-52 rounded-xl border border-[var(--ui-line)] bg-[var(--ui-panel)] backdrop-blur-xl shadow-2xl z-50 p-1"
              @click.stop
            >
              <div
                v-for="opt in qualityOptions"
                :key="opt.value"
                class="flex items-center justify-between px-2.5 py-1.5 rounded-lg cursor-pointer text-[var(--ui-fg)] text-[12px] hover:bg-[var(--ui-chip)] transition"
                :class="{
                  'bg-[var(--ui-chip)]': playerStore.quality === opt.value
                }"
                @click.stop="onSelectQuality(opt.value)"
              >
                <span class="font-500">{{ t(opt.label) }}</span>
                <span class="text-[12px] text-[var(--ui-fg-dim)]">{{
                  t(opt.desc)
                }}</span>
              </div>
            </div>
          </Transition>
        </div>
        <div
          class="text-[var(--ui-fg)] text-[14px] font-500 cursor-pointer p-1 rounded-lg common-transparent"
          :class="{ 'text-[var(--ui-fg-dim)]!': !lyricsActive }"
          @click="toggleLyrics"
        >
          {{ t('player.lyrics') }}
        </div>
        <!-- 音量：图标点击静音，hover 出垂直滑条 -->
        <div
          class="group relative cursor-pointer p-1 rounded-lg common-transparent"
          @wheel.prevent="onVolumeWheel"
        >
          <component
            :is="volumeIcon"
            color="currentColor"
            :size="18"
            @click="playerStore.toggleMute()"
          />
          <div
            class="absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 scale-[0.92] origin-bottom flex flex-col items-center gap-1.5 pt-2.5 px-2 pb-2 rounded-xl bg-[var(--ui-panel)] border border-[var(--ui-line)] shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-[20px] backdrop-saturate-[1.4] opacity-0 pointer-events-none transition duration-180 ease z-30 group-hover:scale-100 group-hover:opacity-100 group-hover:pointer-events-auto"
          >
            <div
              class="relative w-1.5 h-20 rounded bg-[var(--ui-chip)] overflow-hidden"
              @click.stop
            >
              <div
                class="volume-fill absolute inset-x-0 bottom-0 rounded transition-[height] duration-80 ease"
                :style="{ height: `${effectiveVolume}%` }"
              />
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                :value="effectiveVolume"
                class="absolute inset-0 w-full h-full m-0 p-0 opacity-0 cursor-pointer [writing-mode:vertical-lr] [direction:rtl]"
                @input="onVolumeInput"
              />
            </div>
            <div
              class="text-[var(--ui-fg)] text-[12px] text-center tabular-nums"
            >
              {{ effectiveVolume }}
            </div>
          </div>
        </div>
        <div
          class="cursor-pointer p-1 rounded-lg common-transparent"
          @click="openImmersion"
        >
          <Sparkles color="currentColor" :size="18" />
        </div>
        <div class="text-[var(--ui-fg)] text-[14px] tabular-nums">
          {{ currentTimeText }} / {{ durationText }}
        </div>
      </div>
      <!-- 收藏 / 收藏到歌单的轻提示 -->
      <Transition name="quality-menu">
        <div
          v-if="hint"
          class="absolute -top-10 left-1/2 -translate-x-1/2 max-w-[70vw] truncate px-3 py-1 rounded-full border border-[var(--ui-line)] bg-[var(--ui-panel)] backdrop-blur-xl text-[12px] text-[var(--ui-fg)] shadow-lg z-50"
        >
          {{ hint }}
        </div>
      </Transition>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  Music,
  Volume2,
  Volume1,
  Volume,
  VolumeOff,
  Sparkles,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  Pause,
  Play,
  SkipForward,
  ListMusic,
  ListPlus,
  Heart,
  LoaderCircle
} from '@lucide/vue'
import { usePlayerStore, formatPlayTime } from '@src/stores/player'
import { useUserStore } from '@src/stores/user'
import { markRaw } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  NETEASE_QUALITY_OPTIONS,
  addSongToPlaylist,
  type NeteasePlaylist,
  type NeteaseQuality
} from '@src/utils/netease'
import {
  ensureLikedLoaded,
  isSongLiked,
  toggleSongLiked
} from '@src/utils/favorites'
import { getActiveUserPlaylists } from '@src/utils/provider'

const emits = defineEmits(['openImmersion', 'openMusicList', 'openLyrics'])

const props = withDefaults(
  defineProps<{
    /** 「词」按钮的状态：由父级控制，保证临时歌词舞台与按钮同步 */
    lyricsActive?: boolean
  }>(),
  { lyricsActive: false }
)

const { t } = useI18n({ useScope: 'global' })

const playerStore = usePlayerStore()
const userStore = useUserStore()

/** 歌词面板开关：父级通过 openLyrics 事件控制显示 */
const showQualityMenu = ref<boolean>(false)
const coverError = ref<boolean>(false)

/** 红心 / 收藏到歌单的交互状态 */
const showPlaylistMenu = ref<boolean>(false)
const likeBusy = ref<boolean>(false)
const addBusy = ref<boolean>(false)
const hint = ref<string>('')
let hintTimer: ReturnType<typeof setTimeout> | null = null

const showHint = (text: string): void => {
  hint.value = text
  if (hintTimer) clearTimeout(hintTimer)
  hintTimer = setTimeout(() => {
    hint.value = ''
    hintTimer = null
  }, 1800)
}

/** 当前歌曲是否已收藏（读 favorites 的响应式缓存） */
const liked = computed<boolean>(() => {
  const song = playerStore.current
  return song?.provider === 'netease' ? isSongLiked(song.id) : false
})

/** 「我喜欢的音乐」：红心歌单，收藏菜单里由红心按钮负责 */
const isLikedPlaylist = (playlist: NeteasePlaylist): boolean =>
  playlist.specialType === 5 || playlist.name === '我喜欢的音乐'

/** 收藏菜单里排除「我喜欢的音乐」：红心按钮已经覆盖这个歌单 */
const addablePlaylists = computed<NeteasePlaylist[]>(() =>
  userStore.playlists.filter((playlist) => !isLikedPlaylist(playlist))
)

// 登录后加载一次「我喜欢的音乐」ID 列表，切歌时直接读缓存
watch(
  () => userStore.profile?.userId,
  (uid) => {
    if (uid) void ensureLikedLoaded(uid)
  },
  { immediate: true }
)

// 切歌时收起「收藏到歌单」菜单，避免误存到下一首
watch(
  () => playerStore.current?.id,
  () => {
    showPlaylistMenu.value = false
  }
)

watch(
  () => playerStore.current?.coverUrl,
  () => {
    coverError.value = false
  }
)

const qualityOptions = NETEASE_QUALITY_OPTIONS
const currentQualityLabel = computed(
  () =>
    qualityOptions.find((o) => o.value === playerStore.quality)?.label ??
    t('player.quality.highest')
)

/** 音质标签参与翻译，随语言切换实时更新 */
const qualityLabelText = computed(() => t(currentQualityLabel.value))

const toggleLyrics = (): void => {
  emits('openLyrics', !props.lyricsActive)
}

/** 点击底部封面：进入歌词 / 唱片舞台 */
const openLyricsStage = (): void => {
  if (!playerStore.current) return
  emits('openLyrics', true)
}

const toggleQualityMenu = (): void => {
  showQualityMenu.value = !showQualityMenu.value
}

const onSelectQuality = (q: NeteaseQuality): void => {
  playerStore.setQuality(q)
  showQualityMenu.value = false
}

/** 红心：收藏 / 取消收藏当前歌曲 */
const toggleLike = async (): Promise<void> => {
  const song = playerStore.current
  const uid = userStore.profile?.userId
  if (!song || song.provider !== 'netease') return
  if (!uid) {
    showHint(t('favorite.loginRequired'))
    return
  }
  if (likeBusy.value) return
  likeBusy.value = true
  try {
    const nowLiked = await toggleSongLiked(uid, song.id)
    // 「我喜欢的音乐」歌曲数同步 ±1，再拉一次服务端数据校正
    const likedPlaylist = userStore.playlists.find(isLikedPlaylist)
    if (likedPlaylist) {
      userStore.updatePlaylistTrackCount(likedPlaylist.id, nowLiked ? 1 : -1)
      userStore.markPlaylistChanged(likedPlaylist.id)
    }
    showHint(nowLiked ? t('favorite.likeSuccess') : t('favorite.unlikeSuccess'))
  } catch (error) {
    showHint(error instanceof Error ? error.message : t('favorite.failed'))
  } finally {
    likeBusy.value = false
  }
}

/** 打开/关闭「收藏到歌单」菜单；歌单为空时先补一次 */
const togglePlaylistMenu = (): void => {
  const song = playerStore.current
  if (!song || song.provider !== 'netease') return
  if (!userStore.profile?.userId) {
    showHint(t('favorite.loginRequired'))
    return
  }
  showPlaylistMenu.value = !showPlaylistMenu.value
  if (showPlaylistMenu.value) void ensurePlaylists()
}

const ensurePlaylists = async (): Promise<void> => {
  const uid = userStore.profile?.userId
  if (!uid || userStore.playlists.length) return
  try {
    const playlists = await getActiveUserPlaylists(uid)
    userStore.setPlaylists(playlists)
  } catch {
    // 拉取失败时菜单里显示「暂无歌单」，不打断播放
  }
}

/** 收藏当前歌曲到选中的歌单 */
const addToPlaylist = async (playlist: NeteasePlaylist): Promise<void> => {
  const song = playerStore.current
  if (!song || song.provider !== 'netease' || addBusy.value) return
  addBusy.value = true
  try {
    await addSongToPlaylist(playlist.id, song.id)
    // 目标歌单歌曲数立即 +1；打开「我的歌单」时会再拉服务端数据校正
    userStore.updatePlaylistTrackCount(playlist.id, 1)
    userStore.markPlaylistChanged(playlist.id)
    showHint(t('favorite.addedTo', { name: playlist.name }))
    showPlaylistMenu.value = false
  } catch (error) {
    showHint(error instanceof Error ? error.message : t('favorite.failed'))
  } finally {
    addBusy.value = false
  }
}

/** 点击 bottom-bar 外部时关闭下拉：bottom-bar 容器内的事件不会冒泡到 document */
const onDocClick = (): void => {
  showQualityMenu.value = false
  showPlaylistMenu.value = false
}

/** 实际生效的音量：静音时按 0 处理 */
const effectiveVolume = computed(() =>
  playerStore.muted ? 0 : playerStore.volume
)

const volumeIcon = computed(() => {
  const v = effectiveVolume.value
  if (v === 0) return markRaw(VolumeOff)
  if (v >= 90) return markRaw(Volume2)
  if (v >= 50) return markRaw(Volume1)
  return markRaw(Volume)
})

const onVolumeInput = (e: Event): void => {
  const target = e.target as HTMLInputElement
  playerStore.setVolume(Number(target.value))
}

/** 鼠标滚轮在音量图标上微调音量 */
const onVolumeWheel = (e: WheelEvent): void => {
  const delta = e.deltaY < 0 ? 5 : -5
  playerStore.setVolume(playerStore.volume + delta)
}

// ============ 圆环进度 / 跳转 ============
const RING_RADIUS = 22
const CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

const progressPct = computed(() => {
  const d = playerStore.duration
  if (!d || !Number.isFinite(d)) return 0
  return Math.min(100, (playerStore.currentTime / d) * 100)
})

// 缓存时间格式化结果，避免每次渲染重复调用 formatPlayTime
const currentTimeText = computed(() => formatPlayTime(playerStore.currentTime))
const durationText = computed(() => formatPlayTime(playerStore.duration))

const openImmersion = (): void => {
  emits('openImmersion')
}

const openMusicList = (): void => {
  emits('openMusicList')
}

onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  if (hintTimer) clearTimeout(hintTimer)
})
</script>

<style scoped lang="scss">
.cover-ring {
  /* hover 时圆环增粗，方便点击 */
  &:hover circle {
    stroke-width: 2.6;
  }
}

.cover-ring-progress {
  /* 进度变化时平滑过渡，避免每秒抖动 */
  stroke: var(--ui-fg);
  transition: stroke-dashoffset 0.1s linear;
}

.cover-ring-track {
  stroke: color-mix(in srgb, var(--ui-fg) 16%, transparent);
}

/* 音量填充条跟随主题色 */
.volume-fill {
  background: linear-gradient(
    to bottom,
    var(--ui-fg),
    color-mix(in srgb, var(--ui-fg) 70%, transparent)
  );
}

/* 封面旋转：默认暂停，加 .is-playing 后开始旋转；暂停时停在当前角度 */
.cover-img {
  animation: cover-spin 12s linear infinite;
  animation-play-state: paused;
  will-change: transform;

  &.is-playing {
    animation-play-state: running;
  }
}

@keyframes cover-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

/* 音质下拉框进出动画 */
.quality-menu-enter-active,
.quality-menu-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}
.quality-menu-enter-from,
.quality-menu-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

/* 红心：深色主题用亮粉，浅色主题加深保证对比 */
.heart-liked {
  color: #ff5f7e;
}

:global(html[data-ui-tone='light'] #common-transparent .heart-liked) {
  color: #d21f3c;
  stroke: #d21f3c;
}
</style>
