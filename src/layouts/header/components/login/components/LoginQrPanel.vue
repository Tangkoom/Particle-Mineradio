<template>
  <div class="login-qr-panel">
    <div class="login-qr-frame">
      <img
        v-if="image && phase !== 'expired'"
        :src="image"
        class="login-qr-image"
        :alt="t('login.qrTitle')"
      />
      <button
        v-else
        class="login-qr-cover"
        type="button"
        @click="emit('refresh')"
      >
        {{ coverText }}
      </button>
    </div>
    <div class="login-qr-hint">{{ hint }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

export type QrPhase =
  'idle' | 'loading' | 'waiting' | 'scanned' | 'expired' | 'error'

const props = defineProps<{
  phase: QrPhase
  image: string
  hint: string
}>()

const emit = defineEmits<{ refresh: [] }>()

const { t } = useI18n({ useScope: 'global' })

const coverText = computed(() => {
  if (props.phase === 'expired') return t('login.qrExpiredRefresh')
  if (props.phase === 'error') return t('common.retry')
  return t('login.qrLoading')
})
</script>

<style scoped lang="scss">
.login-qr-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  /* 往左吃掉一点内边距，让接入口（端口）贴着面板边缘，线看起来是插进去的 */
  margin: 0 -10px;
  width: calc(100% + 20px);
}

.login-qr-frame {
  position: relative;
  width: 146px;
  height: 146px;
  padding: 6px;
  border-radius: 14px;
  background: #ffffff;
  box-shadow:
    0 10px 24px rgba(0, 0, 0, 0.18),
    0 0 0 1px rgba(255, 255, 255, 0.6) inset;
}

.login-qr-image {
  width: 100%;
  height: 100%;
  border-radius: 9px;
  display: block;
}

.login-qr-cover {
  position: absolute;
  inset: 6px;
  border-radius: 9px;
  border: 0;
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
  color: #3a3d42;
  background: rgba(245, 245, 247, 0.94);
  backdrop-filter: blur(6px);
  transition: background 0.18s ease;
}

.login-qr-cover:hover {
  background: rgba(233, 233, 238, 0.96);
}

.login-qr-hint {
  font-size: 12px;
  font-weight: 600;
  color: var(--ui-fg-muted);
  text-align: center;
}
</style>
