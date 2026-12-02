<template>
  <div
    ref="scrollRef"
    class="music-list-scroll h-full overflow-y-auto overscroll-contain"
    @scroll.passive="onScroll"
  >
    <div
      v-for="item in useStore.playlists"
      :key="item.id"
      class="item mt-3.5 flex items-center gap-2.5 p-2 rounded-[10px] bg-[var(--ui-chip)] border border-solid border-[var(--ui-line)] cursor-pointer transform transition-all duration-200"
      @click.stop="openMusicList(item)"
    >
      <div
        class="playlist-card group cursor-pointer rounded-xl box-border transition-all duration-200"
        :class="{
          'playlist-card-loading': loadingPlaylistId === item.id
        }"
        :title="item.name"
        @click.stop="onPlayPlaylist(item)"
      >
        <div
          class="relative w-9.5 h-9.5 aspect-square rounded-md overflow-hidden bg-[#1a1f29]"
        >
          <img
            v-if="item.coverImgUrl"
            :src="item.coverImgUrl"
            alt=""
            :class="{
              'playlist-card-loading': loadingPlaylistId === item.id
            }"
            class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            loading="lazy"
          />
          <div v-else class="w-full h-full flex items-center justify-center">
            <AudioLines color="rgba(255,255,255,0.6)" :size="22" />
          </div>
          <div
            class="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
          >
            <LoaderCircle
              v-if="loadingPlaylistId === item.id"
              color="currentColor"
              :size="22"
              class="animate-spin"
            />
            <Play v-else color="currentColor" :size="22" :fill="'white'" />
          </div>
        </div>
      </div>
      <div>
        <div class="text-[12px] text-[var(--ui-fg-soft)] truncate">
          {{ item.name }}
        </div>
        <div class="text-[10.5px] text-[var(--ui-fg-dim)]">
          {{ t('unit.tracks', { value: item.trackCount }) }}
        </div>
      </div>
    </div>
    <!-- 列表最底部：新建歌单 -->
    <div
      v-if="useStore.activeProvider === 'netease' && useStore.isLoggedIn"
      class="create-playlist mt-3.5 flex items-center gap-2.5 p-2 rounded-[10px] border border-dashed cursor-pointer transition-all duration-200"
      @click.stop="openCreate"
    >
      <div
        class="w-9.5 h-9.5 rounded-md flex items-center justify-center bg-[var(--ui-chip)] text-[var(--ui-fg-muted)] shrink-0"
      >
        <Plus :size="20" />
      </div>
      <div class="min-w-0">
        <div class="text-[12px] text-[var(--ui-fg-soft)] truncate">
          {{ t('playlist.create') }}
        </div>
        <div class="text-[10.5px] text-[var(--ui-fg-dim)] truncate">
          {{ t('playlist.createHint') }}
        </div>
      </div>
    </div>
  </div>

  <ComDialog
    v-model="isCreateOpen"
    width="380px"
    :title="t('playlist.createTitle')"
  >
    <template #content>
      <div class="px-5 pb-5 pt-2 flex flex-col gap-4">
        <input
          v-model="newName"
          maxlength="40"
          :placeholder="t('playlist.namePlaceholder')"
          class="w-full h-10 box-border rounded-lg bg-[var(--ui-field)] border border-[var(--ui-line)] px-3 text-[13px] text-[var(--ui-fg)] outline-none placeholder:text-[var(--ui-fg-dim)] focus:border-[var(--ui-fg-dim)] transition-colors"
          @keydown.enter.prevent="submitCreate"
        />
        <div class="flex items-center gap-2">
          <div
            v-for="opt in privacyOptions"
            :key="opt.value"
            class="flex-1 text-center p-[5px_8px] rounded-4xl border text-[11px] cursor-pointer transition-colors"
            :class="
              privacy === opt.value
                ? 'bg-[var(--ui-chip-active)] border-[var(--ui-line)] text-[var(--ui-fg)]'
                : 'bg-[var(--ui-chip)] border-transparent text-[var(--ui-fg-muted)]'
            "
            @click="privacy = opt.value"
          >
            {{ t(opt.label) }}
          </div>
        </div>
        <div v-if="createError" class="create-error text-[11px]">
          {{ createError }}
        </div>
        <div class="flex justify-end gap-2">
          <div
            class="px-4 h-8 flex items-center rounded-lg text-[12px] text-[var(--ui-fg-muted)] cursor-pointer hover:bg-[var(--ui-hover)] transition-colors"
            @click="isCreateOpen = false"
          >
            {{ t('playlist.cancel') }}
          </div>
          <div
            class="px-4 h-8 flex items-center rounded-lg text-[12px] font-500 cursor-pointer transition-opacity"
            :class="
              canCreate
                ? 'bg-[var(--ui-fg)] text-[var(--ui-window-bg)] hover:opacity-90'
                : 'bg-[var(--ui-chip)] text-[var(--ui-fg-dim)] pointer-events-none'
            "
            @click="submitCreate"
          >
            {{ creating ? t('playlist.creating') : t('playlist.confirm') }}
          </div>
        </div>
      </div>
    </template>
  </ComDialog>
