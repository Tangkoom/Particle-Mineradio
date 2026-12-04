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
import { useUserStore } from '@src/stores/user'

/**
 * 内置视频用 Vite 资源方式 import：构建时带哈希输出到 dist/assets，
 * Tauri 打包会把 dist 整体嵌进可执行文件，视频因此随 exe 一起分发，
 * 不再依赖运行时的 src-tauri/resources 外部目录（bundle.resources 已移除）。
 */
import videoSrc from '../../../../src-tauri/resources/Black-Dress-Princess-4K.mp4?url'

const src = videoSrc

const userStore = useUserStore()
</script>

<style scoped lang="scss"></style>
