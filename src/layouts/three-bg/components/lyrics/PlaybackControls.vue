<template>
  <div class="lyrics-controls" :style="{ '--accent': accent }">
    <div class="ctrl-scrim" aria-hidden="true"></div>

    <!-- 右下角：与海报同宽的一列，标题 / 进度 / 走带都在海报下方 -->
    <div class="ctrl-dock">
      <div class="ctrl-meta">
        <span class="meta-eyebrow">
          <span class="meta-tick" aria-hidden="true"></span>
          {{ t('lyrics.nowPlaying') }}
        </span>
        <span class="meta-title">{{
          playerStore.current?.name || t('player.notPlaying')
        }}</span>
        <span v-if="playerStore.current?.artist" class="meta-artist">{{
          playerStore.current.artist
        }}</span>
      </div>

      <div class="ctrl-timeline">
        <span class="time">{{ formatPlayTime(playerStore.currentTime) }}</span>
        <div
          class="timeline-track"
          :title="t('lyrics.seek')"
          @click="onSeekClick"
        >
          <span class="timeline-rail" aria-hidden="true"></span>
          <span
            class="timeline-fill"
            :style="{ width: `${progressPercent}%` }"
            aria-hidden="true"
          ></span>
          <span
            class="timeline-knob"
            :style="{ left: `${progressPercent}%` }"
            aria-hidden="true"
          ></span>
        </div>
        <span class="time">{{ formatPlayTime(playerStore.duration) }}</span>
      </div>

      <div class="ctrl-actions">
        <button
          type="button"
          class="ctrl-btn"
          :title="t('lyrics.playOrder')"
          :aria-label="t('lyrics.playOrder')"
          @click="playerStore.cyclePlayOrder()"
        >
          <Repeat v-if="playerStore.playOrder === 'repeat'" :size="16" />
          <Repeat1 v-else-if="playerStore.playOrder === 'repeat1'" :size="16" />
          <Shuffle v-else :size="16" />
        </button>
        <button
          type="button"
          class="ctrl-btn"
          :title="t('lyrics.prev')"
          :aria-label="t('lyrics.prev')"
          @click="playerStore.playPrev()"
        >
          <SkipBack :size="16" />
        </button>
        <button
          type="button"
          class="ctrl-btn ctrl-main"
          :title="playerStore.isPlaying ? t('lyrics.pause') : t('lyrics.play')"
          :aria-label="
            playerStore.isPlaying ? t('lyrics.pause') : t('lyrics.play')
          "
          @click="playerStore.togglePlay()"
        >
          <LoaderCircle
            v-if="playerStore.loading"
            :size="18"
            class="animate-spin"
          />
          <Pause v-else-if="playerStore.isPlaying" :size="16" />
          <Play v-else :size="16" />
        </button>
        <button
          type="button"
          class="ctrl-btn"
          :title="t('lyrics.next')"
          :aria-label="t('lyrics.next')"
          @click="playerStore.playNext()"
        >
          <SkipForward :size="16" />
        </button>
        <button
          type="button"
          class="ctrl-btn"
          :class="{ 'is-on': is3d }"
          :title="t('lyrics.mode3d')"
          :aria-label="t('lyrics.mode3d')"
          @click="is3d = !is3d"
        >
          <Box :size="16" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  Box,
  LoaderCircle,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward
} from '@lucide/vue'
import { formatPlayTime, usePlayerStore } from '@src/stores/player'
import { useI18n } from 'vue-i18n'

defineProps<{
  /** 跟随场景的强调色，只用于「正在播放」标记与进度旋钮 */
  accent: string
}>()

const is3d = defineModel<boolean>('is3d', { default: false })

const { t } = useI18n({ useScope: 'global' })
const playerStore = usePlayerStore()

const progressPercent = computed(() => {
  const duration = playerStore.duration
  if (!duration || duration <= 0) return 0
  return Math.min(100, Math.max(0, (playerStore.currentTime / duration) * 100))
})

