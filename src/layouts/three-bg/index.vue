<template>
  <div class="w-full h-full pointer-events-none">
    <Lines v-if="current === 0" :controllable="props.controllable" />
    <MusicLine
      v-else-if="current === 1"
      :controllable="props.controllable"
      :show-lyrics="!props.lyricsOverlay"
    />
    <Weather v-else-if="current === 2" :controllable="props.controllable" />
    <Video v-else-if="current === 3" />
    <SkullHead v-else-if="current === 4" :controllable="props.controllable" />
    <!-- 没有选背景文件时退回默认粒子线，避免窗口直接透出桌面 -->
    <CustomBg v-else-if="current === 5 && hasCustomBg" />
    <Lines v-else-if="current === 5" :controllable="props.controllable" />
  </div>
</template>

<script setup lang="ts">
import Lines from './components/lines.vue'
import MusicLine from './components/music-line.vue'
import Weather from './components/weather/index.vue'
import Video from './components/video.vue'
import SkullHead from './components/skull-head/index.vue'
import CustomBg from './components/custom-bg.vue'
import { useUserStore } from '@src/stores/user'
import { setMeasuredTone } from '@src/utils/ui-tone'

const props = withDefaults(
  defineProps<{
    /** 是否允许鼠标控制 canvas（沉浸模式下才开启） */
    controllable?: boolean
    /** 3D 歌词舞台开启时，music-line 不再重复渲染自己的歌词 */
    lyricsOverlay?: boolean
  }>(),
  { controllable: false, lyricsOverlay: false }
)

const useStore = useUserStore()

const current = computed(() => {
  return useStore.settings.theme
})

/** 主题选了「自定义」但还没选文件时，外层要退回默认背景 */
const hasCustomBg = computed(() => useStore.settings.customBgPath.trim().length > 0)

/**
 * 内置主题自带的亮度：视频主题是固定的一段亮色素材，其余都是深色画布。
 * 这样「跟随背景」模式在内置主题下也能得到合理结果。
 */
const BUILTIN_TONES: Record<number, 'light' | 'dark'> = {
  0: 'dark',
  1: 'dark',
  2: 'dark',
  3: 'light',
  4: 'dark'
}

watchEffect(() => {
  // 自定义背景由 CustomBg 自己采样上报，这里只管内置主题
  if (current.value === 5 && hasCustomBg.value) return
  setMeasuredTone(current.value === 5 ? 'dark' : (BUILTIN_TONES[current.value] ?? 'dark'))
})

onBeforeUnmount(() => setMeasuredTone(null))
</script>

<style scoped lang="scss"></style>