</template>

<script setup lang="ts">
import { useUserStore } from '@src/stores/user'
import { usePlayerStore } from '@src/stores/player'
import { createPlaylist, type NeteasePlaylist } from '@src/utils/netease'
import { getActivePlaylistSongs, getActiveUserPlaylists } from '@src/utils/provider'
import { AudioLines, Play, LoaderCircle, Plus } from '@lucide/vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n({ useScope: 'global' })

const emits = defineEmits<{
  (e: 'open-music-list', playlist: NeteasePlaylist): void
  (e: 'at-bottom', value: boolean): void
}>()

const useStore = useUserStore()
const playerStore = usePlayerStore()

const scrollRef = ref<HTMLElement | null>(null)
const loadingPlaylistId = ref<number | null>(null)

/** 新建歌单弹窗 */
const isCreateOpen = ref<boolean>(false)
const newName = ref<string>('')
const privacy = ref<number>(0)
const creating = ref<boolean>(false)
const createError = ref<string>('')

const privacyOptions = [
  { value: 0, label: 'playlist.privacyPublic' },
  { value: 10, label: 'playlist.privacyPrivate' }
]

const canCreate = computed(
  () => newName.value.trim().length > 0 && !creating.value
)

const onScroll = (): void => {
  const el = scrollRef.value
  if (!el) return
  emits('at-bottom', el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
}

/** 点击封面：直接播放整个歌单 */
const onPlayPlaylist = async (playlist: NeteasePlaylist): Promise<void> => {
  if (loadingPlaylistId.value !== null) return
  loadingPlaylistId.value = playlist.id
  try {
    const songs = await getActivePlaylistSongs(playlist)
    if (!songs.length) {
      playerStore.error = `歌单「${playlist.name}」暂无可播放歌曲`
      return
    }
    await playerStore.playPlaylist(songs, 0)
  } catch (error) {
    playerStore.error = error instanceof Error ? error.message : '加载歌单失败'
  } finally {
    loadingPlaylistId.value = null
  }
}

/** 点击歌单条目：通知父级切换到音乐列表视图 */
const openMusicList = (playlist: NeteasePlaylist): void => {
  emits('open-music-list', playlist)
}

/** 每次打开「我的歌单」都拉一次服务端列表，校正收藏后的歌曲数 */
const refreshPlaylists = async (): Promise<void> => {
  const uid = useStore.profile?.userId
  if (!uid || useStore.activeProvider !== 'netease') return
  try {
    const playlists = await getActiveUserPlaylists(uid)
    useStore.setPlaylists(playlists)
  } catch {
    // 拉取失败时沿用本地缓存
  }
}

/** 打开新建歌单弹窗（每次都清空上次输入） */
const openCreate = (): void => {
  newName.value = ''
  privacy.value = 0
  createError.value = ''
  isCreateOpen.value = true
}

/** 创建歌单 → 刷新列表，让新歌单立即出现在「我的歌单」里 */
const submitCreate = async (): Promise<void> => {
  const name = newName.value.trim()
  if (!name) {
    createError.value = t('playlist.emptyName')
    return
  }
  if (creating.value) return
  creating.value = true
  createError.value = ''
  try {
    const id = await createPlaylist(name, privacy.value === 10 ? 10 : 0)
    // 先用接口返回的 ID 插到列表顶部，拉取失败也能看到新歌单
    if (id) {
      const created: NeteasePlaylist = {
        provider: 'netease',
        id,
        name,
        coverImgUrl: '',
        trackCount: 0,
        playCount: 0,
        specialType: 0
      }
      useStore.setPlaylists([created, ...useStore.playlists])
    }
    isCreateOpen.value = false
    await refreshPlaylists()
  } catch (error) {
    createError.value =
      error instanceof Error ? error.message : t('playlist.createFailed')
  } finally {
    creating.value = false
  }
}

onMounted(() => {
  onScroll()
  void refreshPlaylists()
})
</script>

<style scoped lang="scss">
.item {
  &:hover {
    background: var(--ui-hover);
  }
}

/* 新建歌单入口：虚线描边 + 轻 hover，颜色跟随主题明暗 */
.create-playlist {
  border-color: color-mix(in srgb, var(--ui-fg) 18%, transparent);

  &:hover {
    background: var(--ui-hover);
    border-color: color-mix(in srgb, var(--ui-fg) 34%, transparent);
  }
}

/* 错误提示：深色主题用浅红，浅色主题换成更深的红保证对比 */
.create-error {
  color: #ff8a8a;
}

:global(html[data-ui-tone='light'] .create-error) {
  color: #c62828;
}
</style>
