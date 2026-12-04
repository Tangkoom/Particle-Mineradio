import { defineStore } from 'pinia'
import type { PiniaPluginContext } from 'pinia'
import type { Appearance } from '@src/utils/ui-tone'
import type {
  MusicProvider,
  NeteasePlaylist,
  NeteaseProfile
} from '@src/utils/netease'

interface ProviderAccount {
  profile: NeteaseProfile | null
  playlists: NeteasePlaylist[]
}

/**
 * 登录面板里的「连线」：拖到右侧接入口的那条线连到了哪个来源。
 * 和登录资料一起落盘，刷新 / 重开窗口后还能恢复成原来的连接。
 */
export interface LoginConnection {
  provider: MusicProvider | null
}

const emptyAccount = (): ProviderAccount => ({
  profile: null,
  playlists: []
})

const emptyConnection = (): LoginConnection => ({ provider: null })

/** persist 插件在运行时挂上的立即落盘方法，类型声明里没有 */
type PersistCapable = { $persist?: () => void }

/** 立刻把当前登录态写进 localStorage，避免刚登录就刷新时丢掉刚拿到的资料 */
const flushPersistence = (store: unknown): void => {
  ;(store as PersistCapable).$persist?.()
}

/** 自定义背景的类型：用户在选择文件时明确指定 */
export type CustomBgKind = 'image' | 'video'

/** 字体对比策略：auto 按背景亮度自动切换，其余为手动指定 */
export type CustomBgTone = 'auto' | 'light' | 'dark'

