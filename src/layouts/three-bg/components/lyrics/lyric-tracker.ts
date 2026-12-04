import * as THREE from 'three'
import type { NeteaseLyricLine, NeteaseSong } from '@src/utils/netease'
import { getActiveLyric } from '@src/utils/provider'
import { LYRIC_FRAGMENT, PLANE_VERTEX } from './shaders'
import type { SceneLyricStyle } from './scene-styles'

export interface LyricMesh {
  mesh: THREE.Mesh
  material: THREE.ShaderMaterial
  texture: THREE.Texture
  /** 平面宽度（世界单位），用于左侧歌词列的宽度限制 */
  width: number
}

export interface LyricSyncOptions {
  bass: number
  beat: number
  is3d: boolean
  controllable: boolean
}

export interface LyricTracker {
  readonly group: THREE.Group
  readonly lines: NeteaseLyricLine[]
  load: (song: NeteaseSong, fallbackText: string) => Promise<void>
  clear: () => void
  setStyle: (style: SceneLyricStyle) => void
  sync: (time: number, dt: number, options: LyricSyncOptions) => void
  setTilt: (y: number, x: number) => void
  scrollBy: (lines: number) => void
  scheduleReturn: () => void
  cancelReturn: () => void
  hoveredIndex: (raycaster: THREE.Raycaster) => number
  lineAt: (index: number) => NeteaseLyricLine | null
  dispose: () => void
}

const LINE_HEIGHT = 1.2
/**
 * 左侧歌词列允许的最大平面宽度：歌词占据画面左半幅，
 * 超长句整体等比缩小，右缘停在画面中线附近，不压到右侧海报。
 */
const MAX_LINE_WIDTH = 13.4
const VISIBLE_RANGE = 5
const MAX_LINES = 200
/** 滚动最多偏移多少行 */
const MAX_SCROLL_LINES = 8
const SCROLL_RETURN_DELAY = 2400

const FONT_FAMILY = 'harmonyos, "Microsoft YaHei", "PingFang SC", sans-serif'

const makeTextTexture = (
  text: string
): { texture: THREE.Texture; aspect: number } => {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const maxWidth = 1500
  let fontSize = 72
  ctx.font = `600 ${fontSize}px ${FONT_FAMILY}`
  let width = ctx.measureText(text).width + 56
  if (width > maxWidth) {
    fontSize = Math.max(28, Math.floor((fontSize * maxWidth) / width))
    ctx.font = `600 ${fontSize}px ${FONT_FAMILY}`
    width = ctx.measureText(text).width + 56
  }
  const height = fontSize + 48
  canvas.width = Math.max(2, Math.ceil(width))
  canvas.height = Math.max(2, Math.ceil(height))
  ctx.font = `600 ${fontSize}px ${FONT_FAMILY}`
  ctx.fillStyle = '#ffffff'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 28, height / 2)
  const texture = new THREE.CanvasTexture(canvas)
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return { texture, aspect: canvas.width / canvas.height }
}

