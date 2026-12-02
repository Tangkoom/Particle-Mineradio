<template>
  <div class="settings-scroll w-full h-full overflow-y-auto">
    <div class="pb-4 px-5">
      <div class="pb-3.75">
        <div class="text-[var(--ui-fg)] text-[14px] text-start py-2">
          {{ t('主题') }}
        </div>
        <div
          ref="themeScrollRef"
          :class="{ dragging: isDragging }"
          class="theme-scroll flex items-center w-full overflow-x-auto"
          @wheel="onThemeWheel"
          @pointerdown="onThemePointerDown"
          @pointermove="onThemePointerMove"
          @pointerup="onThemePointerUp"
          @pointercancel="onThemePointerUp"
          @click.capture="onThemeClickCapture"
        >
          <div
            v-for="theme in themes"
            :key="theme.value"
            @click.stop="updateTheme(theme.value)"
            :class="{
              active: useStore.settings.theme === theme.value
            }"
            class="w-25 h-25 shrink-0 rounded-lg overflow-hidden cursor-pointer mr-2 border border-solid border-[var(--ui-line)] hover:border-[var(--ui-fg-dim)]"
          >
            <component :is="theme.component" />
          </div>
        </div>
      </div>

      <!-- 整体界面配色：纯黑（默认）/ 纯白 / 跟随背景亮度 -->
      <div class="pb-3.75">
        <div class="text-[var(--ui-fg)] text-[14px] text-start py-2">
          {{ t('界面配色') }}
        </div>
        <div class="flex items-center">
          <div
            v-for="option in appearanceOptions"
            :key="option.value"
            class="setting-chip mr-2"
            :class="{ active: useStore.settings.appearance === option.value }"
            @click="updateAppearance(option.value)"
          >
            {{ t(option.label) }}
          </div>
        </div>
      </div>
      <!-- 自定义背景：只记录用户给出的本地文件路径，不复制、不转码 -->
      <div
        v-if="useStore.settings.theme === 5"
        class="mt-3 rounded-xl border border-solid border-[var(--ui-line)] bg-[var(--ui-chip)] p-3"
      >
        <div class="flex items-center justify-between">
          <div class="text-[var(--ui-fg)] text-[13px]">{{ t('背景文件') }}</div>
          <div class="flex items-center">
            <button
              class="setting-chip"
              :disabled="busy"
              @click="onPickFile"
            >
              <FolderOpen :size="13" class="mr-1" />
              {{ t('选择文件') }}
            </button>
            <button class="setting-chip ml-2" @click="onClear">
              {{ t('清除') }}
            </button>
          </div>
        </div>

        <input
          v-model="pathDraft"
          :placeholder="t('粘贴文件路径，或点击「选择文件」')"
          spellcheck="false"
          class="mt-2 w-full h-8 box-border rounded-lg bg-[var(--ui-field)] px-2 text-[12px] text-[var(--ui-fg-soft)] outline-none placeholder:text-[var(--ui-fg-dim)]"
          @keydown.enter="void applyPath(pathDraft)"
          @blur="void applyPath(pathDraft)"
        />

        <div class="mt-2 flex items-center">
          <span class="text-[12px] text-[var(--ui-fg-muted)] mr-2">
            {{ t('类型') }}
          </span>
          <div
            v-for="option in kindOptions"
            :key="option.value"
            class="setting-chip mr-2"
            :class="{
              active: useStore.settings.customBgKind === option.value
            }"
            @click="onKindChange(option.value)"
          >
            {{ t(option.label) }}
          </div>
        </div>

        <div class="mt-2 flex items-center">
          <span class="text-[12px] text-[var(--ui-fg-muted)] mr-2">
            {{ t('字体对比') }}
          </span>
          <div
            v-for="option in toneOptions"
            :key="option.value"
            class="setting-chip mr-2"
            :class="{
              active: useStore.settings.customBgTone === option.value
            }"
            @click="onToneChange(option.value)"
          >
            {{ t(option.label) }}
          </div>
        </div>

        <div class="mt-2 text-[11px] leading-4 text-[var(--ui-fg-dim)]">
          {{ limitHint }}
        </div>
        <div v-if="error" class="setting-error mt-1 text-[11px] leading-4 text-[#ff7a7a]">
          {{ error }}
        </div>
        <div
          v-else-if="!useStore.settings.customBgPath"
          class="mt-1 text-[11px] leading-4 text-[#f5c77e]"
        >
          {{ t('尚未选择背景文件，当前使用默认背景') }}
        </div>
      </div>

      <div class="flex items-center justify-between">
        <div class="text-[var(--ui-fg)] text-[14px] text-start py-2">
          {{ t('选择语言') }}
        </div>
        <SelectRoot
          :model-value="useStore.settings.lang"
          @update:model-value="onLangChange"
        >
          <SelectTrigger
            class="inline-flex min-w-[160px] items-center justify-between rounded-lg px-[15px] text-xs leading-none h-[35px] gap-[5px] bg-[var(--ui-field)] text-[var(--ui-fg)] text-grass11 hover:bg-[var(--ui-hover)]"
            aria-label="Select language"
          >
            <SelectValue :placeholder="t('选择语言')" class="text-[var(--ui-fg)]" />
            <ChevronDown :size="16" />
          </SelectTrigger>

          <SelectPortal>
            <SelectContent
              class="min-w-[160px] bg-[#222] rounded-lg shadow-[0_0_0_.5px_#ffffff29,_0_3px_8px_0_#0000000a,_0_0_20px_0_#0000000d] z-[100] hover:border-none"
              :side-offset="5"
            >
              <SelectViewport class="p-[5px]">
                <SelectGroup>
                  <SelectItem
                    v-for="option in languageOptions"
                    :key="option.value"
                    class="text-xs leading-none rounded-[3px] flex items-center p-[10px_8px] hover:bg-[#545557] rounded-[10px]"
                    :value="option.value"
                  >
                    <SelectItemText class="text-[var(--ui-fg)]">
                      {{ option.name }}
                    </SelectItemText>
                  </SelectItem>
                </SelectGroup>
              </SelectViewport>
            </SelectContent>
          </SelectPortal>
        </SelectRoot>
      </div>
      <div class="flex items-center justify-between">
        <div class="text-[var(--ui-fg)] text-[14px] text-start py-2">
          {{ t('退出时动作') }}
        </div>
        <div class="flex items-center">
          <div
            v-for="radio in radioList"
            :key="radio.value"
            class="flex items-center ml-2"
            @click="onRadio(radio.value)"
          >
            <div
              :class="{
                'active-radio': useStore.settings.exitAction === radio.value
              }"
              class="relative w-4 h-4 rounded-[50%] border border-solid border-[#333]"
            ></div>
            <div class="text-[var(--ui-fg)] text-[14px] ml-2">
              {{ t(radio.name) }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ChevronDown, FolderOpen } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import { invoke } from '@tauri-apps/api/core'
