<template>
  <img
    v-if="kind === 'image' && url"
    :src="url"
    alt=""
    data-custom-bg
    class="w-full h-full object-cover z-[-1]"
    draggable="false"
    @load="onImageLoad"
    @error="onError"
  />
  <video
    v-else-if="kind === 'video' && url"
    ref="videoRef"
    :src="url"
    data-custom-bg
    autoplay
    muted
    loop
    playsinline
    crossorigin="anonymous"
    class="w-full h-full object-cover z-[-1]"
    @loadeddata="onVideoReady"
    @error="onError"
  ></video>
</template>

<script setup lang="ts">
import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { useUserStore } from '@src/stores/user'
import {
  analyzeImageBytes,
  analyzeVideoFrame,
  setMeasuredTone,
  luminanceToTone
} from '@src/utils/ui-tone'

/**
 * 自定义背景：只引用用户给定的本地文件，不复制、不转码。
 *
 * 图片额外读取一份字节做亮度采样（走 IPC 而不是 asset 协议，
 * 避免跨域污染画布）；视频按固定间隔采样当前帧，
 * 采样失败（画布被污染）时退回设置里的手动「浅色 / 深色」。
 */

const userStore = useUserStore()
const videoRef = ref<HTMLVideoElement | null>(null)

/** 视频逐帧采样的间隔：太快没必要，太慢切场景时会跟不上 */
const VIDEO_SAMPLE_INTERVAL = 1500

const kind = computed(() => userStore.settings.customBgKind)
const path = computed(() => userStore.settings.customBgPath.trim())

/** 本地绝对路径转成 WebView 可加载的 asset URL */
const url = computed(() => {
  if (!path.value) return ''
  try {
    return convertFileSrc(path.value)
  } catch {
    return ''
  }
})

let sampleTimer: number | null = null

const clearSampleTimer = (): void => {
  if (sampleTimer !== null) {
    window.clearInterval(sampleTimer)
    sampleTimer = null
  }
}

/** 手动指定颜色时直接采用，auto 则交给亮度分析 */
const applyManualTone = (): boolean => {
  const mode = userStore.settings.customBgTone
  if (mode === 'auto') return false
  setMeasuredTone(mode)
  return true
}

const onImageLoad = async (): Promise<void> => {
  if (applyManualTone()) return
  try {
    const bytes = await invoke<ArrayBuffer>('read_media_bytes', {
      path: path.value
    })
    const luminance = await analyzeImageBytes(new Uint8Array(bytes))
    setMeasuredTone(luminanceToTone(luminance))
  } catch {
    // 读不到字节时保持默认的深色文字，不阻断背景展示
    setMeasuredTone(null)
  }
}

const sampleVideo = (): void => {
  const video = videoRef.value
  if (!video || applyManualTone()) return
  if (video.readyState < 2) return
  const luminance = analyzeVideoFrame(video)
  if (luminance === null) {
    // 画布被跨域污染：退回深色文字，用户可在设置里手动指定
    setMeasuredTone(null)
    clearSampleTimer()
    return
  }
  setMeasuredTone(luminanceToTone(luminance))
}

const onVideoReady = (): void => {
  clearSampleTimer()
  sampleVideo()
  sampleTimer = window.setInterval(sampleVideo, VIDEO_SAMPLE_INTERVAL)
}

const onError = (): void => {
  // 文件被移动/删除时保持原界面，避免整块背景黑掉
  clearSampleTimer()
  setMeasuredTone(null)
}

/** 设置里切换路径 / 类型 / 对比策略时，重新开始采样 */
watch(
  [path, kind, (): string => userStore.settings.customBgTone],
  (): void => {
    clearSampleTimer()
    if (applyManualTone()) return
    setMeasuredTone(null)
  },
  { flush: 'post' }
)

onBeforeUnmount(() => {
  clearSampleTimer()
  setMeasuredTone(null)
})
</script>

<style scoped lang="scss"></style>
