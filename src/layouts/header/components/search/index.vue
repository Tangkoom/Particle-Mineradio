<template>
  <div ref="rootRef" class="relative w-[calc(100%-600px)]" @wheel="onSearchWheel">
    <div
      id="common-transparent"
      class="window-controls relative rounded-4xl min-w-85 w-full inline-flex items-center justify-between px-3.75 text-xs h-8.75 gap-1.25 border border-white/10"
      :class="{ 'z-999': isFocus }"
    >
      <Search color="white" :size="16" />
      <input
        ref="inputRef"
        v-model="keyword"
        class="w-full outline-none h-full bg-transparent placeholder-[var(--ui-fg-dim)] text-[var(--ui-fg)]"
        :placeholder="t('请输入要搜索的歌词、歌手、专辑')"
        @focus="onFocus"
        @blur="onBlur"
        @input="onInput"
        @keydown.down.prevent="moveActive(1)"
        @keydown.up.prevent="moveActive(-1)"
        @keydown.enter.prevent="onEnter"
        @keydown.esc="onEscape"
      />
    </div>

    <div
      v-if="isFocus"
      class="search-panel absolute left-0 right-0 top-full z-999 mt-2 overflow-hidden rounded-2xl border border-[var(--ui-line)] bg-[var(--ui-panel)] shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur-2xl"
      @wheel="onPanelWheel"
    >
      <div
        ref="listRef"
        class="search-list max-h-80 overflow-y-auto overscroll-contain p-1.5"
      >
        <div v-if="showRecent" class="px-2 pb-1 pt-1.5">
          <div class="flex items-center justify-between px-1.5 pb-2">
            <span class="text-[11px] font-medium tracking-wide text-[var(--ui-fg-dim)]">最近搜索</span>
            <button
              v-if="canExpand"
              type="button"
              class="rounded-md px-1.5 py-0.5 text-[11px] text-[var(--ui-fg-muted)] transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-fg)]"
              @mousedown.prevent
              @click="recentExpanded = !recentExpanded"
            >
              {{ recentExpanded ? '收起' : '查看更多' }}
            </button>
          </div>

          <div v-if="!recent.length" class="px-1.5 py-2 text-xs font-medium text-[var(--ui-fg-dim)]">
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
              class="group relative inline-flex max-w-[150px] shrink-0 items-center rounded-lg border border-white/10 bg-[var(--ui-chip)] py-1 pl-2.5 pr-6 text-[11px] leading-4 text-[var(--ui-fg-soft)] transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-fg)]"
              :title="item.label"
              @mousedown.prevent
              @click="applyRecent(item)"
            >
              <span class="truncate">{{ item.label }}</span>
              <span
                role="button"
                tabindex="0"
                class="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full border border-[var(--ui-line)] bg-[var(--ui-chip-active)] text-[var(--ui-fg-muted)] opacity-70 transition hover:bg-[var(--ui-chip-active)] hover:text-[var(--ui-fg)] group-hover:opacity-100"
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
          <div v-if="loading" class="px-3 py-3 text-center text-xs font-medium text-[var(--ui-fg-muted)]">
            搜索中…
          </div>

          <div v-else-if="error" class="px-3 py-3 text-center text-xs font-medium text-red-400">
            {{ error }}
          </div>

          <div
            v-else-if="!flatOptions.length"
            class="px-3 py-3 text-center text-xs font-medium text-[var(--ui-fg-muted)]"
          >
            没有找到相关歌曲
          </div>

          <div v-for="group in options" :key="group.name">
            <div class="px-10 pb-1 pt-2 text-[11px] font-medium tracking-wide text-[var(--ui-fg-dim)]">
              {{ group.name }}
            </div>

            <button
              v-for="(option, index) in group.children"
              :key="option.song.id"
              type="button"
              data-result
              class="flex w-full cursor-pointer select-none items-center gap-3 rounded-xl py-2.5 pl-10 pr-3 text-left text-[13px] leading-none text-[var(--ui-fg-soft)] outline-none transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-fg)]"
              :class="{ 'bg-[var(--ui-chip-active)] text-[var(--ui-fg)]': activeIndex === groupStart(group) + index }"
              @mouseenter="activeIndex = groupStart(group) + index"
              @mousedown.prevent
              @click="onSelectSong(option)"
            >
              <span class="min-w-0 flex-1 truncate">
                {{ option.name }}
              </span>
              <span class="max-w-[45%] shrink-0 truncate text-[11px] text-[var(--ui-fg-dim)]">
                {{ option.song.artist }}
              </span>
            </button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Search, X } from '@lucide/vue'
