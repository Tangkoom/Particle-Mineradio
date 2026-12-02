<template>
  <div
    class="h-full w-full flex flex-col relative"
    @click.stop="isNavTransition = false"
  >
    <ThreeBg
      class="absolute inset-0"
      :controllable="isImmersion"
      :lyrics-overlay="isLyricsStage"
    />
    <!-- 歌词舞台：叠在当前背景场景之上，按主题定制位置 / 颜色 / 粒子 -->
    <LyricsStage
      v-if="isLyricsStage"
      class="absolute inset-0"
      :theme="userStore.settings.theme"
      :controllable="isImmersion"
    />
    <NavHeader
      class="transform transition-all duration-300"
      :class="{
        '-translate-y-full opacity-0': isImmersion
      }"
    />
    <div class="w-full h-[calc(100%-48px)] pointer-events-none">
      <div
        class="relative w-full h-[calc(100%-100px)] p-5 pb-0 box-border flex items-center justify-between pointer-events-none"
      >
        <div
          class="w-[35%] h-full rounded-2xl relative transform transition-all duration-300 ease-in-out opacity-100% daily-review-card pointer-events-auto"
          :class="{
            '-translate-x-full opacity-0': isImmersion
          }"
        >
          <div class="z-1 p-5 flex flex-col justify-end">
            <div class="text-[12px] font-bold text-[var(--ui-fg-muted)]">
              {{ currentData.date }}
            </div>
            <div class="text-[var(--ui-fg)] text-[70px] leading-17.5 font-bold mb-2">
              {{ currentData.time }}
            </div>
            <div class="text-[var(--ui-fg)] text-[24px] font-bold mb-2">
              “{{ currentQuote }}”
            </div>
            <div class="flex items-center text-[12px] text-[var(--ui-fg-muted)] mb-4">
              <Minus color="white" :size="16" />
              {{ t('home.dailyQuote') }}
            </div>
            <div class="flex items-center">
              <div
                class="tag p-[4px_8px] text-[12px] text-[var(--ui-fg-muted)] border border-solid border-[var(--ui-line)] rounded-2xl cursor-pointer mr-2"
                @click="cycleQuote"
              >
                {{ t('home.nextQuote') }}
              </div>
              <div
                class="tag p-[4px_8px] text-[12px] text-[var(--ui-fg-muted)] border border-solid border-[var(--ui-line)] rounded-2xl cursor-pointer mr-2"
              >
                {{ t('home.chooseMp4') }}
              </div>
              <div
                class="tag p-[4px_8px] text-[12px] text-[var(--ui-fg-muted)] border border-solid border-[var(--ui-line)] rounded-2xl cursor-pointer"
              >
                {{ t('home.expandConsole') }}
              </div>
            </div>
          </div>
        </div>
        <div
          class="w-[calc(65%-16px)] h-full ml-4 relative transform transition-all! duration-300 ease-in-out opacity-100% pointer-events-auto"
          :class="{
            'translate-x-full opacity-0': isImmersion
          }"
        >
          <div class="w-full h-60 grid grid-cols-2 gap-4">
            <div
              v-for="(item, index) in commonlyUsedItem"
              :key="index"
              class="rounded-2xl commonly-used flex items-center justify-between p-5 box-border cursor-pointer"
              @click.stop="onClick(item)"
            >
              <div>
                <div class="text-[var(--ui-fg)] text-[12px] font-bold">
                  {{ item.en }}
                </div>
                <div class="text-[var(--ui-fg)] text-[20px] font-bold">
                  {{ t(item.title) }}
                </div>
                <div class="text-[var(--ui-fg-muted)] text-[12px]">
                  {{ t(item.sub) }}
                </div>
              </div>
              <div></div>
            </div>
          </div>
          <ScrollAreaRoot
            class="w-full h-[calc(100%-260px)] mt-5 relative overflow-hidden"
            style="--scrollbar-size: 10px"
          >
            <ScrollAreaViewport class="w-full h-full rounded">
              <div class="w-full flex items-center">
                <div class="w-[55%] commonly-used rounded-2xl p-[12px_20px]">
                  <div class="flex items-center justify-between">
                    <span class="text-[var(--ui-fg-soft)] text-[10px]">
                      {{ t('home.sectionListening') }}
                    </span>
                    <span
                      class="text-[var(--ui-fg-dim)] text-[10px] cursor-pointer hover:text-[var(--ui-fg)]"
                    >
                      {{ t('home.viewTaste') }}
                    </span>
                  </div>
                  <div class="flex items-center justify-between mt-2">
                    <div class="flex-1 flex flex-col">
                      <span class="text-[var(--ui-fg)] text-[20px] font-bold">
                        {{ t('unit.minutes', { value: todayStats.minutes }) }}
                      </span>
                      <span class="text-[var(--ui-fg-dim)] text-[10px]">
                        {{ t('home.listeningMinutes') }}
                      </span>
                    </div>
                    <div class="flex-1 flex flex-col">
                      <span class="text-[var(--ui-fg)] text-[20px] font-bold">
                        {{ t('unit.tracks', { value: todayStats.count }) }}
                      </span>
                      <span class="text-[var(--ui-fg-dim)] text-[10px]">
                        {{ t('home.listeningToday') }}
                      </span>
                    </div>
                    <div class="flex-1 flex flex-col">
                      <span class="text-[var(--ui-fg)] text-[20px] font-bold truncate">
                        {{ todayStats.topArtist }}
                      </span>
                      <span class="text-[var(--ui-fg-dim)] text-[10px]">
                        {{ t('home.recentFavorite') }}
                      </span>
                    </div>
                  </div>
                </div>
                <div
                  class="w-[calc(45%-16px)] ml-4 commonly-used rounded-2xl p-[12px_14px] flex items-center justify-between cursor-pointer"
                  :class="{ 'pointer-events-none opacity-50': !nextSong }"
                  @click="onPlayNext"
                >
                  <div class="flex items-center h-full min-w-0">
                    <img
                      v-if="nextSong?.coverUrl && !nextCoverFailed"
                      :src="nextSong.coverUrl"
                      :alt="nextSong.name"
                      class="w-17 h-17 rounded-xl bg-[#ccc] object-cover shrink-0"
                      @error="nextCoverFailed = true"
                    />
                    <div
                      v-else
                      class="w-17 h-17 rounded-xl bg-white/8 flex items-center justify-center shrink-0"
                    >
                      <Music color="rgba(255,255,255,0.3)" :size="22" />
                    </div>
                    <div
                      class="flex flex-col h-full justify-between ml-2 min-w-0"
                    >
                      <div
                        class="text-[var(--ui-fg-soft)] text-[10px] pb-1.75"
                      >
                        {{ t('home.sectionNextUp') }}
                      </div>
                      <div
                        class="text-[var(--ui-fg-soft)] text-[14px] pb-1.75 truncate"
                      >
                        {{ nextSong?.name || t('player.noNext') }}
                      </div>
                      <div
                        class="text-[var(--ui-fg-dim)] text-[10px] truncate"
                      >
                        {{ nextSong?.artist || '—' }}
                      </div>
                    </div>
                  </div>
                  <div
                    class="p-1 rounded-4xl common-transparent cursor-pointer"
                  >
                    <ChevronRight color="white" :size="18" />
                  </div>
                </div>
              </div>
              <div class="w-full flex items-center mt-4">
                <div
                  class="w-full commonly-used rounded-2xl p-[12px_20px] flex items-center justify-between cursor-pointer"
                  @click.stop="void onClickDaily"
                >
                  <div>
                    <div class="text-[var(--ui-fg-soft)] text-[10px] pb-1">
                      {{ t('home.sectionForYou') }}
                    </div>
                    <div class="text-[var(--ui-fg)] text-[18px] font-bold">
                      {{ t('home.forYouTitle') }}
                    </div>
                    <div class="text-[var(--ui-fg-dim)] text-[10px]">
                      {{ t('home.forYouDesc') }}
                    </div>
                  </div>
                </div>
              </div>
              <div class="w-full flex items-center mt-4">
                <div
                  class="w-[55%] commonly-used rounded-2xl p-[12px_20px] flex items-center justify-between cursor-pointer"
                  @click.stop="onOpenRankings"
                >
                  <div
                    class="w-[calc(100%-84px)] flex flex-col justify-between h-full"
                  >
                    <div class="text-[var(--ui-fg-soft)] text-[10px] pb-1">
                      {{ t('home.sectionRanking') }}
                    </div>
                    <div class="text-[var(--ui-fg)] text-[18px] font-bold">
                      {{ t('home.rankingTitle') }}
                    </div>
                    <div
                      class="text-[var(--ui-fg-dim)] text-[10px] truncate"
                    >
                      {{ t('home.rankingDesc') }}
                    </div>
                  </div>
                  <div class="flex items-center">
                    <div class="transparent-btn">
                      <ChartNoAxesColumn color="white" :size="22" />
                    </div>
                    <div
                      class="ml-1 p-1 rounded-4xl common-transparent cursor-pointer box-border"
                    >
                      <ChevronRight color="white" :size="18" />
                    </div>
                  </div>
                </div>
                <div
                  class="w-[calc(45%-16px)] ml-4 commonly-used rounded-2xl p-[12px_14px] flex items-center justify-between cursor-pointer"
                  @click.stop="onOpenLibrary"
                >
                  <div
                    class="w-[calc(100%-84px)] flex flex-col justify-between h-full"
                  >
                    <div class="text-[var(--ui-fg-soft)] text-[10px] pb-1">
                      {{ t('home.sectionPlatform') }}
                    </div>
                    <div class="text-[var(--ui-fg)] text-[18px] font-bold">
                      {{ t('home.myPlaylist') }}
                    </div>
                    <div
                      class="text-[var(--ui-fg-dim)] text-[10px] truncate"
                    >
                      {{ t('home.myPlaylistDesc') }}
                    </div>
                  </div>
                  <div class="flex items-center">
                    <div class="transparent-btn">
                      <AudioLines color="white" :size="22" />
                    </div>
                    <div
                      class="ml-1 p-1 rounded-4xl common-transparent cursor-pointer box-border"
                    >
                      <ChevronRight color="white" :size="18" />
                    </div>
                  </div>
                </div>
              </div>
            </ScrollAreaViewport>
            <ScrollAreaScrollbar
              class="flex select-none touch-none p-0.5 z-20 transition-colors duration-160 ease-out hover:bg-blackA2 data-[orientation=vertical]:w-2.5 data-[orientation=horizontal]:flex-col data-[orientation=horizontal]:h-2.5"
              orientation="vertical"
            >
              <ScrollAreaThumb
                class="flex-1 rounded-[10px] relative before:content-[''] before:absolute before:top-1/2 before:left-1/2 before:-translate-x-1/2 before:-translate-y-1/2 before:w-full before:h-full before:min-w-11 before:min-h-11"
              />
            </ScrollAreaScrollbar>
          </ScrollAreaRoot>
        </div>
        <NavMusic
          ref="navMusicRef"
          class="absolute -right-78 pointer-events-auto"
          :class="{
            'right-5!': isNavTransition
          }"
        />
      </div>
      <!-- 播放器 -->
      <BottomBar
        class="pointer-events-auto transform transition-all duration-300 ease-in-out"
        :class="{
          'translate-y-full opacity-0': isImmersion
        }"
        :lyrics-active="isLyricsStage"
        @openImmersion="openImmersion"
        @openMusicList="openMusicList"
        @openLyrics="onLyricsToggle"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import NavHeader from './header/index.vue'
