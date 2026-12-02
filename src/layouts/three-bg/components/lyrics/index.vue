<template>
  <div
    ref="containerRef"
    class="lyrics-stage"
    @wheel.prevent="onWheel"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @pointerleave="onPointerLeave"
  >
    <Transition name="lyrics-hint">
      <div v-if="showHint" class="lyrics-hint">{{ t('lyrics.hint') }}</div>
    </Transition>

    <!-- 唱片下方的播放控制 -->
    <div
      ref="controlsRef"
      class="lyrics-controls"
      @pointerdown.stop
      @pointerup.stop
      @click.stop
      @wheel.stop
    >
      <div class="lyrics-ctrl" @click="playerStore.cyclePlayOrder()">
        <Repeat v-if="playerStore.playOrder === 'repeat'" :size="17" />
        <Repeat1 v-else-if="playerStore.playOrder === 'repeat1'" :size="17" />
        <Shuffle v-else :size="17" />
      </div>
      <div class="lyrics-ctrl" @click="playerStore.playPrev()">
        <SkipBack :size="17" />
      </div>
      <div
        class="lyrics-ctrl lyrics-ctrl-main"
        @click="playerStore.togglePlay()"
      >
        <LoaderCircle
          v-if="playerStore.loading"
          :size="18"
          class="animate-spin"
        />
        <Pause v-else-if="playerStore.isPlaying" :size="18" />
        <Play v-else :size="18" />
      </div>
      <div class="lyrics-ctrl" @click="playerStore.playNext()">
        <SkipForward :size="17" />
      </div>
      <div
        class="lyrics-ctrl"
        :class="{ active: is3d }"
        :title="t('lyrics.mode3d')"
        @click="is3d = !is3d"
      >
        <Box :size="16" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import lyricParticlesUrl from '@src/assets/lyric-particles.bin?url'
import { onBeforeUnmount, onMounted } from 'vue'
import * as THREE from 'three'
import {
  Box,
  LoaderCircle,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward
} from '@lucide/vue'
import { backgroundFrameDue, isBackgroundPaused } from '@src/utils/bg-pause'
import { usePlayerStore } from '@src/stores/player'
import type { NeteaseLyricLine, NeteaseSong } from '@src/utils/netease'
import { getActiveLyric } from '@src/utils/provider'
import { useI18n } from 'vue-i18n'

const { t } = useI18n({ useScope: 'global' })

const containerRef = useTemplateRef<HTMLElement>('containerRef')

const props = withDefaults(
  defineProps<{
    /** 当前背景主题：歌词按场景选择位置、颜色、粒子等 */
    theme?: number
    /** 沉浸模式：视角跟随鼠标，歌词保持全亮 */
    controllable?: boolean
  }>(),
  { theme: 0, controllable: false }
)

const playerStore = usePlayerStore()

/* ------------------------------ 场景定制 ------------------------------ */

interface SceneLyricStyle {
  /** 歌词组中心位置 */
  y: number
  z: number
  /** 行距 / 整体缩放 */
  spacing: number
  scale: number
  /** 倾斜角 */
  tiltX: number
  tiltY: number
  /** 歌词颜色与辉光强度 */
  color: string
  glow: number
  /** 粒子颜色与基础不透明度 */
  particleA: string
  particleB: string
  particleOpacity: number
}

/**
 * 每个背景场景一套歌词参数：
 * - lines：画面中央偏低，常规舞台
 * - music-line：抬到频谱环上方
 * - weather：更高更远，像飘在云层里
 * - video：压到画面下三分之一，给视频主体留空间
 * - skull：靠近镜头、略带倾斜，和骷髅同处一个景深
 * - custom：中性位置
 */
const SCENE_STYLES: Record<number, SceneLyricStyle> = {
  0: {
    y: 2.2,
    z: 0.5,
    spacing: 1.7,
    scale: 1,
    tiltX: -0.04,
    tiltY: 0,
    color: '#f4fbff',
    glow: 0.5,
    particleA: '#4fb8ff',
    particleB: '#ffcf7a',
    particleOpacity: 0.42
  },
  1: {
    y: 4.0,
    z: 0.5,
    spacing: 1.55,
    scale: 1.02,
    tiltX: -0.05,
    tiltY: 0,
    color: '#ffffff',
    glow: 0.55,
    particleA: '#7fe8ff',
    particleB: '#ffd7a8',
    particleOpacity: 0.45
  },
  2: {
    y: 3.4,
    z: -0.5,
    spacing: 1.7,
    scale: 1,
    tiltX: -0.03,
    tiltY: 0.02,
    color: '#eaf7ff',
    glow: 0.35,
    particleA: '#9fe6ff',
    particleB: '#cfe8ff',
    particleOpacity: 0.3
  },
  3: {
    y: 1.15,
    z: 1.5,
    spacing: 1.55,
    scale: 0.95,
    tiltX: -0.02,
    tiltY: 0,
    color: '#ffffff',
    glow: 0.78,
    particleA: '#ffd9a1',
    particleB: '#fff4da',
    particleOpacity: 0.22
  },
  4: {
    y: 2.7,
    z: 1.5,
    spacing: 1.55,
    scale: 1,
    tiltX: -0.06,
    tiltY: -0.03,
    color: '#dfeaff',
    glow: 0.58,
    particleA: '#7fa8ff',
    particleB: '#b9d4ff',
    particleOpacity: 0.38
  },
  5: {
    y: 2.1,
    z: 0.5,
    spacing: 1.65,
    scale: 1,
    tiltX: -0.03,
    tiltY: 0,
    color: '#ffffff',
    glow: 0.6,
    particleA: '#ffd9a1',
    particleB: '#9fe6ff',
    particleOpacity: 0.32
  }
}

