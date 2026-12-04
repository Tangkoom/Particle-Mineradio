<template>
  <div
    class="login-platform-tabs relative flex items-center px-2.75"
    :class="{ 'login-platform-active': active }"
  >
    <div
      class="w-4 h-8 border border-solid border-[var(--ui-line)] rounded-full flex items-center justify-center"
    >
      <Menu :size="16" color="var(--ui-fg-muted)" />
    </div>
    <div class="flex items-center pl-2.75 min-w-0 flex-1">
      <div class="shrink-0">
        <img
          v-if="provider.profile?.avatarUrl"
          :src="provider.profile.avatarUrl"
          alt=""
          class="w-7.75 h-7.75 rounded-[10px] object-cover"
        />
        <span v-else class="provider-logo">{{ provider.logo }}</span>
      </div>
      <div class="pl-2.75 min-w-0">
        <b class="text-[var(--ui-fg)] text-[13px] block truncate">{{
          provider.profile?.nickname?.trim() || provider.name
        }}</b>
        <small
          class="font-bold text-[12px]"
          :class="
            provider.profile
              ? 'text-[var(--ui-success)]'
              : 'text-[var(--ui-fg-dim)]'
          "
        >
          {{
            provider.profile ? t('common.loggedIn') : t('common.notLoggedIn')
          }}
        </small>
      </div>
      <small
        v-if="provider.profile?.vipType"
        class="text-yellow-500 font-bold pl-2.75"
        >VIP</small
      >
      <span
        v-if="active"
        class="login-active-badge"
        :title="t('login.dragHint')"
      >
        <Check :size="11" />
      </span>
      <span
        ref="portEl"
        class="flow-port -right-1.5"
        :title="t('login.dragHint')"
        @mousedown.stop.prevent="emit('connect', $event)"
      ></span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Menu, Check } from '@lucide/vue'
import { useI18n } from 'vue-i18n'

export type LoginProviderView = {
  id: 'netease' | 'qq'
  name: string
  logo: string
  profile?: { nickname?: string; avatarUrl?: string; vipType?: number } | null
}

defineProps<{
  provider: LoginProviderView
  active: boolean
}>()

const emit = defineEmits<{
  connect: [event: MouseEvent]
  /** 把端口元素交给父组件去量连线端点 */
  ready: [el: HTMLElement | null]
}>()

const { t } = useI18n({ useScope: 'global' })

const portEl = ref<HTMLElement | null>(null)

onMounted(() => emit('ready', portEl.value))

defineExpose({ portEl })
</script>