import Lines from '@src/layouts/three-bg/components/lines.vue'
import MusicLine from '@src/layouts/three-bg/components/music-line.vue'
import Weather from '@src/layouts/three-bg/components/weather.vue'
import Video from '@src/layouts/three-bg/components/video.vue'
import SkullHead from '@src/layouts/three-bg/components/skull-head.vue'
import CustomThemePreview from './custom-theme-preview.vue'
import { useUserStore } from '@src/stores/user'
import type { CustomBgKind, CustomBgTone } from '@src/stores/user'
import type { Appearance } from '@src/utils/ui-tone'
import { setLocale, type AppLocale } from '@src/i18n'

const { t } = useI18n({ useScope: 'global' })

const useStore = useUserStore()

// ============ 主题列表横向滚动（滚轮 + 拖拽） ============
const themeScrollRef = ref<HTMLDivElement | null>(null)
const isDragging = ref<boolean>(false)
let dragStartX = 0
let dragStartScroll = 0
let dragMoved = false
let dragPointerId = -1

/** 语言选项固定显示各语言自身的名称，不参与翻译 */
const languageOptions: { name: string; value: AppLocale }[] = [
  { name: '中文', value: 'zh' },
  { name: 'English', value: 'en' }
]

/** 切换界面语言：写入 i18n 并持久化到 store，重启后仍生效 */
const onLangChange = (value: unknown): void => {
  useStore.settings.lang = setLocale(String(value ?? ''))
}

/** 纵向滚轮转横向滚动（横向容器默认不响应滚轮） */
const onThemeWheel = (e: WheelEvent): void => {
  const el = themeScrollRef.value
  if (!el || e.deltaY === 0) return
  e.preventDefault()
  el.scrollLeft += e.deltaY
}