export const useUserStore = defineStore('user', {
  state: () => ({
    borderRadius: '15px' as string,
    activeProvider: 'netease' as MusicProvider,
    accounts: {
      netease: emptyAccount(),
      qq: emptyAccount()
    } as Record<MusicProvider, ProviderAccount>,
    /** 当前连线（登录面板里的连接线），和登录资料一起持久化 */
    connection: emptyConnection(),
    settings: {
      theme: 1 as number,
      exitAction: 0 as number,
      lang: 'zh' as string,
      /** 自定义背景：只记录原文件绝对路径，不复制进程序目录 */
      customBgPath: '' as string,
      customBgKind: 'image' as CustomBgKind,
      /** 界面字体与背景的对比策略 */
      customBgTone: 'auto' as CustomBgTone,
      /** 整体界面配色：dark 纯黑 / light 纯白 / auto 跟随背景 */
      appearance: 'dark' as Appearance
    },
    /** 歌单数据版本号：收藏/取消收藏后自增，列表据此刷新 */
    playlistVersion: 0 as number,
    /** 最近一次发生歌曲变化的歌单 ID，避免无关歌单跟着刷新 */
    playlistChangedId: 0 as number
  }),
  getters: {
    profile: (state): NeteaseProfile | null =>
      state.accounts[state.activeProvider]?.profile ?? null,
    playlists: (state): NeteasePlaylist[] =>
      state.accounts[state.activeProvider]?.playlists ?? [],
    isLoggedIn(): boolean {
      return this.profile !== null
    },
    accountFor: (state) => {
      return (provider: MusicProvider): ProviderAccount =>
        state.accounts[provider] ?? emptyAccount()
    }
  },
  actions: {
    setActiveProvider(provider: MusicProvider): void {
      this.activeProvider = provider
      flushPersistence(this)
    },
    /** 记录连线目标（null 表示断开连线） */
    setConnection(provider: MusicProvider | null): void {
      if (!this.connection) this.connection = emptyConnection()
      this.connection.provider = provider ?? null
      flushPersistence(this)
    },
    setProfile(profile: NeteaseProfile): void {
      const account = this.accounts[profile.provider]
      if (!account) return
      account.profile = profile
      this.activeProvider = profile.provider
      flushPersistence(this)
    },
    setPlaylists(playlists: NeteasePlaylist[], provider?: MusicProvider): void {
      const target = provider ?? this.activeProvider
      const account = this.accounts[target]
      if (!account) return
      account.playlists = playlists
      flushPersistence(this)
    },
    /**
     * 歌单内歌曲发生变化（收藏 / 取消收藏）：
     * 记录变更的歌单并自增版本号，正在查看该歌单的列表会重新拉取。
     */
    markPlaylistChanged(playlistId: number): void {
      this.playlistChangedId = playlistId
      this.playlistVersion++
    },
    /**
     * 收藏 / 取消收藏后同步歌单歌曲数：
     * 先本地 ±1 让「我的歌单」立即变化，调用方随后再拉一次服务端数据校正。
     */
    updatePlaylistTrackCount(playlistId: number, delta: number): void {
      const account = this.accounts[this.activeProvider]
      const target = account?.playlists.find((item) => item.id === playlistId)
      if (target) {
        target.trackCount = Math.max(0, (target.trackCount ?? 0) + delta)
      }
    },
    clearProfile(provider?: MusicProvider): void {
      const target = provider ?? this.activeProvider
      const account = this.accounts[target]
      if (!account) return
      account.profile = null
      account.playlists = []
      // 退出的是当前连线的那一方，连线也一起断掉，别留一条指向空账号的线
      if (this.connection.provider === target) {
        this.connection.provider = null
      }
      flushPersistence(this)
    },
    logout(): void {
      this.clearProfile()
    },
    /**
     * 应用自定义背景：只写入路径与类型，磁盘上的原文件保持原地不动。
     * 路径为空表示清除，下次切回内置主题时不再尝试加载。
     */
    setCustomBackground(payload: {
      path: string
      kind: CustomBgKind
      tone?: CustomBgTone
    }): void {
      this.settings.customBgPath = payload.path
      this.settings.customBgKind = payload.kind
      if (payload.tone) this.settings.customBgTone = payload.tone
    },
    clearCustomBackground(): void {
      this.settings.customBgPath = ''
    },
    setAppearance(value: Appearance): void {
      this.settings.appearance = value
    }
  },
  persist: {
    pick: ['activeProvider', 'accounts', 'settings', 'connection'],
    storage: localStorage,
    /**
     * 旧版本存档里没有后来新增的字段（appearance / customBgPath / connection…），
     * 而 pinia-plugin-persistedstate 会用存档整体覆盖 state，
     * 这里在恢复后补一次默认值，避免出现 undefined 让界面花色、连线丢失。
     */
    afterHydrate: (ctx: PiniaPluginContext): void => {
      const store = ctx.store as unknown as {
        activeProvider?: MusicProvider
        accounts?: Partial<Record<MusicProvider, ProviderAccount>>
        connection?: LoginConnection
        settings?: Record<string, unknown>
      }

      // 登录资料：缺哪一方补哪一方，别让旧存档把 accounts 整个覆盖成 undefined
      if (!store.accounts) store.accounts = {}
      if (!store.accounts.netease) store.accounts.netease = emptyAccount()
      if (!store.accounts.qq) store.accounts.qq = emptyAccount()

      if (store.activeProvider !== 'netease' && store.activeProvider !== 'qq') {
        store.activeProvider = 'netease'
      }

      const settings = (store.settings ??= {})
      if (!settings.appearance) settings.appearance = 'dark'
      if (!settings.customBgKind) settings.customBgKind = 'image'
      if (!settings.customBgTone) settings.customBgTone = 'auto'
      if (typeof settings.customBgPath !== 'string') settings.customBgPath = ''
      if (typeof settings.theme !== 'number') settings.theme = 1
      if (typeof settings.lang !== 'string') settings.lang = 'zh'

      // 连线：旧存档没有就按「当前来源已登录」补一条；账号已清空的连线直接丢掉
      const linked = store.connection?.provider
      if (linked !== 'netease' && linked !== 'qq') {
        const active = store.activeProvider as MusicProvider
        store.connection = {
          provider: store.accounts[active]?.profile ? active : null
        }
      } else if (!store.accounts[linked]?.profile) {
        store.connection = emptyConnection()
      }

      // 上面补的默认值要立刻写回，否则插件是在 hydrate 之后才订阅变更，这次修复不会落盘
      flushPersistence(ctx.store)
    }
  }
})