/** 点击进度条跳转 */
const onSeekClick = (event: MouseEvent): void => {
  const target = event.currentTarget as HTMLElement | null
  const duration = playerStore.duration
  if (!target || !duration || duration <= 0) return
  const rect = target.getBoundingClientRect()
  if (!rect.width) return
  const ratio = Math.min(
    1,
    Math.max(0, (event.clientX - rect.left) / rect.width)
  )
  playerStore.seek(ratio * duration)
}
</script>

<style scoped lang="scss">
/*
 * 控制台只属于右侧：位置与宽度由海报投影出来的 --dock-left / --dock-width 决定，
 * 于是它读起来是海报下方的一段说明，而不是压在整幅画面底部的通栏播放器。
 * 左侧整幅留给歌词，不铺任何遮罩。
 */
.lyrics-controls {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

/* 只在右侧海报下方做一层很淡的压暗，避免文字浮在亮封面上 */
.ctrl-scrim {
  position: absolute;
  right: 0;
  bottom: 0;
  left: calc(var(--dock-left, 62%) - 44px);
  height: 250px;
  background: linear-gradient(
    to top,
    rgba(2, 4, 7, 0.9) 0%,
    rgba(2, 4, 7, 0.5) 42%,
    rgba(2, 4, 7, 0) 100%
  );
}

.ctrl-dock {
  position: absolute;
  left: var(--dock-left, 62%);
  bottom: 34px;
  display: flex;
  flex-direction: column;
  gap: 13px;
  width: var(--dock-width, 26%);
  min-width: 210px;
  max-width: 560px;
  pointer-events: auto;
}

.ctrl-meta {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.meta-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.2em;
  line-height: 1;
  color: rgba(242, 244, 247, 0.42);
  text-transform: uppercase;
}

.meta-tick {
  width: 18px;
  height: 2px;
  border-radius: 2px;
  background: var(--accent);
  opacity: 0.9;
}

.meta-title {
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.01em;
  color: rgba(242, 244, 247, 0.96);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta-artist {
  overflow: hidden;
  font-size: 12px;
  line-height: 1.25;
  color: rgba(242, 244, 247, 0.55);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ctrl-timeline {
  display: flex;
  align-items: center;
  gap: 10px;
}

.time {
  min-width: 32px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.04em;
  line-height: 1;
  color: rgba(242, 244, 247, 0.4);
}

.time:last-child {
  text-align: right;
}

.timeline-track {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  height: 16px;
  cursor: pointer;
}

.timeline-rail,
.timeline-fill {
  position: absolute;
  left: 0;
  height: 2px;
  border-radius: 2px;
}

.timeline-rail {
  right: 0;
  background: rgba(242, 244, 247, 0.16);
}

.timeline-fill {
  background: rgba(242, 244, 247, 0.86);
  transition: width 0.25s linear;
}

.timeline-knob {
  position: absolute;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--accent);
  opacity: 0;
  transform: translateX(-50%);
  transition:
    left 0.25s linear,
    opacity 0.16s ease;
  pointer-events: none;
}

.timeline-track:hover .timeline-knob,
.timeline-track:focus-within .timeline-knob {
  opacity: 1;
}

.ctrl-actions {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 2px;
}

.ctrl-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: rgba(242, 244, 247, 0.6);
  cursor: pointer;
  transition:
    color 0.16s ease,
    transform 0.16s ease;
}

.ctrl-btn:hover {
  color: rgba(242, 244, 247, 0.98);
}

.ctrl-btn:active {
  transform: scale(0.94);
}

.ctrl-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.ctrl-btn.is-on {
  color: var(--accent);
}

.ctrl-main {
  width: 40px;
  height: 40px;
  margin: 0 7px;
  background: #f2f4f7;
  color: #0a0c10;
}

.ctrl-main:hover {
  background: #ffffff;
  color: #000000;
}
</style>