import BottomBar from './bottom-bar/index.vue'
import NavMusic from './nav-music/index.vue'
import ThreeBg from './three-bg/index.vue'
import LyricsStage from './three-bg/components/lyrics/index.vue'
import { Minus, ChevronRight, AudioLines, ChartNoAxesColumn, Music } from '@lucide/vue'
import { commonlyUsedItem } from './util'
import dayjs from 'dayjs'
import { useUserStore } from '@src/stores/user'
import { usePlayerStore } from '@src/stores/player'
import {
  getActiveDailySongs,
  getActiveRecentSongs
} from '@src/utils/provider'
import { getTodayListeningStats } from '@src/utils/listening'
import { useI18n } from 'vue-i18n'
// import createWindow from '@src/utils/createWindow'

let timer: any
let statsTimer: any

const { t } = useI18n({ useScope: 'global' })

const navMusicRef = useTemplateRef<InstanceType<typeof NavMusic>>('navMusicRef')



const userStore = useUserStore()
const playerStore = usePlayerStore()

const isNavTransition = ref<boolean>(false)
const isImmersion = ref<boolean>(false)
/** 「词」按钮：临时把背景切到歌词舞台，不改动设置里的主题 */
const isLyricsStage = ref<boolean>(false)

const currentData = ref<Record<string, any>>({
  date: '',
  time: ''
})