const onThemePointerDown = (e: PointerEvent): void => {
  const el = themeScrollRef.value
  if (!el || e.button !== 0) return
  isDragging.value = true
  dragMoved = false
  dragPointerId = e.pointerId
  dragStartX = e.clientX
  dragStartScroll = el.scrollLeft
}

const onThemePointerMove = (e: PointerEvent): void => {
  const el = themeScrollRef.value
  if (!el || !isDragging.value) return
  const dx = e.clientX - dragStartX
  if (!dragMoved && Math.abs(dx) > 4) {
    dragMoved = true
    // 注意：必须在判定为拖拽后才捕获指针。
    // 若在 pointerdown 就捕获，随后的 click 会被重定向到容器，子元素的 @click 将收不到
    el.setPointerCapture(dragPointerId)
  }
  if (dragMoved) el.scrollLeft = dragStartScroll - dx
}

const onThemePointerUp = (): void => {
  const el = themeScrollRef.value
  if (!el || !isDragging.value) return
  isDragging.value = false
  if (dragPointerId !== -1 && el.hasPointerCapture(dragPointerId)) {
    el.releasePointerCapture(dragPointerId)
  }
  dragPointerId = -1
}

/** 拖拽结束后抑制 click，避免误触发主题切换 */
const onThemeClickCapture = (e: MouseEvent): void => {
  if (dragMoved) {
    e.stopPropagation()
    e.preventDefault()
    dragMoved = false
  }
}

/** 整体界面配色：纯黑是历史默认，纯白给浅色壁纸用，跟随背景则按背景亮度自动切换 */
const appearanceOptions = computed<{ label: string; value: Appearance }[]>(() => [
  { label: '纯黑', value: 'dark' },
  { label: '纯白', value: 'light' },
  { label: '跟随背景', value: 'auto' }
])

const updateAppearance = (value: Appearance): void => {
  useStore.setAppearance(value)
}

const themes = reactive<Record<string, any>[]>([
  { value: 0, component: markRaw(Lines) },
  { value: 1, component: markRaw(MusicLine) },
  { value: 2, component: markRaw(Weather) },
  { value: 3, component: markRaw(Video) },
  { value: 4, component: markRaw(SkullHead) },
  { value: 5, component: markRaw(CustomThemePreview) }
])

// ============ 自定义背景（图片 / 视频）============
/** 与 Rust 侧 media.rs 的白名单保持一致；不复制文件，所以只校验类型与体积 */
const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif']
const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'm4v', 'ogv']
const SIZE_LIMIT: Record<CustomBgKind, number> = {
  image: 24 * 1024 * 1024,
  video: 2 * 1024 * 1024 * 1024
}

/** Rust 侧 inspect_media 的返回结构 */
interface MediaInfo {
  exists: boolean
  size: number
  kind: string
  ext: string
}

const busy = ref<boolean>(false)
const error = ref<string>('')
const pathDraft = ref<string>(useStore.settings.customBgPath)

const kindOptions = computed<{ label: string; value: CustomBgKind }[]>(() => [
  { label: t('图片'), value: 'image' },
  { label: t('视频'), value: 'video' }
])

const toneOptions = computed<{ label: string; value: CustomBgTone }[]>(() => [
  { label: t('自动'), value: 'auto' },
  { label: t('浅色'), value: 'light' },
  { label: t('深色'), value: 'dark' }
])

const formatSize = (bytes: number): string => {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
  return `${Math.round(bytes / 1024 / 1024)} MB`
}

const limitHint = computed(() => {
  const kind = useStore.settings.customBgKind
  const exts = (kind === 'video' ? VIDEO_EXTENSIONS : IMAGE_EXTENSIONS).join(' / ')
  const separator = t('、分隔')
  return `${t('支持格式')}${exts}${separator}${t('单个文件不超过')} ${formatSize(
    SIZE_LIMIT[kind]
  )}${separator}${t('只记录路径，不会复制文件')}`
})

watch(
  () => useStore.settings.customBgPath,
  (value) => {
    pathDraft.value = value
  }
)

