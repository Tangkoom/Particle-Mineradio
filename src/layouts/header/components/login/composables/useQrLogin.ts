/**
 * 网易云扫码登录状态机
 *
 * 流程：
 *   1. beginQrLogin() 拿 unikey + 二维码内容
 *   2. createQrDataUrl() 把内容画成二维码图片（不依赖任何外链）
 *   3. 每 2 秒轮询，等 803（授权成功）；800 表示过期，自动换一张
 * 全程不需要弹出网页，Cookie 由 Rust 侧接收并持久化。
 */
import { computed, ref, type ComputedRef, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { createQrDataUrl } from '@src/utils/qrcode'
import {
  beginQrLogin,
  waitForQrLogin,
  type NeteaseProfile
} from '@src/utils/netease'

export type QrPhase =
  | 'idle'
  | 'loading'
  | 'waiting'
  | 'scanned'
  | 'expired'
  | 'error'

/** 二维码过期后自动换新的次数上限 */
const MAX_ATTEMPTS = 6

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

export function useQrLogin(): {
  qrPhase: Ref<QrPhase>
  qrImage: Ref<string>
  qrError: Ref<string>
  qrHint: ComputedRef<string>
  stopQrLogin: () => void
  runQrLogin: (signal: AbortSignal) => Promise<NeteaseProfile | null>
} {
  const { t } = useI18n({ useScope: 'global' })

  const qrPhase = ref<QrPhase>('idle')
  const qrImage = ref<string>('')
  const qrError = ref<string>('')
  /** 当前扫码流程的取消句柄；换来源 / 关弹窗时 abort */
  let qrAbort: AbortController | null = null
  /** 每次重新取码自增，用来丢弃上一轮轮询的回调 */
  let qrSeq = 0

  const qrHint = computed((): string => {
    switch (qrPhase.value) {
      case 'loading':
        return t('login.qrLoading')
      case 'waiting':
        return t('login.qrScanHint')
      case 'scanned':
        return t('login.qrScanned')
      case 'expired':
        return t('login.qrExpired')
      case 'error':
        return qrError.value || t('login.qrFailed')
      default:
        return ''
    }
  })

  /** 清掉二维码与轮询 */
  const stopQrLogin = (): void => {
    qrAbort?.abort()
    qrAbort = null
    qrSeq++
    qrImage.value = ''
    qrError.value = ''
    qrPhase.value = 'idle'
  }

  /** 取码 → 轮询 → 拿到资料；二维码过期自动换新码 */
  const runQrLogin = async (
    signal: AbortSignal
  ): Promise<NeteaseProfile | null> => {
    const seq = ++qrSeq
    const alive = (): boolean => !signal.aborted && seq === qrSeq

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (!alive()) return null
      qrPhase.value = 'loading'
      const { unikey, url } = await beginQrLogin()
      if (!alive()) return null
      qrImage.value = createQrDataUrl(url)
      // 开发期诊断：把当前轮询用的 key 暴露到 window，方便排查扫码无回调
      if (import.meta.env.DEV) {
        ;(window as unknown as Record<string, string>).__neteaseQrKey = unikey
      }
      qrPhase.value = 'waiting'

      const profile = await waitForQrLogin(unikey, {
        signal,
        onState: (state) => {
          if (!alive()) return
          qrPhase.value = state === 'scanned' ? 'scanned' : 'waiting'
        }
      })
      if (profile) return profile
      if (!alive()) return null
      // 800：二维码过期，换一张继续等
      qrPhase.value = 'expired'
      await wait(600)
    }
    throw new Error(t('login.qrTooManyExpired'))
  }

  return { qrPhase, qrImage, qrError, qrHint, stopQrLogin, runQrLogin }
}
