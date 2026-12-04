<template>
  <div class="relative top-2 max-w-38 h-full">
    <div
      id="common-transparent"
      class="w-full h-full flex items-center box-border px-2 rounded-4xl cursor-pointer"
      @click="openDialog"
    >
      <AvatarRoot
        class="bg-[var(--ui-chip-active)] inline-flex h-9 w-9 select-none items-center justify-center overflow-hidden rounded-full align-middle"
      >
        <AvatarImage
          v-if="userStore.profile?.avatarUrl"
          class="h-full w-full rounded-inherit object-cover"
          :src="userStore.profile.avatarUrl"
          :alt="t('login.avatar')"
        />
        <User v-else color="currentColor" :size="18" />
      </AvatarRoot>
      <div class="text-[var(--ui-fg)] text-[12px] px-2 truncate">
        {{
          userStore.profile?.nickname?.trim() ||
          (userStore.profile
            ? t(
                userStore.profile.provider === 'qq'
                  ? 'login.providerQq'
                  : 'login.providerNetease'
              )
            : t('common.notLoggedIn'))
        }}
      </div>
    </div>
    <ComDialog v-model="isShow" isClose width="520px">
      <template #close>
        <div
          id="common-transparent"
          class="text-white! bg-none! h-7 px-2.75 flex items-center justify-center bg-[#b8292f]! rounded-lg text-[14px] cursor-pointer mr-2 hover:bg-[#a02329]! transition-colors"
          :class="{ 'opacity-40 pointer-events-none': !userStore.isLoggedIn }"
          @click="handleLogout"
        >
          {{ t('login.logout') }}
        </div>
        <div
          id="common-transparent"
          class="cursor-pointer w-7 h-7 rounded-lg flex items-center justify-center"
          @click="close"
        >
          <X color="currentColor" :size="16" />
        </div>
      </template>
      <template #content>
        <div
          ref="flowContainerRef"
          class="pb-5 px-1 flex justify-around relative min-h-[228px]"
        >
          <div class="flex flex-col gap-3 w-59">
            <LoginProviderCard
              v-for="provider in providers"
              :key="provider.id"
              :provider="provider"
              :active="provider.id === userStore.activeProvider"
              @connect="(event: MouseEvent) => startConnect(event, provider.id)"
              @ready="(el: HTMLElement | null) => setSourceRef(provider.id, el)"
            />
          </div>

          <div class="login-platform-tabs w-50 relative p-4">
            <span
              ref="targetPortRef"
              class="flow-port -left-1.5"
              :class="{
                'flow-port-active': isConnecting,
                'flow-port-connected': isConnected
              }"
              :title="t('login.targetPort')"
            ></span>
            <div class="flex items-center pb-2.75">
              <div class="login-node-orb w-10! h-10!">MR</div>
              <div class="pl-2.75">
                <div
                  class="text-[var(--ui-fg-soft)] text-[13px] font-bold text-start"
                >
                  MR
                </div>
                <div class="text-[var(--ui-fg-dim)] text-[12px]">
                  {{ isConnected ? t('common.connected') : t('login.waiting') }}
                </div>
              </div>
            </div>
            <LoginQrPanel
              v-if="qrPhase !== 'idle'"
              :phase="qrPhase"
              :image="qrImage"
              :hint="qrHint"
              @refresh="refreshQr"
            />
            <LoginNodes
              v-else
              :provider="connectedProvider"
              :name="connectedProviderName"
            />
          </div>

          <svg
            ref="flowSvgRef"
            class="flow-svg"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              v-if="tempLine"
              :d="tempLinePath"
              class="flow-temp-path"
              fill="none"
            />
            <path
              v-for="c in connections"
              :key="c.id"
              :d="c.path"
              class="flow-path"
              fill="none"
            />
          </svg>
        </div>
      </template>
    </ComDialog>
  </div>
</template>