const sceneStyle = computed(
  () => SCENE_STYLES[props.theme] ?? SCENE_STYLES[5]
)

/* ------------------------------ 场景常量 ------------------------------ */

const CAMERA_POSITION = new THREE.Vector3(0, 3.1, 16)
const CAMERA_LOOK_AT = new THREE.Vector3(0, 2.5, 0)
const LINE_HEIGHT = 1.2
/** 左侧歌词列允许的最大平面宽度，超长句整体等比缩小，避免压到右侧唱片 */
const MAX_LINE_WIDTH = 9.2
const LYRIC_VISIBLE_RANGE = 5
const LYRIC_MAX_LINES = 200
/** 滚动最多偏移多少行 */
const MAX_SCROLL_LINES = 8

/* ------------------------------ 运行时状态 ------------------------------ */

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene
let camera: THREE.PerspectiveCamera
let stage: THREE.Group
let particlePoints: THREE.Points | null = null
let particleGeometry: THREE.BufferGeometry | null = null
let particleMaterial: THREE.ShaderMaterial | null = null

/** 右侧黑胶唱片 */
let discTilt: THREE.Group | null = null
let discSpin: THREE.Group | null = null
let discTexture: THREE.CanvasTexture | null = null
let discCanvas: HTMLCanvasElement | null = null
let discCtx: CanvasRenderingContext2D | null = null
let discCoverUrl = ''
let discCoverToken = 0

const DISC_RADIUS = 2.9
const DISC_TEXTURE_SIZE = 1024
const DISC_SEGMENTS = 96

const lyricGroup = new THREE.Group()
/** 内层负责 3D 倾斜；外层始终朝向相机，保证 2D 模式完全平整 */
const lyricTilt = new THREE.Group()
lyricGroup.add(lyricTilt)
let lyricLines: NeteaseLyricLine[] = []
const lyricMeshes = new Map<number, LyricMesh>()
let cursor = -1
let activeIndex = -1
let activeProgress = 0
let hoverIndex = -1
let lastSongKey = ''
let lastFrameTime = 0
let elapsed = 0
let rafId: number | null = null
let resizeObserver: ResizeObserver | null = null
let destroyed = false

/** 当前场景参数（切换主题时更新） */
let spacing = 1.65
let lineScale = 1
let glowBase = 0.5
let particleBaseOpacity = 0.35
const lyricColor = new THREE.Color('#f4fbff')

/** 2D / 3D 歌词切换：进入默认 2D，点按钮后过渡到倾斜 3D */
const is3d = ref(false)
const controlsRef = ref<HTMLElement | null>(null)
let lyricTiltY = 0
let lyricTiltX = 0

/** 手动滚动（单位：行） */
let scrollOffset = 0
let scrollReturning = false
let scrollTimer: number | null = null
const SCROLL_RETURN_DELAY = 2400

/** 拖拽状态 */
let dragging = false
let dragPointerId = -1
let dragStartY = 0
let dragStartOffset = 0
let dragMoved = 0

/** 全局明暗：背景态稍微压暗，沉浸态全亮 */
let globalOpacity = 0.6
/** 鼠标视差 */
let pointerX = 0
let pointerY = 0
let parallaxX = 0
let parallaxY = 0

const raycaster = new THREE.Raycaster()
const pointerNdc = new THREE.Vector2()
let lastHoverAt = 0

/** 操作提示：首次进入显示几秒，之后任意交互即隐藏 */
const showHint = ref(true)
let hintTimer: number | null = null
const dismissHint = (): void => {
  showHint.value = false
  if (hintTimer !== null) {
    clearTimeout(hintTimer)
    hintTimer = null
  }
}

/** 音频分析 */
let analyser: AnalyserNode | null = null
let freqData: Uint8Array | null = null
let bass = 0
let beat = 0
let lastBass = 0
let lastBeatAt = 0
let pseudoPhase = 0

interface LyricMesh {
  mesh: THREE.Mesh
  material: THREE.ShaderMaterial
  texture: THREE.Texture
  /** 平面宽度（世界单位），用于左侧歌词列的宽度限制 */
  width: number
}

/* ------------------------------ 着色器 ------------------------------ */