// 今日聆听数据：来自本地真实播放计时，而不是最近播放列表的歌曲时长总和
const todayStats = ref<{ minutes: number; count: number; topArtist: string }>(
  getTodayListeningStats()
)

// 每日热评文案池，点「换一条」循环切换
const dailyQuotes = [
  'home.quote1',
  'home.quote2',
  'home.quote3',
  'home.quote4',
  'home.quote5',
  'home.quote6',
  'home.quote7',
  'home.quote8'
]
const quoteIndex = ref(Math.floor(Math.random() * dailyQuotes.length))
const currentQuote = computed(() => t(dailyQuotes[quoteIndex.value]))
const cycleQuote = (): void => {
  quoteIndex.value = (quoteIndex.value + 1) % dailyQuotes.length
}

// 下一首：取播放队列 queueIndex+1，循环回 0
const nextSong = computed(() => {
  const q = playerStore.queue
  const i = playerStore.queueIndex
  if (!q.length || i < 0) return null
  return q[(i + 1) % q.length]
})

// 下一首变化时重置封面错误状态，避免上一首的 404 把新封面也永久隐藏
const nextCoverFailed = ref<boolean>(false)
watch(
  () => {
    const song = nextSong.value
    return song ? `${song.provider}:${song.mid || song.id}:${song.coverUrl}` : ''
  },
  () => {
    nextCoverFailed.value = false
  }
)

