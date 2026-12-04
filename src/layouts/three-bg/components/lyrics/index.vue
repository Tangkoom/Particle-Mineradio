<template>
  <div ref="containerRef" class="lyrics-stage">
    <Transition name="lyrics-hint">
      <div v-if="showHint" class="lyrics-hint">{{ t('lyrics.hint') }}</div>
    </Transition>

    <PlaybackControls v-model:is3d="is3d" :accent="sceneStyle.particleA" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePlayerStore } from '@src/stores/player'
import { resolveSceneStyle } from './scene-styles'
import { createLyricsStage, type LyricsStage } from './stage'
import PlaybackControls from './PlaybackControls.vue'

const { t } = useI18n({ useScope: 'global' })

const containerRef = useTemplateRef<HTMLElement>('containerRef')
const playerStore = usePlayerStore()

const props = withDefaults(
  defineProps<{
    /** 当前背景主题：歌词按场景选择位置、颜色、粒子等 */
    theme?: number
    /** 沉浸模式：视角跟随鼠标，歌词保持全亮 */
    controllable?: boolean
  }>(),
  { theme: 0, controllable: false }
)

const sceneStyle = computed(() => resolveSceneStyle(props.theme))

/** 2D / 3D 歌词切换：进入默认 2D，点按钮后过渡到倾斜 3D */
const is3d = ref(false)

/** 操作提示：首次进入显示几秒，之后任意交互即隐藏 */
const showHint = ref(true)
let hintTimer: number | null = null

const dismissHint = (): void => {
  showHint.value = false
  if (hintTimer !== null) {
    clearTimeout(hintTimer)
    hintTimer = null
  }
}

const stage: LyricsStage = createLyricsStage({
  container: () => containerRef.value,
  playerStore,
  theme: () => props.theme,
  controllable: () => props.controllable,
  is3d: () => is3d.value,
  onInteract: dismissHint,
  emptyText: () => t('lyrics.empty')
})

watch(
  () => props.theme,
  () => stage.applyStyle()
)

onMounted(async () => {
  await stage.mount()
  hintTimer = window.setTimeout(() => {
    showHint.value = false
    hintTimer = null
  }, 5200)
})

onBeforeUnmount(() => {
  if (hintTimer !== null) {
    clearTimeout(hintTimer)
    hintTimer = null
  }
  stage.destroy()
})
</script>

<style scoped lang="scss">
.lyrics-stage {
  position: absolute;
  inset: 0;
  touch-action: none;
  cursor: default;
}

/* 操作提示：进入沉浸歌词后短暂显示，只作为一行安静的说明 */
.lyrics-hint {
  position: absolute;
  top: 26px;
  left: 50%;
  transform: translateX(-50%);
  color: rgba(242, 244, 247, 0.34);
  font-size: 12px;
  letter-spacing: 0.16em;
  white-space: nowrap;
  pointer-events: none;
}

.lyrics-hint-enter-active,
.lyrics-hint-leave-active {
  transition: opacity 0.25s ease;
}
.lyrics-hint-enter-from,
.lyrics-hint-leave-to {
  opacity: 0;
}
</style>