const PARTICLE_VERTEX = /* glsl */ `
  attribute float kind;
  attribute float seed;
  uniform float uTime;
  uniform float uPixel;
  uniform float uBass;
  uniform float uBeat;
  varying float vKind;
  varying float vSeed;
  varying float vGlow;

  void main() {
    vec3 pos = position;
    float k = kind;
    float span = 40.0;
    float drift = k < 0.5 ? 0.16 : (k < 1.5 ? 1.0 : 0.42);
    float speed = 0.55 + seed * 1.45;
    pos.x = mod(pos.x + span * 0.5 + uTime * speed * drift, span) - span * 0.5;

    if (k > 0.5 && k < 1.5) {
      pos.y += sin(uTime * (0.32 + seed * 0.5) + pos.x * 0.17 + seed * 6.283) * 0.26;
      pos.z += sin(uTime * 0.42 + seed * 6.283) * 0.5;
    } else if (k > 1.5) {
      pos.y += mod(uTime * (0.45 + seed * 0.75) + seed * 9.0, 9.0);
      pos.x += sin(uTime * 0.55 + seed * 6.283) * 0.35;
    } else {
      pos.y += sin(uTime * 0.15 + seed * 6.283) * 0.42;
      pos.x += sin(uTime * 0.11 + seed * 3.0) * 0.32;
    }

    vKind = k;
    vSeed = seed;
    vGlow = 0.42 + 0.58 * sin(uTime * (0.55 + seed * 1.15) + seed * 18.0);

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(0.8, -mv.z);
    float size = mix(0.075, 0.16, seed) * (k > 1.5 ? 1.7 : (k > 0.5 ? 1.12 : 0.95));
    gl_PointSize = clamp(
      size * uPixel * (240.0 / dist) * (1.0 + uBass * 0.55 + uBeat * 0.3),
      1.0,
      12.0
    );
    gl_Position = projectionMatrix * mv;
  }
`

const PARTICLE_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  uniform float uBeat;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying float vKind;
  varying float vSeed;
  varying float vGlow;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p);
    if (d > 0.5) discard;
    float a = 1.0 - smoothstep(0.0, 0.5, d);
    a *= a;
    vec3 col = mix(uColorA, uColorB, clamp(vSeed * 0.75 + vGlow * 0.25, 0.0, 1.0));
    if (vKind > 1.5) {
      col = mix(col, vec3(1.0, 0.97, 0.88), 0.55);
    }
    // 环境尘埃压暗，让视线集中在歌词带附近
    float dust = vKind < 0.5 ? 0.45 : 1.0;
    float alpha = a * uOpacity * dust * (0.45 + vGlow * 0.65);
    gl_FragColor = vec4(col * (0.6 + vGlow * 0.65 + uBeat * 0.4), alpha);
  }
`

const LYRIC_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const LYRIC_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uProgress;
  uniform float uOpacity;
  uniform float uActive;
  uniform float uGlow;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.02) discard;
    // 卡拉 OK：已唱过的部分（x < progress）点亮
    float lit = 1.0 - smoothstep(uProgress - 0.06, uProgress + 0.06, vUv.x);
    float base = mix(0.5, 1.0, lit);
    vec3 col = uColor * base * mix(0.5, 1.0, uActive);
    col += uColor * uActive * lit * uGlow * 0.45;
    gl_FragColor = vec4(col, tex.a * uOpacity);
  }
`

/* ------------------------------ 资源加载 ------------------------------ */

const binUrlCandidates = (): string[] => {
  const primary = lyricParticlesUrl
  const list = [primary, primary.split('?')[0]]
  return list.filter((url, index) => !!url && list.indexOf(url) === index)
}

