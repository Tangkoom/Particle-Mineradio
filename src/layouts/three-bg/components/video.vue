<template>
  <video
    v-if="src"
    :src="src"
    :autoplay="userStore.settings.theme === 3"
    muted
    loop
    playsinline
    class="w-full h-full object-fill z-[-1]"
  ></video>
</template>

<script setup lang="ts">
import { convertFileSrc } from '@tauri-apps/api/core'
import { resolveResource } from '@tauri-apps/api/path'
import { useUserStore } from '@src/stores/user'

/**
 * 内置视频放在 src-tauri/resources 里，运行时按路径读取，
 * 不打进前端产物（否则会整体嵌进 exe，构建又慢、体积又大）。
 */
const RESOURCE_FILE = 'resources/Black-Dress-Princess-4K.mp4'
/** 纯 vite 开发（没有 Tauri 资源目录）时退回工程内路径 */
const DEV_FALLBACK = '/src-tauri/resources/Black-Dress-Princess-4K.mp4'

const userStore = useUserStore()
const src = ref('')

onMounted(async () => {
  try {
    src.value = convertFileSrc(await resolveResource(RESOURCE_FILE))
  } catch (error) {
    console.warn('[video] 未能解析内置视频资源，退回开发路径', error)
    src.value = DEV_FALLBACK
  }
})
</script>

<style scoped lang="scss"></style>