import { searchActiveSongs } from '@src/utils/provider'
import type { NeteaseSong } from '@src/utils/netease'
import { usePlayerStore } from '@src/stores/player'
import { useI18n } from 'vue-i18n'

const { t } = useI18n({ useScope: 'global' })

interface SongOption {
  name: string
  song: NeteaseSong
}

const playerStore = usePlayerStore()

const inputRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const keyword = ref('')
const isFocus = ref(false)
const loading = ref(false)
const error = ref('')
const activeIndex = ref(-1)

const options = ref<{ name: string; children: SongOption[] }[]>([])
const flatOptions = computed(() => options.value.flatMap((group) => group.children))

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
      .filter(
        (item) =>
          item &&
          typeof item.key === 'string' &&
          typeof item.label === 'string' &&
          typeof item.query === 'string'
      )
      .slice(0, RECENT_MAX)
  } catch {
    return []
  }
}

const recent = ref<RecentItem[]>(loadRecent())
const recentExpanded = ref(false)
const recentWrapRef = ref<HTMLElement | null>(null)
const recentOverflowing = ref(false)

const showRecent = computed(() => isFocus.value && !keyword.value.trim())
const visibleRecent = computed(() =>
  recentExpanded.value ? recent.value : recent.value.slice(0, RECENT_LIMIT)
)
const canExpand = computed(
  () => recentExpanded.value || recent.value.length > RECENT_LIMIT || recentOverflowing.value
)

const persistRecent = (): void => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.value))
  } catch {
    // ignore storage errors
  }
}

const measureRecent = (): void => {
  const el = recentWrapRef.value
  if (!el) {
    recentOverflowing.value = false
    return
  }
  recentOverflowing.value = el.scrollHeight > el.clientHeight + 2
}

const addRecent = (song: NeteaseSong): void => {
  const entries: RecentItem[] = [
    {
      key: `song:${song.provider}:${song.mid || song.id}`,
      label: song.name,
      type: 'song',
      query: song.name
    }
  ]
  if (song.artist.trim()) {
    entries.push({
      key: `artist:${song.artist.trim()}`,
      label: song.artist,
      type: 'artist',
      query: song.artist
    })
  }
  const keys = new Set(entries.map((item) => item.key))
  recent.value = [...entries, ...recent.value.filter((item) => !keys.has(item.key))].slice(
    0,
    RECENT_MAX
  )
  persistRecent()
  recentExpanded.value = false
  void nextTick(measureRecent)
}

const removeRecent = (key: string): void => {
  recent.value = recent.value.filter((item) => item.key !== key)
  persistRecent()
  void nextTick(measureRecent)
}

const applyRecent = (item: RecentItem): void => {
  if (keyword.value === item.query) {
    void runSearch(item.query)
  } else {
    keyword.value = item.query
  }
  isFocus.value = true
  void nextTick(() => inputRef.value?.focus())
}

/** 最近搜索展开后，容器高度变化需要重新判断是否还有更多 */
watch([recentExpanded, showRecent], () => {
  void nextTick(measureRecent)
})

let debounceTimer: ReturnType<typeof setTimeout> | null = null
let requestId = 0

const resetResults = (): void => {
  options.value = []
  error.value = ''
  loading.value = false
  activeIndex.value = -1
}

