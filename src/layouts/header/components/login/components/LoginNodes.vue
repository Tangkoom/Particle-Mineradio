<template>
  <div class="login-mode-nodes">
    <div
      style="box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05)"
      class="flex items-center p-1.5 mb-2.75 relative rounded-xl border border-solid border-[var(--ui-line)] bg-[var(--ui-chip)]"
    >
      <div class="provider-logo">{{ provider === 'qq' ? 'QQ' : 'NE' }}</div>
      <b class="font-bold text-[var(--ui-fg)] text-[13px] pl-2.75 truncate">
        {{ name }}
      </b>
    </div>
    <div
      class="flex items-center p-1.5 relative rounded-xl border border-solid border-[var(--ui-line)] bg-[var(--ui-chip)]"
    >
      <div class="provider-logo">SRC</div>
      <b class="font-bold text-[var(--ui-fg)] text-[13px] pl-2.75">
        {{ t('login.searchSource') }}
      </b>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'

defineProps<{
  provider: 'netease' | 'qq'
  name: string
}>()

const { t } = useI18n({ useScope: 'global' })
</script>
