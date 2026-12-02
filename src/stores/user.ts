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

const emptyAccount = (): ProviderAccount => ({
  profile: null,
  playlists: []
})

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
    },
    setProfile(profile: NeteaseProfile): void {
      const account = this.accounts[profile.provider]
      if (!account) return
      account.profile = profile
      this.activeProvider = profile.provider
    },
    setPlaylists(playlists: NeteasePlaylist[], provider?: MusicProvider): void {
      const target = provider ?? this.activeProvider
      const account = this.accounts[target]
      if (!account) return
      account.playlists = playlists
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
    pick: ['activeProvider', 'accounts', 'settings'],
    storage: localStorage,
    /**
     * 旧版本存档里没有后来新增的字段（appearance / customBgPath…），
     * 而 pinia-plugin-persistedstate 会用存档整体覆盖 settings，
     * 这里在恢复后补一次默认值，避免出现 undefined 让界面花色。
     */
    afterHydrate: (ctx: PiniaPluginContext): void => {
      const settings = (ctx.store as unknown as { settings: Record<string, unknown> }).settings
      if (!settings.appearance) settings.appearance = 'dark'
      if (!settings.customBgKind) settings.customBgKind = 'image'
      if (!settings.customBgTone) settings.customBgTone = 'auto'
      if (typeof settings.customBgPath !== 'string') settings.customBgPath = ''
      if (typeof settings.theme !== 'number') settings.theme = 1
      if (typeof settings.lang !== 'string') settings.lang = 'zh'
    }
  }
})