const runSearch = async (value: string): Promise<void> => {
  const current = ++requestId
  loading.value = true
  error.value = ''
  activeIndex.value = -1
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
  } catch (e) {
    if (current !== requestId) return
    options.value = []
    error.value = e instanceof Error ? e.message : '搜索失败'
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch(keyword, (value) => {
  if (debounceTimer) clearTimeout(debounceTimer)
  const trimmed = value.trim()
  if (!trimmed) {
    resetResults()
    return
  }
  debounceTimer = setTimeout(() => void runSearch(trimmed), 300)
})

const rootRef = ref<HTMLElement | null>(null)

let blurTimer: ReturnType<typeof setTimeout> | null = null
/** 最近一次发生在搜索框之外的鼠标操作时间戳，0 表示用户刚主动点过搜索框 */
let outsideGestureAt = 0
/** 右键菜单收起、系统回填焦点时会把焦点"还"给输入框，这段时间内不自动展开面板 */
const FOCUS_SUPPRESS_MS = 1200

const isInsideSearch = (target: EventTarget | null): boolean =>
  target instanceof Node && !!rootRef.value?.contains(target)

const closePanel = (): void => {
  if (blurTimer) {
    clearTimeout(blurTimer)
    blurTimer = null
  }
  isFocus.value = false
}

const openPanel = (): void => {
  isFocus.value = true
  if (!keyword.value.trim()) void nextTick(measureRecent)
}

/**
 * 右键菜单、点击其它区域都会先把焦点移走，菜单收起后 WebView2 又会自动把焦点
 * 还给刚才聚焦的输入框并再触发一次 focus。若只凭 focus 展开面板，就会出现
 * "右键菜单一关、搜索下拉自己弹出来"的情况，因此记录最近一次搜索框之外的交互，
 * 在短时间内忽略这类被动 focus。
 */
const onWindowPointerDown = (event: PointerEvent): void => {
  if (isInsideSearch(event.target)) {
    outsideGestureAt = 0
    // 面板被点关之后输入框可能还留着焦点，不会再触发 focus，这里直接补开
    if (!isFocus.value) openPanel()
    return
  }
  outsideGestureAt = Date.now()
  closePanel()
}

const onWindowContextMenu = (event: MouseEvent): void => {
  if (isInsideSearch(event.target)) {
    outsideGestureAt = 0
    return
  }
  outsideGestureAt = Date.now()
  closePanel()
}

onMounted(() => {
  window.addEventListener('pointerdown', onWindowPointerDown, true)
  window.addEventListener('contextmenu', onWindowContextMenu, true)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onWindowPointerDown, true)
  window.removeEventListener('contextmenu', onWindowContextMenu, true)
  if (blurTimer) clearTimeout(blurTimer)
})

const onFocus = (): void => {
  // 焦点可能在上一次 blur 的延迟关闭之前就回来了，先取消那次关闭
  if (blurTimer) {
    clearTimeout(blurTimer)
    blurTimer = null
  }
  // 被动回填的焦点（右键菜单收起等）不展开
  if (Date.now() - outsideGestureAt < FOCUS_SUPPRESS_MS) return
  openPanel()
}

/** 用户在输入框里打字一定是有意的，此时把面板补开 */
const onInput = (): void => {
  if (isFocus.value) return
  outsideGestureAt = 0
  openPanel()
}

const onBlur = (): void => {
  if (blurTimer) clearTimeout(blurTimer)
  blurTimer = setTimeout(() => {
    blurTimer = null
    // 若期间焦点又回到输入框（或已在面板内），不要关闭面板
    if (document.activeElement === inputRef.value) return
    isFocus.value = false
  }, 160)
}

const onEscape = (): void => {
  closePanel()
  inputRef.value?.blur()
}

const moveActive = (delta: number): void => {
  const total = flatOptions.value.length
  if (!total) return
  activeIndex.value =
    activeIndex.value < 0
      ? delta > 0
        ? 0
        : total - 1
      : (activeIndex.value + delta + total) % total
  scrollActiveIntoView()
}

/** 键盘切换选中项时只滚动结果列表，避免 scrollIntoView 连带滚动整个窗口 */
const scrollActiveIntoView = (): void => {
  const el = listRef.value
  const item = el?.querySelectorAll<HTMLElement>('[data-result]')[activeIndex.value]
  if (!el || !item) return
  const listRect = el.getBoundingClientRect()
  const itemRect = item.getBoundingClientRect()
  const margin = 8
  if (itemRect.top < listRect.top + margin) {
    el.scrollTop -= listRect.top + margin - itemRect.top
  } else if (itemRect.bottom > listRect.bottom - margin) {
    el.scrollTop += itemRect.bottom - (listRect.bottom - margin)
  }
}

