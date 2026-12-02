<template>
  <div
    class="w-full h-full flex flex-col items-center justify-center gap-1 bg-[var(--ui-panel)] text-[10px] text-[var(--ui-fg-muted)]"
  >
    <ImagePlus color="currentColor" :size="22" />
    <span>{{ t('common.custom') }}</span>
  </div>
</template>

<script setup lang="ts">
import { ImagePlus } from '@lucide/vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
</script>

<style scoped lang="scss"></style>