/** 与 dayjs 的 day() 一一对应（0 = 周日） */
const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

const updateCurrentTime = (): void => {
  // 只创建一次 dayjs 实例，避免重复构造
  const now = dayjs()
  currentData.value.date = t('date.format', {
    year: now.year(),
    month: now.month() + 1,
    day: now.date(),
    weekday: t(`date.weekday.${WEEKDAY_KEYS[now.day()]}`)
  })
  currentData.value.time = now.format('HH:mm')
}

const openImmersion = (): void => {
  isImmersion.value = !isImmersion.value
  // 退出沉浸时一并收起歌词舞台，避免歌词盖在普通界面的卡片后面
  if (!isImmersion.value) isLyricsStage.value = false
}

/** 「词」按钮：进入沉浸式 3D 歌词舞台（叠在当前背景场景上） */
const onLyricsToggle = (active: boolean): void => {
  isLyricsStage.value = active
  isImmersion.value = active
}

/** 刷新今日聆听数据（本地真实播放计时） */
const loadTodayStats = (): void => {
  todayStats.value = getTodayListeningStats()
}

/** 点击每日推荐：拉取每日推荐歌曲、播放、并把音乐列表换成每日推荐 */
const onClickDaily = async (): Promise<void> => {
  if (!userStore.isLoggedIn) return
  try {
    const songs = await getActiveDailySongs()
    if (!songs.length) {
      playerStore.error = t('home.dailyEmpty')
      return
    }
    await playerStore.playPlaylist(songs, 0)
    isNavTransition.value = true
    navMusicRef.value?.openSongsView(songs)
  } catch (error) {
    playerStore.error =
      error instanceof Error ? error.message : t('home.dailyFailed')
  }
}

/** 点击最近播放：拉取最近播放歌曲、播放、并把音乐列表换成最近播放 */
const onClickRecent = async (): Promise<void> => {
  const profile = userStore.profile
  if (!profile) return
  try {
    const songs = await getActiveRecentSongs()
    if (!songs.length) {
      playerStore.error = t('home.recentEmpty')
      return
    }
    await playerStore.playPlaylist(songs, 0)
    isNavTransition.value = true
    navMusicRef.value?.openSongsView(songs)
  } catch (error) {
    playerStore.error =
      error instanceof Error ? error.message : t('home.recentFailed')
  }
}

const onClick = (item: Record<string, any>): void => {
  if (item.type === 'library') {
    onOpenLibrary()
  } else if (item.type === 'daily') {
    void onClickDaily()
  } else if (item.type === 'recent') {
    void onClickRecent()
  } else if (item.type === 'play') {
    onOpenCurrentQueue()
  }
}

/** 打开「我的歌单」侧栏 */
const onOpenLibrary = (): void => {
  isNavTransition.value = true
  navMusicRef.value!.currentActive = 2
}

/** 打开「当前队列」侧栏 */
const onOpenCurrentQueue = (): void => {
  isNavTransition.value = true
  navMusicRef.value!.currentActive = 1
}

/** 打开「排行榜」侧栏并直接选中排行榜 tab */
const onOpenRankings = (): void => {
  isNavTransition.value = true
  navMusicRef.value!.currentActive = 4
}

/** 点击 NEXT UP 卡片：播放下一首 */
const onPlayNext = (): void => {
  if (!playerStore.queue.length) return
  void playerStore.playNext()
}

const openMusicList = (): void => {
  isNavTransition.value = true
  navMusicRef.value!.currentActive = 1
}

/** ESC 退出沉浸模式；非沉浸态下不响应 */
const onKeydown = (e: KeyboardEvent): void => {
  if (e.key !== 'Escape' || !isImmersion.value) return
  isImmersion.value = false
  isLyricsStage.value = false
}

onMounted(() => {
  updateCurrentTime()
  timer = setInterval(updateCurrentTime)
  loadTodayStats()
  statsTimer = setInterval(loadTodayStats, 10000)
  if (userStore.isLoggedIn) {
    // 启动时若没有正在播放的歌曲，同步账号最近播放到 bottom-bar，
    // 让用户点击 ▶ 按钮即可直接播放，无需先去侧栏点歌单
    if (!playerStore.current) void playerStore.loadAccountPlaying()
  }
  window.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  if (timer) {
    clearInterval(timer)
  }
  if (statsTimer) {
    clearInterval(statsTimer)
  }
  window.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped lang="scss" src="./style.scss"></style>