const onEnter = (): void => {
  const option = flatOptions.value[activeIndex.value] ?? flatOptions.value[0]
  if (option) onSelectSong(option)
}

const onSelectSong = (option: SongOption): void => {
  addRecent(option.song)
  void playerStore.playSong(option.song)
  isFocus.value = false
  inputRef.value?.blur()
}

const groupStart = (group: { children: SongOption[] }): number => {
  let start = 0
  for (const item of options.value) {
    if (item === group) return start
    start += item.children.length
  }
  return start
}

/** 把滚轮 deltaY 统一换算成像素（部分鼠标驱动/触控板会按行或按页上报） */
const wheelPixels = (event: WheelEvent, el: HTMLElement): number => {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return event.deltaY * 36
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) return event.deltaY * el.clientHeight
  return event.deltaY
}

/** 用滚轮位移滚动指定容器，返回是否真的发生了滚动（已到边界时返回 false） */
const scrollByWheel = (el: HTMLElement, event: WheelEvent): boolean => {
  const max = el.scrollHeight - el.clientHeight
  if (max <= 0) return false
  const delta = wheelPixels(event, el)
  if (!delta) return false
  const before = el.scrollTop
  el.scrollTop = Math.min(max, Math.max(0, before + delta))
  return el.scrollTop !== before
}

/** 从事件目标向上找到边界内最近的纵向滚动容器（例如展开后的最近搜索区） */
const findScrollParent = (
  target: EventTarget | null,
  boundary: HTMLElement
): HTMLElement | null => {
  let node = target instanceof HTMLElement ? target : null
  while (node && node !== boundary) {
    const { overflowY } = getComputedStyle(node)
    if (overflowY === 'auto' || overflowY === 'scroll') return node
    node = node.parentElement
  }
  return null
}

/**
 * 面板内滚轮只滚动面板内容：
 * 嵌套滚动区（展开后的最近搜索）优先，滚到边界后继续滚结果列表。
 * 只有在真正消费了滚轮时才 preventDefault —— 既不会双重滚动，
 * 也不会在边界处把滚动穿透给背后的页面（列表自带 overscroll-contain）。
 */
const onPanelWheel = (event: WheelEvent): void => {
  if (event.defaultPrevented) return
  const list = listRef.value
  if (!list) return
  const nested = findScrollParent(event.target, list)
  if (nested && scrollByWheel(nested, event)) {
    event.preventDefault()
    return
  }
  if (scrollByWheel(list, event)) event.preventDefault()
}

/** 输入框区域的滚轮也驱动结果列表滚动（此时指针不在面板内） */
const onSearchWheel = (event: WheelEvent): void => {
  if (event.defaultPrevented || !isFocus.value) return
  const list = listRef.value
  if (!list) return
  if (event.target instanceof Node && list.contains(event.target)) return
  if (scrollByWheel(list, event)) event.preventDefault()
}

/** 结果刷新或面板重新打开时回到顶部，避免沿用上一次搜索的滚动位置 */
watch([isFocus, flatOptions], () => {
  const el = listRef.value
  if (el) el.scrollTop = 0
})

</script>

<style lang="scss">
/* 下拉面板位于 .titlebar（-webkit-app-region: drag）内部，
   若不声明 no-drag，WebView2 会把整块面板当作窗口拖拽区，
   滚轮/点击会被标题栏命中测试吞掉，列表就滚不动了 */
.search-panel {
  -webkit-app-region: no-drag;
}

/* 白色主题：下拉面板同样走 Mac 毛玻璃，和设置弹窗 / 队列面板保持一致 */
html[data-ui-tone='light'] .search-panel {
  border-color: rgba(255, 255, 255, 0.7) !important;
  box-shadow:
    0 24px 60px rgba(15, 17, 21, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.92) !important;
  backdrop-filter: blur(44px) saturate(1.8);
  -webkit-backdrop-filter: blur(44px) saturate(1.8);
}

.search-list {
  scrollbar-width: thin;
  scrollbar-color: var(--ui-fg-dim) transparent;

  &::-webkit-scrollbar {
    display: block;
    width: 6px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--ui-fg-dim);
    border-radius: 999px;
  }

  &::-webkit-scrollbar-thumb:hover {
    background: var(--ui-fg-muted);
  }
}
</style>