const fetchParticleData = async (): Promise<Float32Array | null> => {
  for (const url of binUrlCandidates()) {
    try {
      if (typeof fetch !== 'function') return null
      const response = await fetch(url, { cache: 'reload' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const buffer = await response.arrayBuffer()
      if (buffer.byteLength < 20 || buffer.byteLength % 20 !== 0) {
        throw new Error('点云格式非法（长度不是 20 字节的整数倍）')
      }
      return new Float32Array(buffer)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[Lyrics] 粒子资源加载失败 ${url}: ${message}`)
    }
  }
  return null
}

const buildFallbackPoints = (count = 14000): Float32Array => {
  const data = new Float32Array(count * 5)
  for (let i = 0; i < count; i++) {
    const lane = Math.floor(Math.random() * 7)
    data[i * 5] = (Math.random() - 0.5) * 40
    data[i * 5 + 1] = 2.4 + (lane - 3) * 0.42 + (Math.random() - 0.5) * 0.5
    data[i * 5 + 2] = (Math.random() - 0.5) * 7
    data[i * 5 + 3] = i % 9 === 0 ? 2 : i % 4 === 0 ? 0 : 1
    data[i * 5 + 4] = Math.random()
  }
  return data
}

const buildParticleGeometry = (points: Float32Array): THREE.BufferGeometry => {
  const count = Math.floor(points.length / 5)
  const positions = new Float32Array(count * 3)
  const kinds = new Float32Array(count)
  const seeds = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    positions[i * 3] = points[i * 5]
    positions[i * 3 + 1] = points[i * 5 + 1]
    positions[i * 3 + 2] = points[i * 5 + 2]
    kinds[i] = points[i * 5 + 3]
    seeds[i] = points[i * 5 + 4]
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('kind', new THREE.BufferAttribute(kinds, 1))
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1))
  return geometry
}

/* ------------------------------ 右侧黑胶 ------------------------------ */

/** 画唱片：黑胶纹理 + 中间贴歌曲封面；cover 为空时画占位 */
const drawDisc = (cover: HTMLImageElement | null): void => {
  const canvas = discCanvas
  const ctx = discCtx
  if (!canvas || !ctx) return
  const size = DISC_TEXTURE_SIZE
  const c = size / 2
  const radius = size * 0.48
  ctx.clearRect(0, 0, size, size)

  // 盘体
  const base = ctx.createRadialGradient(c, c, radius * 0.3, c, c, radius)
  base.addColorStop(0, '#181b22')
  base.addColorStop(0.75, '#0b0d12')
  base.addColorStop(1, '#05070a')
  ctx.beginPath()
  ctx.arc(c, c, radius, 0, Math.PI * 2)
  ctx.fillStyle = base
  ctx.fill()

  // 细密音轨
  for (let i = 0; i < 72; i++) {
    const r = radius * (0.44 + (i / 72) * 0.55)
    ctx.beginPath()
    ctx.arc(c, c, r, 0, Math.PI * 2)
    ctx.strokeStyle = `rgba(255,255,255,${0.018 + (i % 5) * 0.006})`
    ctx.lineWidth = i % 7 === 0 ? 2 : 1
    ctx.stroke()
  }

  // 斜向反光
  const sheen = ctx.createLinearGradient(0, 0, size, size)
  sheen.addColorStop(0, 'rgba(255,255,255,0)')
  sheen.addColorStop(0.42, 'rgba(255,255,255,0.045)')
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.09)')
  sheen.addColorStop(0.58, 'rgba(255,255,255,0.035)')
  sheen.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.save()
  ctx.beginPath()
  ctx.arc(c, c, radius, 0, Math.PI * 2)
  ctx.clip()
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, size, size)
  ctx.restore()

  // 中间标签：歌曲封面
  const labelR = radius * 0.4
  ctx.save()
  ctx.beginPath()
  ctx.arc(c, c, labelR, 0, Math.PI * 2)
  ctx.clip()
  if (cover) {
    const side = Math.min(cover.width, cover.height)
    const sx = (cover.width - side) / 2
    const sy = (cover.height - side) / 2
    ctx.drawImage(
      cover,
      sx,
      sy,
      side,
      side,
      c - labelR,
      c - labelR,
      labelR * 2,
      labelR * 2
    )
  } else {
    const label = ctx.createLinearGradient(
      c - labelR,
      c - labelR,
      c + labelR,
      c + labelR
    )
    label.addColorStop(0, '#1c2733')
    label.addColorStop(1, '#0d141b')
    ctx.fillStyle = label
    ctx.fillRect(c - labelR, c - labelR, labelR * 2, labelR * 2)
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.font = `500 ${Math.round(labelR * 0.55)}px harmonyos, "Microsoft YaHei", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('♪', c, c + 2)
  }
  ctx.restore()

  // 标签环 + 中心孔
  ctx.beginPath()
  ctx.arc(c, c, labelR, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(c, c, radius * 0.025, 0, Math.PI * 2)
  ctx.fillStyle = '#05070a'
  ctx.fill()
  ctx.beginPath()
  ctx.arc(c, c, radius * 0.045, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'
  ctx.lineWidth = 2
  ctx.stroke()

  // 最外圈细高光，让盘面边缘更立体
  ctx.beginPath()
  ctx.arc(c, c, radius - 2, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(255,255,255,0.08)'
  ctx.lineWidth = 4
  ctx.stroke()

  if (discTexture) discTexture.needsUpdate = true
}

/** 换歌时异步载入封面；封面 CDN 允许跨域，可以直接画进 canvas */
const updateDiscCover = (song: NeteaseSong | null): void => {
  const url = song?.coverUrl ?? ''
  if (url === discCoverUrl) return
  discCoverUrl = url
  const token = ++discCoverToken
  drawDisc(null)
  if (!url) return
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.onload = (): void => {
    if (token !== discCoverToken) return
    drawDisc(image)
  }
  image.onerror = (): void => {
    if (token !== discCoverToken) return
    drawDisc(null)
  }
  image.src = url
}

/** 右侧黑胶：薄圆柱盘体 + 贴图正面；外层倾斜，内层负责旋转 */
const buildDisc = (): void => {
  discCanvas = document.createElement('canvas')
  discCanvas.width = DISC_TEXTURE_SIZE
  discCanvas.height = DISC_TEXTURE_SIZE
  discCtx = discCanvas.getContext('2d')
  discTexture = new THREE.CanvasTexture(discCanvas)
  discTexture.colorSpace = THREE.SRGBColorSpace
  discTexture.minFilter = THREE.LinearFilter
  discTexture.magFilter = THREE.LinearFilter
  drawDisc(null)

  const face = new THREE.Mesh(
    new THREE.CircleGeometry(DISC_RADIUS, DISC_SEGMENTS),
    new THREE.MeshBasicMaterial({
      map: discTexture,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  )
  face.position.z = 0.06
  face.renderOrder = 2

  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(
      DISC_RADIUS,
      DISC_RADIUS,
      0.1,
      DISC_SEGMENTS,
      1
    ),
    new THREE.MeshBasicMaterial({ color: 0x07090d })
  )
  rim.rotation.x = Math.PI / 2

  discSpin = new THREE.Group()
  discSpin.add(rim, face)
  discTilt = new THREE.Group()
  discTilt.add(discSpin)
  discTilt.rotation.y = -0.32
  discTilt.rotation.x = 0.04
  stage.add(discTilt)
}

/* ------------------------------ 歌词贴图 / mesh ------------------------------ */

const makeTextTexture = (
  text: string
): { texture: THREE.Texture; aspect: number } => {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const fontFamily =
    'harmonyos, "Microsoft YaHei", "PingFang SC", sans-serif'
  const maxWidth = 1500
  let fontSize = 72
  ctx.font = `600 ${fontSize}px ${fontFamily}`
  let width = ctx.measureText(text).width + 56
  if (width > maxWidth) {
    fontSize = Math.max(28, Math.floor((fontSize * maxWidth) / width))
    ctx.font = `600 ${fontSize}px ${fontFamily}`
    width = ctx.measureText(text).width + 56
  }
  const height = fontSize + 48
  canvas.width = Math.max(2, Math.ceil(width))
  canvas.height = Math.max(2, Math.ceil(height))
  ctx.font = `600 ${fontSize}px ${fontFamily}`
  ctx.fillStyle = '#ffffff'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 28, height / 2)
  const texture = new THREE.CanvasTexture(canvas)
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return { texture, aspect: canvas.width / canvas.height }
}

const createLyricMesh = (index: number): LyricMesh => {
  const text = lyricLines[index]?.text || '…'
  const { texture, aspect } = makeTextTexture(text)
  const geometry = new THREE.PlaneGeometry(LINE_HEIGHT * aspect, LINE_HEIGHT)
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uProgress: { value: 1 },
      uOpacity: { value: 0 },
      uActive: { value: 0 },
      uGlow: { value: glowBase },
      uColor: { value: lyricColor.clone() }
    },
    vertexShader: LYRIC_VERTEX,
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

const disposeLyricMesh = (index: number): void => {
  const item = lyricMeshes.get(index)
  if (!item) return
  item.mesh.removeFromParent()
  item.mesh.geometry.dispose()
  item.material.dispose()
  item.texture.dispose()
  lyricMeshes.delete(index)
}

const clearLyricMeshes = (): void => {
  for (const index of Array.from(lyricMeshes.keys())) {
    disposeLyricMesh(index)
  }
}

const ensureLyricMesh = (index: number): LyricMesh => {
  let item = lyricMeshes.get(index)
  if (!item) {
    item = createLyricMesh(index)
    lyricMeshes.set(index, item)
    lyricTilt.add(item.mesh)
  }
  return item
}

/* ------------------------------ 场景参数 ------------------------------ */

const applySceneStyle = (): void => {
  const style = sceneStyle.value
  spacing = style.spacing
  lineScale = style.scale
  glowBase = style.glow
  particleBaseOpacity = style.particleOpacity
  lyricColor.set(style.color)

  lyricGroup.position.set(-4.9, style.y + 0.1, style.z)

  if (discTilt) {
    discTilt.position.set(5.2, style.y + 0.1, style.z + 0.4)
  }

  for (const item of lyricMeshes.values()) {
    ;(item.material.uniforms.uColor.value as THREE.Color).set(style.color)
  }

  if (particleMaterial) {
    ;(particleMaterial.uniforms.uColorA.value as THREE.Color).set(
      style.particleA
    )
    ;(particleMaterial.uniforms.uColorB.value as THREE.Color).set(
      style.particleB
    )
  }
  if (particlePoints) {
    particlePoints.position.y = style.y - 2.4
  }

  requestAnimationFrame(updateControlsPosition)
}

/** 把播放控制条投影到唱片正下方 */
const updateControlsPosition = (): void => {
  const container = containerRef.value
  const controls = controlsRef.value
  if (!container || !controls || !discTilt || !camera) return
  const rect = container.getBoundingClientRect()
  if (!rect.width || !rect.height) return

  scene.updateMatrixWorld(true)
  camera.updateMatrixWorld(true)
  const center = new THREE.Vector3()
  discTilt.getWorldPosition(center)
  const projected = center.clone().project(camera)
  const x = (projected.x * 0.5 + 0.5) * rect.width
  const y = (-projected.y * 0.5 + 0.5) * rect.height
  const edge = center
    .clone()
    .add(new THREE.Vector3(0, -DISC_RADIUS, 0))
    .project(camera)
  const edgeY = (-edge.y * 0.5 + 0.5) * rect.height
  const radiusPx = Math.abs(edgeY - y)
  controls.style.left = `${Math.round(x)}px`
  controls.style.top = `${Math.round(y + radiusPx + 24)}px`
}

/* ------------------------------ 歌词同步 ------------------------------ */

const songKeyOf = (song: NeteaseSong | null): string =>
  song ? `${song.provider}:${song.mid || song.id}` : ''

const loadLyrics = async (song: NeteaseSong): Promise<void> => {
  clearLyricMeshes()
  lyricLines = []
  activeIndex = -1
  hoverIndex = -1
  cursor = -1
  scrollOffset = 0
  scrollReturning = false
  clearScrollTimer()
  try {
    lyricLines = await getActiveLyric(song)
  } catch {
    lyricLines = []
  }
  if (lyricLines.length > LYRIC_MAX_LINES) {
    lyricLines = lyricLines.slice(0, LYRIC_MAX_LINES)
  }
  if (!lyricLines.length) {
    lyricLines = [{ time: 0, text: t('lyrics.empty') }]
  }
  cursor = activeIndex
}

const findActiveIndex = (time: number): number => {
  let lo = 0
  let hi = lyricLines.length - 1
  let idx = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lyricLines[mid].time <= time) {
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
  const current = lyricLines[index]
  const next = lyricLines[index + 1]
  if (!next) return 0.5
  const span = Math.max(0.001, next.time - current.time)
  return Math.min(1, Math.max(0, (time - current.time) / span))
}

const layoutLyrics = (): void => {
  if (!lyricLines.length) return
  const start = Math.max(0, Math.floor(cursor) - LYRIC_VISIBLE_RANGE)
  const end = Math.min(
    lyricLines.length - 1,
    Math.ceil(cursor) + LYRIC_VISIBLE_RANGE
  )

  for (const index of Array.from(lyricMeshes.keys())) {
    if (index < start - 2 || index > end + 2) disposeLyricMesh(index)
  }

  for (let index = start; index <= end; index++) {
    const item = ensureLyricMesh(index)
    const offset = index - cursor
    const absOffset = Math.abs(offset)
    const isActive = index === activeIndex
    const isHovered = index === hoverIndex
    const visible = absOffset <= LYRIC_VISIBLE_RANGE + 0.5
    item.mesh.visible = visible
    if (!visible) continue

    const flat = !is3d.value
    const z = flat ? 0 : -absOffset * 1.1
    const baseScale = flat
      ? isActive
        ? 1.06
        : 1
      : isActive
        ? 1.12
        : Math.max(0.76, 1 - absOffset * 0.05)
    const fit = item.width > MAX_LINE_WIDTH ? MAX_LINE_WIDTH / item.width : 1
    const scale = baseScale * lineScale * fit
    // 2D 居中；3D 保持左对齐，让倾斜面板的左侧基线更整齐
    const x = flat
      ? 0
      : -MAX_LINE_WIDTH / 2 + (item.width * scale) / 2
    item.mesh.position.set(x, -offset * spacing, z)
    item.mesh.scale.set(scale, scale, scale)

    const uniforms: Record<string, THREE.IUniform> = item.material.uniforms
    uniforms.uActive.value = isActive ? 1 : 0
    uniforms.uProgress.value = isActive ? activeProgress : 1
    let opacity =
      (isActive ? 1 : Math.max(0.08, 0.52 - absOffset * 0.09)) *
      (props.controllable ? 1 : 0.78)
    if (isHovered) opacity = Math.min(1, opacity + 0.16)
    uniforms.uOpacity.value = opacity
    uniforms.uGlow.value = glowBase + beat * 0.45
  }
}

/* ------------------------------ 滚动 / 定位 ------------------------------ */

const clampScroll = (): void => {
  const max = Math.max(4, Math.min(MAX_SCROLL_LINES, lyricLines.length))
  if (scrollOffset > max) scrollOffset = max
  if (scrollOffset < -max) scrollOffset = -max
}

const clearScrollTimer = (): void => {
  if (scrollTimer !== null) {
    clearTimeout(scrollTimer)
    scrollTimer = null
  }
}

const scheduleScrollReturn = (): void => {
  clearScrollTimer()
  scrollTimer = window.setTimeout(() => {
    scrollReturning = true
    scrollTimer = null
  }, SCROLL_RETURN_DELAY)
}

const onWheel = (event: WheelEvent): void => {
  if (!lyricLines.length) return
  dismissHint()
  scrollReturning = false
  clearScrollTimer()
  hoverIndex = -1
  scrollOffset += event.deltaY * 0.01
  clampScroll()
  scheduleScrollReturn()
}

const raycastLineIndex = (event: PointerEvent | WheelEvent): number => {
  const container = containerRef.value
  if (!container || !camera) return -1
  const rect = container.getBoundingClientRect()
  if (!rect.width || !rect.height) return -1
  pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
  pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
  raycaster.setFromCamera(pointerNdc, camera)
  const meshes = Array.from(lyricMeshes.values())
    .filter((item) => item.mesh.visible)
    .map((item) => item.mesh)
  const hits = raycaster.intersectObjects(meshes, false)
  if (!hits.length) return -1
  const index = hits[0].object.userData.lineIndex
  return typeof index === 'number' ? index : -1
}

/** 点击歌词：跳到该行对应的时间 */
const seekToLine = (index: number): void => {
  const line = lyricLines[index]
  if (!line) return
  dismissHint()
  scrollOffset = 0
  scrollReturning = false
  clearScrollTimer()
  cursor = index
  activeIndex = index
  activeProgress = 0
  playerStore.seek(Math.max(0, line.time))
}

const onPointerDown = (event: PointerEvent): void => {
  if (event.button !== 0) return
  dismissHint()
  hoverIndex = -1
  dragging = true
  dragPointerId = event.pointerId
  dragStartY = event.clientY
  dragStartOffset = scrollOffset
  dragMoved = 0
  containerRef.value?.setPointerCapture(event.pointerId)
}

const onPointerMove = (event: PointerEvent): void => {
  if (props.controllable) {
    const width = window.innerWidth || 1
    const height = window.innerHeight || 1
    pointerX = (event.clientX / width - 0.5) * 2
    pointerY = (event.clientY / height - 0.5) * 2
  }

  if (dragging && event.pointerId === dragPointerId) {
    const dy = event.clientY - dragStartY
    dragMoved = Math.max(dragMoved, Math.abs(dy))
    scrollOffset = dragStartOffset - dy * 0.006
    clampScroll()
    scrollReturning = false
    clearScrollTimer()
    return
  }

  if (!lyricLines.length) return
  const now = performance.now()
  if (now - lastHoverAt < 60) return
  lastHoverAt = now
  hoverIndex = raycastLineIndex(event)
}

const onPointerUp = (event: PointerEvent): void => {
  if (!dragging || event.pointerId !== dragPointerId) return
  const wasDrag = dragMoved > 6
  dragging = false
  dragPointerId = -1
  containerRef.value?.releasePointerCapture(event.pointerId)
  if (!wasDrag) {
    const index = raycastLineIndex(event)
    if (index >= 0) seekToLine(index)
  } else {
    scheduleScrollReturn()
  }
}

const onPointerLeave = (): void => {
  if (!dragging) hoverIndex = -1
}

/* ------------------------------ 场景 ------------------------------ */

const ensureAnalyser = (): void => {
  const node = playerStore.getAnalyser()
  if (analyser !== node) {
    analyser = node
    freqData = node ? new Uint8Array(node.frequencyBinCount) : null
  }
}

const initScene = async (): Promise<void> => {
  const container = containerRef.value
  if (!container) return
  const width = container.clientWidth
  const height = container.clientHeight

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(width, height)
  renderer.setClearColor(0x000000, 0)
  container.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  stage = new THREE.Group()
  scene.add(stage)

  camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 200)
  camera.position.copy(CAMERA_POSITION)
  camera.lookAt(CAMERA_LOOK_AT)

  const points = (await fetchParticleData()) ?? buildFallbackPoints()
  if (destroyed) return
  particleGeometry = buildParticleGeometry(points)
  particleMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixel: { value: renderer.getPixelRatio() },
      uBass: { value: 0 },
      uBeat: { value: 0 },
      uOpacity: { value: 0 },
      uColorA: { value: new THREE.Color(sceneStyle.value.particleA) },
      uColorB: { value: new THREE.Color(sceneStyle.value.particleB) }
    },
    vertexShader: PARTICLE_VERTEX,
    fragmentShader: PARTICLE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  })
  particlePoints = new THREE.Points(particleGeometry, particleMaterial)
  particlePoints.frustumCulled = false
  particlePoints.renderOrder = 1
  stage.add(particlePoints)

  lyricGroup.position.set(-4.9, sceneStyle.value.y + 0.1, sceneStyle.value.z)
  stage.add(lyricGroup)
  buildDisc()
  applySceneStyle()

  resizeObserver = new ResizeObserver(onResize)
  resizeObserver.observe(container)
}

const onResize = (): void => {
  const container = containerRef.value
  if (!container || !renderer) return
  const width = container.clientWidth
  const height = container.clientHeight
  if (!width || !height) return
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  renderer.setSize(width, height)
  if (particleMaterial) {
    particleMaterial.uniforms.uPixel.value = renderer.getPixelRatio()
  }
  updateControlsPosition()
}

/* ------------------------------ 主循环 ------------------------------ */

const pseudoBass = (): number => {
  pseudoPhase += 0.016
  return (
    0.28 +
    0.3 * Math.abs(Math.sin(pseudoPhase * 1.7)) +
    0.18 * Math.abs(Math.sin(pseudoPhase * 0.9))
  )
}

const updateAudio = (dt: number): void => {
  if (playerStore.isPlaying) ensureAnalyser()

  let level: number
  if (analyser && freqData) {
    analyser.getByteFrequencyData(freqData as never)
    const count = Math.min(8, freqData.length)
    let sum = 0
    for (let i = 0; i < count; i++) sum += freqData[i]
    level = sum / (count * 255)
    if (level === 0) level = pseudoBass()
  } else {
    level = pseudoBass()
  }

  bass += (level - bass) * Math.min(1, dt * 8)

  const now = performance.now()
  const rising = bass - lastBass > 0.06 && bass > 0.18
  if (rising && now - lastBeatAt > 150) {
    beat = 1
    lastBeatAt = now
  }
  beat = Math.max(0, beat - dt * 3.2)
  lastBass = bass
}

const animate = (): void => {
  rafId = requestAnimationFrame(animate)
  if (isBackgroundPaused()) return

  const now = performance.now()
  if (!backgroundFrameDue(lastFrameTime, now)) return
  const dt = Math.min(0.1, (now - lastFrameTime) / 1000) || 0.016
  lastFrameTime = now
  elapsed += dt

  // ===== 当前歌曲 / 歌词 =====
  const song = playerStore.current
  const key = songKeyOf(song)
  if (key && key !== lastSongKey) {
    lastSongKey = key
    void loadLyrics(song!)
    updateDiscCover(song)
  } else if (!key && lastSongKey) {
    lastSongKey = ''
    lyricLines = []
    activeIndex = -1
    hoverIndex = -1
    cursor = -1
    clearLyricMeshes()
    updateDiscCover(null)
  }

  if (lyricLines.length) {
    // 直接用 audio 元素的实时播放时间，避免 timeupdate 4Hz 带来的滞后
    const audioEl = playerStore.getAudioElement()
    const time =
      audioEl && Number.isFinite(audioEl.currentTime)
        ? audioEl.currentTime
        : playerStore.currentTime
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

    // 目标位置 = 当前行 + 手动滚动偏移
    const target = activeIndex + scrollOffset
    cursor += (target - cursor) * Math.min(1, dt * 12)
    layoutLyrics()
  }

  // ===== 音频驱动 =====
  updateAudio(dt)

  // ===== 全局明暗 =====
  const targetOpacity = props.controllable ? 1 : 0.9
  globalOpacity += (targetOpacity - globalOpacity) * Math.min(1, dt * 2.4)

  if (particleMaterial) {
    const uniforms = particleMaterial.uniforms
    uniforms.uTime.value = elapsed
    uniforms.uBass.value = bass
    uniforms.uBeat.value = beat
    uniforms.uOpacity.value =
      globalOpacity * particleBaseOpacity * (0.85 + bass * 0.35)
  }

  // ===== 唱片旋转：播放时转动，暂停时停下 =====
  if (discSpin && playerStore.isPlaying) {
    discSpin.rotation.z += dt * 1.05
  }

  // ===== 视角视差 =====
  const targetX = props.controllable ? pointerX : Math.sin(elapsed * 0.16) * 0.3
  const targetY = props.controllable ? pointerY : Math.sin(elapsed * 0.11) * 0.2
  parallaxX += (targetX - parallaxX) * Math.min(1, dt * 2.2)
  parallaxY += (targetY - parallaxY) * Math.min(1, dt * 2.2)
  stage.rotation.y = parallaxX * 0.045
  stage.rotation.x = -0.015 - parallaxY * 0.025

  // 外层始终朝向相机：2D 歌词保持完全平整，不随场景旋转产生透视
  lyricGroup.updateWorldMatrix(true, false)
  lyricGroup.lookAt(camera.position)

  // 内层只负责 3D 倾斜
  const targetTiltY = is3d.value ? 0.36 + sceneStyle.value.tiltY : 0
  const targetTiltX = is3d.value ? sceneStyle.value.tiltX : 0
  lyricTiltY += (targetTiltY - lyricTiltY) * Math.min(1, dt * 6)
  lyricTiltX += (targetTiltX - lyricTiltX) * Math.min(1, dt * 6)
  lyricTilt.rotation.y = lyricTiltY
  lyricTilt.rotation.x = lyricTiltX

  renderer?.render(scene, camera)
}

/* ------------------------------ 生命周期 ------------------------------ */

watch(sceneStyle, () => applySceneStyle())

onMounted(async () => {
  await initScene()
  if (destroyed) return
  hintTimer = window.setTimeout(() => {
    showHint.value = false
    hintTimer = null
  }, 5200)
  if (playerStore.isPlaying) ensureAnalyser()
  const song = playerStore.current
  if (song) {
    lastSongKey = songKeyOf(song)
    void loadLyrics(song)
    updateDiscCover(song)
  }
  rafId = requestAnimationFrame(animate)
})

onBeforeUnmount(() => {
  destroyed = true
  if (rafId !== null) cancelAnimationFrame(rafId)
  rafId = null
  if (hintTimer !== null) {
    clearTimeout(hintTimer)
    hintTimer = null
  }
  clearScrollTimer()
  resizeObserver?.disconnect()
  resizeObserver = null

  clearLyricMeshes()
  lyricLines = []

  if (discTilt) {
    if (stage) stage.remove(discTilt)
    discTilt.traverse((object) => {
      const mesh = object as THREE.Mesh
      mesh.geometry?.dispose()
      const material = mesh.material as THREE.Material | undefined
      material?.dispose()
    })
    discTilt = null
    discSpin = null
  }
  discCoverToken++
  discTexture?.dispose()
  discTexture = null
  discCanvas = null
  discCtx = null
  discCoverUrl = ''

  particleGeometry?.dispose()
  particleMaterial?.dispose()
  particleGeometry = null
  particleMaterial = null
  particlePoints = null

  renderer?.dispose()
  if (renderer?.domElement.parentNode === containerRef.value) {
    containerRef.value?.removeChild(renderer.domElement)
  }
  renderer = null

  analyser = null
  freqData = null
})
</script>

<style scoped lang="scss">
.lyrics-stage {
  position: absolute;
  inset: 0;
  touch-action: none;
  cursor: default;
}

/* 操作提示：进入沉浸歌词后短暂显示 */
.lyrics-hint {
  position: absolute;
  left: 50%;
  bottom: 30px;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid var(--ui-line);
  background: color-mix(in srgb, var(--ui-panel) 72%, transparent);
  color: var(--ui-fg-muted);
  font-size: 11px;
  white-space: nowrap;
  pointer-events: none;
  backdrop-filter: blur(14px);
}

.lyrics-hint-enter-active,
.lyrics-hint-leave-active {
  transition: opacity 0.25s ease;
}
.lyrics-hint-enter-from,
.lyrics-hint-leave-to {
  opacity: 0;
}

/* 2D / 3D 歌词切换 */
.lyrics-ctrl.active {
  color: var(--ui-fg);
  background: var(--ui-chip-active);
}

/* 唱片下方的播放控制 */
.lyrics-controls {
  position: absolute;
  left: 50%;
  top: 78%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 999px;
  border: 1px solid var(--ui-line);
  background: color-mix(in srgb, var(--ui-panel) 55%, transparent);
  backdrop-filter: blur(16px);
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.35);
}

.lyrics-ctrl {
  width: 32px;
  height: 32px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--ui-fg-muted);
  cursor: pointer;
  transition:
    color 0.2s ease,
    background 0.2s ease;
}

.lyrics-ctrl:hover {
  color: var(--ui-fg);
  background: var(--ui-hover);
}

.lyrics-ctrl-main {
  width: 42px;
  height: 42px;
  background: var(--ui-chip-active);
  color: var(--ui-fg);
}
</style>