/**
 * 校验并应用一个文件路径。
 * force 用于「切换类型后重新校验」——同一条路径也要按新类型再检查一次；
 * autoKind 用于「从文件选择框挑回来的文件」——类型以文件本身为准，直接切好芯片，
 * 只有用户手动粘贴路径时才提示他去改类型。
 */
const applyPath = async (raw: string, force = false, autoKind = false): Promise<void> => {
  const value = raw.trim().replace(/^"+|"+$/g, '')
  if (!value) {
    error.value = ''
    useStore.clearCustomBackground()
    return
  }
  if (!force && value === useStore.settings.customBgPath) return

  error.value = ''
  busy.value = true
  try {
    const info = await invoke<MediaInfo>('inspect_media', { path: value })
    let kind = useStore.settings.customBgKind
    if (!info.exists) {
      error.value = t('文件不存在或没有读取权限')
      return
    }
    if (!info.kind) {
      error.value = `${t('不支持的文件类型')}：.${info.ext || '未知'}`
      return
    }
    if (info.kind !== kind) {
      if (!autoKind) {
        error.value =
          info.kind === 'image'
            ? t('这是图片文件，请把类型改为图片')
            : t('这是视频文件，请把类型改为视频')
        return
      }
      kind = info.kind as CustomBgKind
      useStore.settings.customBgKind = kind
    }
    if (info.size > SIZE_LIMIT[kind]) {
      error.value = `${t('文件过大')}：${formatSize(info.size)} > ${formatSize(
        SIZE_LIMIT[kind]
      )}`
      return
    }
    useStore.setCustomBackground({ path: value, kind })
    useStore.settings.theme = 5
    pathDraft.value = value
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    busy.value = false
  }
}

/** 系统文件选择框：只返回路径，文件本身留在原位置 */
const onPickFile = async (): Promise<void> => {
  error.value = ''
  busy.value = true
  try {
    const picked = await invoke<string | null>('pick_media_file', {
      kind: useStore.settings.customBgKind
    })
    if (picked) await applyPath(picked, true, true)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    busy.value = false
  }
}

const onKindChange = (kind: CustomBgKind): void => {
  if (useStore.settings.customBgKind === kind) return
  useStore.settings.customBgKind = kind
  error.value = ''
  if (useStore.settings.customBgPath) void applyPath(useStore.settings.customBgPath, true)
}

const onToneChange = (tone: CustomBgTone): void => {
  useStore.settings.customBgTone = tone
}

const onClear = (): void => {
  error.value = ''
  pathDraft.value = ''
  useStore.clearCustomBackground()
}

const radioList = reactive<Record<string, any>[]>([
  { name: '最小化关闭', value: 0 },
  { name: '退出应用', value: 1 }
])

const updateTheme = (val: number): void => {
  useStore.settings.theme = val
}

const onRadio = (val: number): void => {
  useStore.settings.exitAction = val
}
</script>

<style scoped lang="scss">
.theme-scroll {
  cursor: grab;
  padding-bottom: 6px;
  scrollbar-width: thin;
  scrollbar-color: var(--ui-fg-dim) transparent;

  /* 主题多了「自定义」后一行放不下，放出一条细滚动条，避免最后一个被藏住 */
  &::-webkit-scrollbar {
    display: block;
    height: 6px;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--ui-fg-dim);
    border-radius: 999px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }
}

/* 设置面板内容超出 500px 高时整体可滚（全局样式隐藏了滚动条，这里单独放开） */
.settings-scroll {
  scrollbar-width: thin;
  scrollbar-color: var(--ui-fg-dim) transparent;
  overscroll-behavior: contain;

  &::-webkit-scrollbar {
    display: block;
    width: 6px;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--ui-fg-dim);
    border-radius: 999px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }
}

/* 类型 / 字体对比的小胶囊按钮 */
.setting-chip {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--ui-line);
  background: var(--ui-chip);
  color: var(--ui-fg-muted);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition:
    background 0.16s ease,
    border-color 0.16s ease,
    color 0.16s ease;

  &:hover {
    border-color: var(--ui-fg-dim);
    color: var(--ui-fg);
  }

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }

  &.active {
    border-color: var(--ui-fg);
    background: var(--ui-chip-active);
    color: var(--ui-fg);
  }
}

.active {
  border-color: var(--ui-fg);
}

.active-radio {
  border-color: var(--ui-fg);
  &::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background-color: var(--ui-fg);
  }
}
</style>
