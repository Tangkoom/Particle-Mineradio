<template>
  <AutocompleteRoot
    v-model="keyword"
    :ignore-filter="true"
    :open-on-focus="true"
    class="relative w-[calc(100%-600px)]"
  >
    <AutocompleteAnchor
      id="common-transparent"
      class="window-controls relative rounded-4xl min-w-85 w-full inline-flex items-center justify-between px-3.75 text-xs h-8.75 gap-1.25 border border-white/10"
      :class="{
        'z-999': isFocus
      }"
    >
      <AutocompleteTrigger>
        <Search color="white" :size="16" />
      </AutocompleteTrigger>
      <AutocompleteInput
        ref="inputRef"
        class="w-full outline-none h-full placeholder-[rgba(255,255,255,0.22)] text-white"
        :placeholder="t('请输入要搜索的歌词、歌手、专辑')"
        @focus="onFocus"
        @blur="onBlur"
        @keydown.esc="onEscape"
      />
    </AutocompleteAnchor>
    <AutocompleteContent
      class="absolute left-0 right-0 top-full z-999 mt-2 overflow-hidden rounded-2xl border border-white/10 bg-[#141519]/95 shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur-2xl"
    >
      <AutocompleteViewport class="search-viewport max-h-80 overflow-y-auto overscroll-contain p-1.5">
        <div v-if="showRecent" class="px-2 pb-1 pt-1.5">
          <div class="flex items-center justify-between px-1.5 pb-2">
            <span class="text-[11px] font-medium tracking-wide text-white/40">最近搜索</span>
            <button
              v-if="canExpand"
              type="button"
              class="rounded-md px-1.5 py-0.5 text-[11px] text-white/45 transition-colors hover:bg-white/10 hover:text-white/80"
              @mousedown.prevent
              @click="recentExpanded = !recentExpanded"
            >
              {{ recentExpanded ? '收起' : '查看更多' }}
            </button>
          </div>

          <div
            v-if="!recent.length"
            class="px-1.5 py-2 text-xs font-medium text-white/35"
          >
            暂无最近搜索
          </div>

          <div
            v-else
            ref="recentWrapRef"
            class="flex flex-wrap gap-2 pt-1 transition-[max-height] duration-300 ease-out"
            :class="recentExpanded ? 'max-h-56 overflow-y-auto' : 'max-h-9 overflow-hidden'"
          >
            <button
              v-for="item in visibleRecent"
              :key="item.key"
              type="button"
              class="group relative inline-flex max-w-[150px] shrink-0 items-center rounded-lg border border-white/10 bg-white/[0.06] py-1 pl-2.5 pr-6 text-[11px] leading-4 text-white/75 transition-colors hover:bg-white/12 hover:text-white"
              :title="item.label"
              @mousedown.prevent
              @click="applyRecent(item)"
            >
              <span class="truncate">{{ item.label }}</span>
              <span
                role="button"
                tabindex="0"
                class="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full border border-white/15 bg-[#2a2b30] text-white/55 opacity-70 transition hover:bg-[#3a3b42] hover:text-white group-hover:opacity-100"
                title="删除"
                @mousedown.prevent
                @click.stop="removeRecent(item.key)"
                @keydown.enter.stop="removeRecent(item.key)"
              >
                <X :size="10" />
              </span>
            </button>
          </div>
        </div>

        <template v-else>
        <div
          v-if="loading"
          class="px-3 py-3 text-center text-xs font-medium text-white/45"
        >
          搜索中…
        </div>

        <div
          v-else-if="error"
          class="px-3 py-3 text-center text-xs font-medium text-red-400"
        >
          {{ error }}
        </div>

        <AutocompleteEmpty
          v-else-if="!options.length"
          class="px-3 py-3 text-center text-xs font-medium text-white/45"
        >
          没有找到相关歌曲
        </AutocompleteEmpty>

        <template v-for="group in options" :key="group.name">
          <AutocompleteGroup>
            <AutocompleteLabel
              class="px-10 pb-1 pt-2 text-[11px] font-medium tracking-wide text-white/40"
            >
              {{ group.name }}
            </AutocompleteLabel>

            <AutocompleteItem
              v-for="option in group.children"
              :key="option.song.id"
              :value="option.name"
              class="flex cursor-pointer select-none items-center gap-3 rounded-xl py-2.5 pl-10 pr-3 text-[13px] leading-none text-white/85 outline-none transition-colors data-disabled:pointer-events-none data-disabled:text-white/25 data-highlighted:bg-white/10 data-highlighted:text-white"
              @select="onSelectSong(option)"
            >
              <span class="min-w-0 flex-1 truncate">
                {{ option.name }}
              </span>
              <span class="max-w-[45%] shrink-0 truncate text-[11px] text-white/40">
                {{ option.song.artist }}
              </span>
            </AutocompleteItem>
          </AutocompleteGroup>
        </template>
        </template>
      </AutocompleteViewport>
    </AutocompleteContent>
  </AutocompleteRoot>
</template>

<script setup lang="ts">
import { Search, X } from '@lucide/vue'
import { searchActiveSongs } from '@src/utils/provider'
import type { NeteaseSong } from '@src/utils/netease'
import { usePlayerStore } from '@src/stores/player'
import { useI18n } from 'vue-i18n'