export const createLyricTracker = (): LyricTracker => {
  const group = new THREE.Group()
  /** 内层负责 3D 倾斜；外层始终朝向相机，保证 2D 模式完全平整 */
  const tilt = new THREE.Group()
  group.add(tilt)

  let lines: NeteaseLyricLine[] = []
  const meshes = new Map<number, LyricMesh>()
  let cursor = -1
  let activeIndex = -1
  let activeProgress = 0
  let spacing = 1.65
  let lineScale = 1
  let glowBase = 0.5
  const color = new THREE.Color('#f4fbff')
  let scrollOffset = 0
  let scrollReturning = false
  let scrollTimer: number | null = null

  const makeMesh = (index: number): LyricMesh => {
    const text = lines[index]?.text || '…'
    const { texture, aspect } = makeTextTexture(text)
    const geometry = new THREE.PlaneGeometry(LINE_HEIGHT * aspect, LINE_HEIGHT)
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: texture },
        uProgress: { value: 1 },
        uOpacity: { value: 0 },
        uActive: { value: 0 },
        uGlow: { value: glowBase },
        uColor: { value: color.clone() }
      },
      vertexShader: PLANE_VERTEX,
      fragmentShader: LYRIC_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.renderOrder = 2
    mesh.userData.lineIndex = index
    return { mesh, material, texture, width: LINE_HEIGHT * aspect }
  }

  const disposeMesh = (index: number): void => {
    const item = meshes.get(index)
    if (!item) return
    item.mesh.removeFromParent()
    item.mesh.geometry.dispose()
    item.material.dispose()
    item.texture.dispose()
    meshes.delete(index)
  }

  const clear = (): void => {
    for (const index of Array.from(meshes.keys())) disposeMesh(index)
    lines = []
    cursor = -1
    activeIndex = -1
    activeProgress = 0
    scrollOffset = 0
    scrollReturning = false
    cancelReturn()
  }

  const ensureMesh = (index: number): LyricMesh => {
    let item = meshes.get(index)
    if (!item) {
      item = makeMesh(index)
      meshes.set(index, item)
      tilt.add(item.mesh)
    }
    return item
  }

  const findActiveIndex = (time: number): number => {
    let lo = 0
    let hi = lines.length - 1
    let idx = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (lines[mid].time <= time) {
        idx = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    return idx
  }

  const computeProgress = (index: number, time: number): number => {
    if (index < 0) return 0
    const current = lines[index]
    const next = lines[index + 1]
    if (!next) return 0.5
    const span = Math.max(0.001, next.time - current.time)
    return Math.min(1, Math.max(0, (time - current.time) / span))
  }

  const layout = (options: LyricSyncOptions): void => {
    if (!lines.length) return
    const start = Math.max(0, Math.floor(cursor) - VISIBLE_RANGE)
    const end = Math.min(lines.length - 1, Math.ceil(cursor) + VISIBLE_RANGE)

    for (const index of Array.from(meshes.keys())) {
      if (index < start - 2 || index > end + 2) disposeMesh(index)
    }

    for (let index = start; index <= end; index++) {
      const item = ensureMesh(index)
      const offset = index - cursor
      const absOffset = Math.abs(offset)
      const isActive = index === activeIndex
      const flat = !options.is3d

      const z = flat ? 0 : -absOffset * 1.1
      let scale = lineScale * Math.max(0.55, 1 - absOffset * 0.055)
      const fit = Math.min(1, MAX_LINE_WIDTH / Math.max(0.001, item.width))
      scale *= fit
      const x = flat ? 0 : -MAX_LINE_WIDTH / 2 + (item.width * scale) / 2

      item.mesh.position.set(x, -offset * spacing, z)
      item.mesh.scale.set(scale, scale, 1)

      const uniform = item.material.uniforms
      const brightness = isActive ? 1 : Math.max(0.08, 0.52 - absOffset * 0.09)
      uniform.uActive.value = isActive ? 1 : 0
      uniform.uProgress.value = isActive ? activeProgress : 1
      uniform.uOpacity.value = brightness * (options.controllable ? 1 : 0.78)
      uniform.uGlow.value = glowBase + options.beat * 0.45
    }
  }

  const scheduleReturn = (): void => {
    if (scrollTimer !== null) clearTimeout(scrollTimer)
    scrollTimer = window.setTimeout(() => {
      scrollReturning = true
      scrollTimer = null
    }, SCROLL_RETURN_DELAY)
  }

  const cancelReturn = (): void => {
    if (scrollTimer !== null) {
      clearTimeout(scrollTimer)
      scrollTimer = null
    }
  }

  const sync = (time: number, dt: number, options: LyricSyncOptions): void => {
    if (!lines.length) return
    const idx = findActiveIndex(time)
    if (idx !== activeIndex) {
      activeIndex = idx
      activeProgress = computeProgress(idx, time)
    } else if (idx >= 0) {
      activeProgress = computeProgress(idx, time)
    }

    // 自动回弹：滚动停止一段时间后回到当前播放行
    if (scrollReturning) {
      scrollOffset *= 1 - Math.min(1, dt * 3.5)
      if (Math.abs(scrollOffset) < 0.02) {
        scrollOffset = 0
        scrollReturning = false
      }
    }

    const target = activeIndex + scrollOffset
    cursor += (target - cursor) * Math.min(1, dt * 12)
    layout(options)
  }

  const load = async (
    song: NeteaseSong,
    fallbackText: string
  ): Promise<void> => {
    clear()
    try {
      lines = await getActiveLyric(song)
    } catch {
      lines = []
    }
    if (lines.length > MAX_LINES) lines = lines.slice(0, MAX_LINES)
    if (!lines.length) lines = [{ time: 0, text: fallbackText }]
    cursor = activeIndex
  }

  const setStyle = (style: SceneLyricStyle): void => {
    spacing = style.spacing
    lineScale = style.scale
    glowBase = style.glow
    color.set(style.color)
    for (const item of meshes.values()) {
      ;(item.material.uniforms.uColor.value as THREE.Color).set(style.color)
      item.material.uniforms.uGlow.value = style.glow
    }
  }

  const setTilt = (y: number, x: number): void => {
    tilt.rotation.y = y
    tilt.rotation.x = x
  }

  const scrollBy = (delta: number): void => {
    scrollOffset = Math.min(
      MAX_SCROLL_LINES,
      Math.max(-MAX_SCROLL_LINES, scrollOffset + delta)
    )
    scrollReturning = false
    scheduleReturn()
  }

  const hoveredIndex = (raycaster: THREE.Raycaster): number => {
    const targets = Array.from(meshes.values()).map((item) => item.mesh)
    const hits = raycaster.intersectObjects(targets, false)
    const hit = hits[0]
    if (!hit) return -1
    const value = hit.object.userData.lineIndex
    return typeof value === 'number' ? value : -1
  }

  const lineAt = (index: number): NeteaseLyricLine | null =>
    index >= 0 && index < lines.length ? lines[index] : null

  const dispose = (): void => {
    clear()
    group.removeFromParent()
  }

  return {
    group,
    get lines() {
      return lines
    },
    load,
    clear,
    setStyle,
    sync,
    setTilt,
    scrollBy,
    scheduleReturn,
    cancelReturn,
    hoveredIndex,
    lineAt,
    dispose
  }
}
