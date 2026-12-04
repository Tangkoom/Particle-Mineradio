<template>
  <div
    class="titlebar relative z-10 h-12 w-full flex items-center justify-between px-2"
    data-tauri-drag-region
    @contextmenu.prevent
  >
    <Login />
    <ComSearch />
    <div class="window-controls w-45 h-full flex items-center justify-around">
      <div
        @click="openSetting"
        class="common-transparent cursor-pointer w-7 h-7 rounded-lg flex items-center justify-center"
      >
        <Settings2 color="currentColor" :size="16" />
      </div>
      <div
        @click="minimize"
        class="common-transparent cursor-pointer w-7 h-7 rounded-lg flex items-center justify-center"
      >
        <Minus color="currentColor" :size="16" />
      </div>
      <div
        @click="fullScreen"
        class="common-transparent cursor-pointer w-7 h-7 rounded-lg flex items-center justify-center"
      >
        <Square color="currentColor" :size="14" />
      </div>
      <div
        @click="closeApp"
        class="group cursor-pointer w-7 h-7 rounded-lg flex items-center justify-center hover:!bg-[#e5484d]"
      >
        <X
          class="stroke-current! text-[var(--ui-fg)] transition-colors group-hover:text-white"
          :size="16"
        />
      </div>
    </div>
    <Setting ref="settingRef" />
  </div>
</template>

<script setup lang="ts">
import Login from './components/login/index.vue'
import ComSearch from './components/search/index.vue'
import Setting from './components/settings.vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { invoke } from '@tauri-apps/api/core'
import { Minus, X, Square, Settings2 } from '@lucide/vue'
import { useUserStore } from '@src/stores/user'
import { ensureActiveBridge, refreshActiveProfile } from '@src/utils/provider'

const currentWindow = getCurrentWindow()
const userStore = useUserStore()

const settingRef = useTemplateRef<InstanceType<typeof Setting>>('settingRef')

const openSetting = (): void => {
  settingRef.value?.openDialog()
}

// ============ 窗口控制 ============

const minimize = async (): Promise<void> => {
  await currentWindow.minimize()
}

const fullScreen = async (): Promise<void> => {
  await currentWindow.toggleMaximize()
}

const closeApp = async (): Promise<void> => {
  if (userStore.settings.exitAction === 0) {
    // 最小化关闭：隐藏到托盘
    await currentWindow.hide()
  } else {
    // 退出应用：关闭所有进程及托盘
    await invoke('exit_app')
  }
}

// 只有明确是「登录过期 / 未登录」才清缓存；断网、Rust 侧桥接失败等临时错误都保留本地资料
function isAuthExpired(error: unknown): boolean {
  const err = error as {
    status?: number
    response?: { status?: number }
    message?: string
  }
  const status = err?.status ?? err?.response?.status
  if (status === 401 || status === 403) return true
  const message = String(err?.message ?? error ?? '')
  return /401|403|未登录|登录已?过期|not\s*login|expired/i.test(message)
}

// 启动时若本地保留过登录资料，校验 Rust 侧保存的登录 Cookie 是否仍有效
onMounted(async () => {
  if (!userStore.isLoggedIn) return
  try {
    await ensureActiveBridge()
    await refreshActiveProfile()
  } catch (error) {
    if (isAuthExpired(error)) {
      userStore.clearProfile()
    } else {
      console.warn('[header] 登录资料校验失败，保留本地缓存', error)
    }
  }
})
</script>

<style scoped lang="scss"></style>