const { t } = useI18n({ useScope: 'global' })

/** 搜索结果选项 */
interface SongOption {
  name: string
  song: NeteaseSong
}

const playerStore = usePlayerStore()

const inputRef = ref<any>(null)
const keyword = ref<string>('')
const isFocus = ref<boolean>(false)
const loading = ref<boolean>(false)
const error = ref<string>('')

const options = ref<{ name: string; children: SongOption[] }[]>([])

type RecentType = 'song' | 'artist'

interface RecentItem {
  key: string
  label: string
  type: RecentType
  query: string
}

const RECENT_KEY = 'particle.recent-searches'
const RECENT_LIMIT = 10
const RECENT_MAX = 30

const loadRecent = (): RecentItem[] => {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    if (!raw) return []
    const list = JSON.parse(raw) as RecentItem[]
    if (!Array.isArray(list)) return []
    return list
      .filter((item) => item && typeof item.key === 'string' && typeof item.label === 'string' && typeof item.query === 'string')
      .slice(0, RECENT_MAX)
  } catch {
    return []
  }
}

const recent = ref<RecentItem[]>(loadRecent())
const recentExpanded = ref<boolean>(false)
const recentWrapRef = ref<HTMLElement | null>(null)
const recentOverflowing = ref<boolean>(false)

const showRecent = computed(() => isFocus.value && !keyword.value.trim())
const visibleRecent = computed(() => (recentExpanded.value ? recent.value : recent.value.slice(0, RECENT_LIMIT)))
const canExpand = computed(() => recentExpanded.value || recent.value.length > RECENT_LIMIT || recentOverflowing.value)

const persistRecent = (): void => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.value))
  } catch {
    // 本地存储不可用时忽略
  }
}

const addRecent = (item: RecentItem): void => {
  recent.value = [item, ...recent.value.filter((entry) => entry.key !== item.key)].slice(0, RECENT_MAX)
  persistRecent()
}

const removeRecent = (key: string): void => {
  recent.value = recent.value.filter((item) => item.key !== key)
  persistRecent()
}

const applyRecent = (item: RecentItem): void => {
  keyword.value = item.query
  isFocus.value = true
  void nextTick(() => inputRef.value?.$el?.focus?.())
}

const measureRecentOverflow = (): void => {
  if (recentExpanded.value) return
  const el = recentWrapRef.value
  recentOverflowing.value = !!el && el.scrollHeight > el.clientHeight + 2
}

watch([showRecent, recent, recentExpanded], () => {
  void nextTick(measureRecentOverflow)
})

let debounceTimer: ReturnType<typeof setTimeout> | undefined
let requestId = 0

const onFocus = (): void => {
  isFocus.value = true
  void nextTick(measureRecentOverflow)
}

const onBlur = (): void => {
  // 延迟收起，避免点击选项前被遮挡
  setTimeout(() => {
    isFocus.value = false
  }, 160)
}

const onEscape = (): void => {
  isFocus.value = false
  inputRef.value?.$el?.blur?.()
}

/** 清空结果并取消正在等待的防抖请求 */
const resetResults = (): void => {
  options.value = []
  error.value = ''
  loading.value = false
}

const runSearch = async (value: string): Promise<void> => {
  const current = ++requestId
  loading.value = true
  error.value = ''
  try {
    const songs = await searchActiveSongs(value)
    if (current !== requestId) return
    options.value = songs.length
      ? [
          {
            name: '歌曲',
            children: songs.map((song) => ({ name: song.name, song }))
          }
        ]
      : []
  } catch (err) {
    if (current !== requestId) return
    options.value = []
    error.value = err instanceof Error ? err.message : '搜索失败，请稍后重试'
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch(keyword, (value) => {
  if (debounceTimer) clearTimeout(debounceTimer)

  const query = value.trim()
  if (!query) {
    requestId++
    resetResults()
    return
  }

  loading.value = true
  error.value = ''
  debounceTimer = setTimeout(() => {
    void runSearch(query)
  }, 300)
})

/** 选中搜索结果 => 播放并记录最近搜索 */
const onSelectSong = (option: SongOption): void => {
  const provider = option.song.provider
  if (option.song.artist) {
    addRecent({
      key: `artist:${provider}:${option.song.artist}`,
      label: option.song.artist,
      type: 'artist',
      query: option.song.artist
    })
  }
  addRecent({
    key: `song:${provider}:${option.song.id}`,
    label: option.song.name,
    type: 'song',
    query: option.song.name
  })
  void playerStore.playSong(option.song)
  isFocus.value = false
  inputRef.value?.$el?.blur?.()
}

const onViewportResize = (): void => {
  void nextTick(measureRecentOverflow)
}

onMounted(() => {
  window.addEventListener('resize', onViewportResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onViewportResize)
})
</script>

<style lang="scss">
.search-viewport[data-reka-combobox-viewport] {
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
}

.search-viewport[data-reka-combobox-viewport]::-webkit-scrollbar {
  display: block;
  width: 6px;
}

.search-viewport[data-reka-combobox-viewport]::-webkit-scrollbar-thumb {
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.18);
}

.search-viewport[data-reka-combobox-viewport]::-webkit-scrollbar-track {
  background: transparent;
}
</style>