<script setup lang="ts">
import { User, X } from '@lucide/vue'
import type { MusicProvider, NeteaseProfile } from '@src/utils/netease'
import {
  getActiveUserPlaylists,
  loginWithProvider,
  logoutProvider,
  refreshActiveProfile
} from '@src/utils/provider'
import { useUserStore } from '@src/stores/user'
import { usePlayerStore } from '@src/stores/player'
import LoginQrPanel from './components/LoginQrPanel.vue'
import LoginNodes from './components/LoginNodes.vue'
import LoginProviderCard from './components/LoginProviderCard.vue'
import { useQrLogin } from './composables/useQrLogin'
import { onBeforeUnmount, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'

interface Point {
  x: number
  y: number
}

const { t } = useI18n({ useScope: 'global' })

const userStore = useUserStore()
const playerStore = usePlayerStore()

const isShow = ref<boolean>(false)
const isConnecting = ref<boolean>(false)
/** 连线状态从本地缓存恢复：刷新 / 重开窗口后，登录面板还是上次连上的那一方 */
const isConnected = ref<boolean>(userStore.connection.provider !== null)
const logging = ref<boolean>(false)
const connectedProvider = ref<MusicProvider>(
  userStore.connection.provider ?? userStore.activeProvider
)
const pendingProvider = ref<MusicProvider>('netease')

const providers = computed(() => [
  {
    id: 'netease' as const,
    name: t('login.providerNetease'),
    logo: 'NE',
    profile: userStore.accounts.netease.profile
  },
  {
    id: 'qq' as const,
    name: t('login.providerQq'),
    logo: 'QQ',
    profile: userStore.accounts.qq.profile
  }
])

/** 右侧名字格展示「平台登录信息」，昵称现在显示在左侧卡片上 */
const connectedProviderItem = computed(() => {
  return providers.value.find((item) => item.id === connectedProvider.value)
})
const connectedProviderName = computed(
  () => connectedProviderItem.value?.name || t('common.disconnected')
)

// ============ 节点连线 ============
const flowSvgRef = ref<SVGSVGElement | null>(null)
const targetPortRef = ref<HTMLElement | null>(null)
const sourceRefs: Record<MusicProvider, HTMLElement | null> = {
  netease: null,
  qq: null
}

const setSourceRef = (provider: MusicProvider, el: unknown): void => {
  sourceRefs[provider] = (el as HTMLElement | null) ?? null
}

const tempLine = ref<{ x1: number; y1: number; x2: number; y2: number } | null>(
  null
)
const connections = ref<{ id: number; path: string }[]>([])
let connectionSeq = 0

/** 把元素中心点换算为 SVG 内部坐标 */
const getCenterInSvg = (el: HTMLElement): Point => {
  const svg = flowSvgRef.value
  if (!svg) return { x: 0, y: 0 }
  const rect = el.getBoundingClientRect()
  const svgRect = svg.getBoundingClientRect()
  return {
    x: rect.left + rect.width / 2 - svgRect.left,
    y: rect.top + rect.height / 2 - svgRect.top
  }
}

/** 生成反 S 型三次贝塞尔路径（首端向上、尾端向下，形成反向 S） */
const bezierArcPath = (
  x1: number,
  y1: number,
  x2: number,
  y2: number
): string => {
  const dx = Math.max(1, Math.abs(x2 - x1))
  const offset = dx * 0.5
  const arc = Math.min(22, dx * 0.14)
  // 连线两端左右互换后，控制点也要跟着镜像，否则曲线会往回绕
  const dir = x2 >= x1 ? 1 : -1
  return `M ${x1} ${y1} C ${x1 + dir * offset} ${y1 - arc}, ${
    x2 - dir * offset
  } ${y2 + arc}, ${x2} ${y2}`
}

const tempLinePath = computed((): string => {
  if (!tempLine.value) return ''
  return bezierArcPath(
    tempLine.value.x1,
    tempLine.value.y1,
    tempLine.value.x2,
    tempLine.value.y2
  )
})

const onConnectMove = (e: MouseEvent): void => {
  if (!isConnecting.value || !tempLine.value || !flowSvgRef.value) return
  const svgRect = flowSvgRef.value.getBoundingClientRect()
  tempLine.value = {
    ...tempLine.value,
    x2: e.clientX - svgRect.left,
    y2: e.clientY - svgRect.top
  }
}

const startConnect = (e: MouseEvent, provider: MusicProvider): void => {
  // 正在扫上一张码时又拖了另一条线：先取消上一轮轮询
  if (qrPhase.value !== 'idle') stopQrLogin()
  const source = sourceRefs[provider]
  if (!source || !flowSvgRef.value) return
  pendingProvider.value = provider
  const start = getCenterInSvg(source)
  const svgRect = flowSvgRef.value.getBoundingClientRect()
  isConnecting.value = true
  tempLine.value = {
    x1: start.x,
    y1: start.y,
    x2: e.clientX - svgRect.left,
    y2: e.clientY - svgRect.top
  }
  document.addEventListener('mousemove', onConnectMove)
  document.addEventListener('mouseup', onConnectEnd)
}

const onConnectEnd = (e: MouseEvent): void => {
  document.removeEventListener('mousemove', onConnectMove)
  document.removeEventListener('mouseup', onConnectEnd)
  if (!isConnecting.value) return
  isConnecting.value = false

  let hitTarget = false
  if (targetPortRef.value) {
    const rect = targetPortRef.value.getBoundingClientRect()
    if (
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom
    ) {
      hitTarget = true
    }
  }

  if (hitTarget) {
    void connectProvider(pendingProvider.value)
  }

  tempLine.value = null
}

const openDialog = (): void => {
  isShow.value = true
  // 打开弹窗时优先恢复本地缓存的连线；没有缓存再按当前登录账号连一条
  nextTick(() => {
    const cached = userStore.connection.provider
    if (cached && userStore.accounts[cached].profile) {
      connectFlow(cached)
      return
    }
    if (userStore.isLoggedIn) {
      connectFlow(userStore.activeProvider)
    } else {
      disconnectFlow()
    }
  })
}

const close = (): void => {
  stopQrLogin()
  isShow.value = false
}

/** 根据当前 DOM 坐标绘制一条连接线（切换来源时重建），并写入本地缓存 */
const connectFlow = (provider: MusicProvider): void => {
  const source = sourceRefs[provider]
  if (!source || !targetPortRef.value || !flowSvgRef.value) return
  const start = getCenterInSvg(source)
  const end = getCenterInSvg(targetPortRef.value)
  connections.value = [
    {
      id: connectionSeq++,
      path: bezierArcPath(start.x, start.y, end.x, end.y)
    }
  ]
  isConnected.value = true
  connectedProvider.value = provider
  userStore.setConnection(provider)
}

const disconnectFlow = (): void => {
  connections.value = []
  isConnected.value = false
  userStore.setConnection(null)
}

/**
 * 重新量一次连线端点。
 * 右侧面板高度会随二维码、提示文案变化（二维码面板一出现，接入口就下移），
 * 只在连接那一刻画一次的话，线会停在半空，看着像没接上。
 */
const remeasureFlow = (): void => {
  const provider = connectedProvider.value
  if (provider && isConnected.value) connectFlow(provider)
}

let flowObserver: ResizeObserver | null = null

onMounted(() => {
  const host = flowSvgRef.value?.parentElement
  if (!host || typeof ResizeObserver === 'undefined') return
  flowObserver = new ResizeObserver(() => remeasureFlow())
  flowObserver.observe(host)
})

onBeforeUnmount(() => {
  flowObserver?.disconnect()
  flowObserver = null
  stopQrLogin()
})

/** 切换当前使用的音乐源，并重新拉取该账号的歌单 / 最近播放 */
const activateProvider = async (provider: MusicProvider): Promise<void> => {
  if (userStore.activeProvider !== provider) {
    playerStore.stop()
    userStore.setActiveProvider(provider)
    userStore.setPlaylists([], provider)
  }
  connectFlow(provider)
  try {
    const profile = userStore.profile
    const songs = await getActiveUserPlaylists(profile?.userId)
    userStore.setPlaylists(songs, provider)
  } catch (error) {
    console.log('获取歌单列表失败', error)
    userStore.setPlaylists([], provider)
  }
  void playerStore.loadAccountPlaying()
}

/** 连线到某个来源：已登录则直接切源，未登录则打开对应登录窗口 */
const connectProvider = async (provider: MusicProvider): Promise<void> => {
  if (logging.value) return
  if (userStore.accounts[provider].profile) {
    await refreshActiveProfile(provider)
    await activateProvider(provider)
    return
  }
  await handleLogin(provider)
}

/* ============================== 扫码登录 ==============================
 * 网易云的二维码登录完全可以在右侧面板里完成：
 *   1. 由 Rust 侧走 eapi 通道 POST /api/login/qrcode/unikey 拿 key
 *   2. 把 `https://music.163.com/login?codekey=<key>` 编码成本地二维码
 *   3. 每 2 秒轮询 /api/login/qrcode/client/login 等 803（授权成功）
 *   4. Cookie 由 Rust 侧接收并持久化，随后 fetchProfile 拿资料
 * 全程不需要弹出网易云网页。QQ 音乐的扫码握手依赖 ptlogin 的 cookie 链，仍走窗口。
 */
const { qrPhase, qrImage, qrError, qrHint, stopQrLogin, runQrLogin } =
  useQrLogin()

// 扫码面板的状态一变（出码 / 已扫描 / 过期 / 出错），高度都会变，跟着重算连线
watch(qrPhase, () => {
  nextTick(() => remeasureFlow())
})

/** 当前扫码流程的取消句柄（换来源 / 关弹窗时 abort） */
let qrAbort: AbortController | null = null

/** 走进扫码流程（重新扫码 / 过期刷新也复用这里） */
const beginQrFlow = async (provider: MusicProvider): Promise<void> => {
  stopQrLogin()
  logging.value = true
  // 一拖上线就把连线画出来，右侧同时出二维码，视觉上「连上了正在等扫码」
  connectFlow(provider)
  const controller = new AbortController()
  qrAbort = controller
  try {
    const profile = await runQrLogin(controller.signal)
    if (!profile) {
      disconnectFlow()
      return
    }
    userStore.setProfile(profile)
    playerStore.stop()
    userStore.setActiveProvider(provider)
    qrPhase.value = 'idle'
    qrImage.value = ''
    connectFlow(provider)
    await activateProvider(provider)
  } catch (error) {
    if (!controller.signal.aborted) {
      qrPhase.value = 'error'
      qrError.value = error instanceof Error ? error.message : String(error)
    }
    disconnectFlow()
  } finally {
    if (qrAbort === controller) qrAbort = null
    logging.value = false
  }
}

/** 点击二维码区域刷新（过期 / 出错时） */
const refreshQr = (): void => {
  if (!logging.value) return
  void beginQrFlow(pendingProvider.value)
}

/** 连线：已登录直接切源，未登录则网易云走内嵌二维码、QQ 走登录窗口 */
const handleLogin = async (provider: MusicProvider): Promise<void> => {
  if (logging.value) return
  pendingProvider.value = provider
  if (provider === 'qq') {
    await handleWindowLogin(provider)
    return
  }
  await beginQrFlow(provider)
}

/** 打开对应平台登录窗口（QQ 音乐仍走窗口扫码），成功后保存用户信息并拉取歌单 */
const handleWindowLogin = async (provider: MusicProvider): Promise<void> => {
  if (logging.value) return
  logging.value = true
  try {
    const profile: NeteaseProfile = await loginWithProvider(provider)
    userStore.setProfile(profile)
    playerStore.stop()
    userStore.setActiveProvider(provider)
    connectFlow(provider)
    await activateProvider(provider)
  } catch (error) {
    console.log(`${provider} 登录取消或失败`, error)
    disconnectFlow()
  } finally {
    logging.value = false
  }
}

/** 退出当前连线账号：只清理这一方，另一方登录态与歌单保持 */
const handleLogout = async (): Promise<void> => {
  if (!userStore.isLoggedIn) return
  const provider = userStore.activeProvider
  disconnectFlow()
  playerStore.stop()
  userStore.clearProfile(provider)
  try {
    await logoutProvider(provider)
  } catch (error) {
    console.log('清除登录态失败', error)
  }

  const other: MusicProvider = provider === 'qq' ? 'netease' : 'qq'
  if (userStore.accounts[other].profile) {
    userStore.setActiveProvider(other)
    nextTick(() => connectFlow(other))
    await activateProvider(other)
  }
}
</script>

<!-- 子组件也复用 .provider-logo / .flow-port 等类，所以这里不做 scoped -->
<style lang="scss" src="./style.scss"></style>
