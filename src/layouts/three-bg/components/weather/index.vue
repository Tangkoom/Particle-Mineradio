/** * 三维天气背景（主题「天气」）。 * * 晴 → 暖色天空 + 大面积柔光太阳 +
稀疏高云 * 多云 → 云量提升、太阳变淡 * 阴 → 云层压满、天光变灰 * 雨 / 雷阵雨 →
云压暗 + 斜向雨线（雷阵雨额外做随机闪光） * 雪 → 慢速飘落的雪点 * 雾 / 霾 →
低空雾团 + 天空泛浑 * * 数据来自高德：src/utils/amap.ts（系统定位优先，失败回落
IP 定位）。 */
<template>
  <div ref="containerRef" class="weather-scene">
    <div v-if="showInfo" class="weather-badge" :title="locateHint">
      <span
        class="weather-badge-dot"
        :style="{ backgroundColor: badgeColor }"
      />
      <span>{{ badgeText }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import cloudPointsUrl from '@src/assets/weather-clouds.bin?url'

const resolveDefaultCloudUrl = (): string => cloudPointsUrl
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  CLOUD_BASE,
  CLOUD_SPAN,
  CLOUD_Y_MAX,
  CLOUD_Y_MIN,
  DARK_PALETTES,
  FOG_COUNT,
  LAYER_WEIGHTS,
  LIGHT_PALETTES,
  RAIN_COUNT,
  SKY_BOTTOM,
  SKY_TOP,
  SNOW_COUNT,
  WEIGHTS
} from './palette'
import * as THREE from 'three'
import { backgroundFrameDue, isBackgroundPaused } from '@src/utils/bg-pause'
import {
  resolveCurrentWeather,
  type AreaInfo,
  type LiveWeather,
  type WeatherKind
} from '@src/utils/amap'

const props = withDefaults(
  defineProps<{
    /** 沉浸模式：鼠标视差 + 滚轮缩放 */
    controllable?: boolean
    /** 左下角是否显示「城市 · 天气 温度」小标签 */
    showInfo?: boolean
    /** 渲染像素比上限，点云用 1 更省 */
    pixelRatioCap?: number
    /** 云团点云地址；默认用仓库内置的 weather-clouds.bin，传空串则只用程序化云 */
    cloudUrl?: string
  }>(),
  {
    controllable: false,
    showInfo: true,
    pixelRatioCap: 1,
    cloudUrl: resolveDefaultCloudUrl()
  }
)

const { t } = useI18n({ useScope: 'global' })

/* ------------------------------ 组件状态 ------------------------------ */

const containerRef = ref<HTMLDivElement | null>(null)

const areaInfo = ref<AreaInfo | null>(null)
const weatherInfo = ref<LiveWeather | null>(null)
const weatherKind = ref<WeatherKind>('cloudy')
const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const errorText = ref('')
/** 是否退化成 IP 定位（系统定位不可用） */
const degraded = ref(false)

/** 白天/夜晚：夜晚把天空整体压暗一档，太阳改成冷白月亮 */
const isNight = ref(false)

const badgeColor = computed((): string => {
  const key = weatherKind.value
  const palette = (currentTone() === 'light' ? LIGHT_PALETTES : DARK_PALETTES)[
    key
  ]
  return palette.rain ?? palette.sun
})

const locateHint = computed((): string =>
  degraded.value ? t('weather.ipLocation') : t('weather.systemLocation')
)

const badgeText = computed((): string => {
  if (status.value === 'loading' || status.value === 'idle') return t('weather.locating')
  if (status.value === 'error')
    return `${t('weather.failed')}${errorText.value ? ` · ${errorText.value}` : ''}`
  const w = weatherInfo.value
  if (!w) return t('weather.locating')
  const temp = Math.round(w.temperature)
  return `${w.city} · ${w.text} ${temp}°`
})

/** 当前外观（深色 / 浅色），由 <html data-ui-tone> 决定 */
const currentTone = (): 'dark' | 'light' => {
  return document.documentElement.dataset.uiTone === 'light' ? 'light' : 'dark'
}

/* ------------------------------ three.js 运行时 ------------------------------ */

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let skyMaterial: THREE.ShaderMaterial | null = null
let cloudMaterial: THREE.ShaderMaterial | null = null
/** 资源点云（weather-clouds.bin）对应的材质与几何；加载失败时保持 null */
let assetCloudMaterial: THREE.ShaderMaterial | null = null
let assetCloudGeometry: THREE.BufferGeometry | null = null
/** 程序化云对象，切到资源云之后要移除 */
let proceduralCloudPoints: THREE.Points | null = null
let rainGeometry: THREE.BufferGeometry | null = null
let rainMaterial: THREE.LineBasicMaterial | null = null
let snowMaterial: THREE.PointsMaterial | null = null
let snowGeometry: THREE.BufferGeometry | null = null
let fogMaterial: THREE.PointsMaterial | null = null
let sunSprite: THREE.Sprite | null = null
let sunCoreSprite: THREE.Sprite | null = null
let dotTexture: THREE.CanvasTexture | null = null
// 云团专用贴图（多瓣），和雨雪用的圆点贴图分开
let puffTexture: THREE.CanvasTexture | null = null
let glowTexture: THREE.CanvasTexture | null = null
let resizeObserver: ResizeObserver | null = null
let toneObserver: MutationObserver | null = null

let rafId = 0
let disposed = false
let lastFrameAt = 0
let elapsed = 0
let pausedByHidden = false

/** 雨滴的逐滴参数：x,y,z,speed,length */
let rainDrops: Float32Array = new Float32Array(0)
/** 雪花的逐点参数：speed, drift, phase */
let snowSeeds: Float32Array = new Float32Array(0)

/** 雷阵雨闪光 */
let flash = 0
let nextFlashAt = 0

/** 指针 / 滚轮交互 */
const interaction = {
  pointerX: 0,
  pointerY: 0,
  zoom: 0,
  zoomTarget: 0
}

/** 颜色与透明度的插值状态（每帧向 target 靠近） */
const anim = {
  sun: 0,
  cloud: 0,
  layers: [0.55, 0.95, 0.55, 0] as number[],
  rain: 0,
  snow: 0,
  fog: 0,
  top: new THREE.Color('#0a141f'),
  mid: new THREE.Color('#22374f'),
  bottom: new THREE.Color('#4a6076'),
  sunColor: new THREE.Color('#d7e6f7'),
  cloudColor: new THREE.Color('#c6d5e6'),
  rainColor: new THREE.Color('#bcdfff'),
  snowColor: new THREE.Color('#ffffff'),
  fogColor: new THREE.Color('#93a6bb')
}

const target = {
  sun: 0.4,
  cloud: 0.7,
  layers: [0.55, 0.95, 0.55, 0] as number[],
  rain: 0,
  snow: 0,
  fog: 0.08,
  top: new THREE.Color('#0a141f'),
  mid: new THREE.Color('#22374f'),
  bottom: new THREE.Color('#4a6076'),
  sunColor: new THREE.Color('#d7e6f7'),
  cloudColor: new THREE.Color('#c6d5e6'),
  rainColor: new THREE.Color('#bcdfff'),
  snowColor: new THREE.Color('#ffffff'),
  fogColor: new THREE.Color('#93a6bb')
}

/* ------------------------------ 小工具 ------------------------------ */

const clampRange = (v: number, min: number, max: number): number => {
  return v < min ? min : v > max ? max : v
}

/** 软圆点精灵：中心亮、边缘透，点云全靠它出体积感 */
const makeDotTexture = (): THREE.CanvasTexture => {
  const size = 64
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const ctx = cv.getContext('2d')!
  const g = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  )
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.7)')
  g.addColorStop(0.7, 'rgba(255,255,255,0.16)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(cv)
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  return tex
}

/**
 * 云团贴图：几个错开的软斑拼成一团。
 * 单点圆形贴图在十万量级会退化成噪点，而多瓣贴图让单个精灵就有云的轮廓，
 * 于是可以用「更少、更大的精灵」堆出云，填充率还能压得住。
 */
const makePuffTexture = (): THREE.CanvasTexture => {
  const size = 128
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const ctx = cv.getContext('2d')!
  // [cx, cy, r, alpha]，坐标按 0~1 归一化
  const lobes: [number, number, number, number][] = [
    [0.5, 0.54, 0.44, 0.9],
    [0.3, 0.46, 0.3, 0.7],
    [0.7, 0.48, 0.32, 0.75],
    [0.44, 0.7, 0.28, 0.6],
    [0.64, 0.68, 0.24, 0.55],
    [0.52, 0.36, 0.26, 0.5]
  ]
  for (const [cx, cy, r, alpha] of lobes) {
    const g = ctx.createRadialGradient(
      cx * size,
      cy * size,
      0,
      cx * size,
      cy * size,
      r * size
    )
    g.addColorStop(0, 'rgba(255,255,255,' + alpha + ')')
    g.addColorStop(0.45, 'rgba(255,255,255,' + alpha * 0.55 + ')')
    g.addColorStop(0.78, 'rgba(255,255,255,' + alpha * 0.14 + ')')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  return tex
}

/** 太阳/月亮的柔光贴图 */
const makeGlowTexture = (): THREE.CanvasTexture => {
  const size = 256
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const ctx = cv.getContext('2d')!
  const g = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  )
  g.addColorStop(0, 'rgba(255,255,255,0.95)')
  g.addColorStop(0.18, 'rgba(255,255,255,0.55)')
  g.addColorStop(0.45, 'rgba(255,255,255,0.16)')
  g.addColorStop(0.75, 'rgba(255,255,255,0.04)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(cv)
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  return tex
}

/** 正态分布随机（Box-Muller），云团用 */
const gaussian = (): number => {
  let u = 0
  let v = 0
  while (u === 0) u = Math.random()
  while (v === 0) v = Math.random()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

/* ------------------------------ 场景搭建 ------------------------------ */

const SKY_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    // 直接写裁剪坐标，天空铺满整个视口，不参与相机变换
    gl_Position = vec4(position.xy, 0.999, 1.0);
  }
`

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uBottom;
  uniform float uFlash;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    float h = clamp(vUv.y, 0.0, 1.0);
    vec3 color = mix(uBottom, uMid, smoothstep(0.0, 0.55, h));
    color = mix(color, uTop, smoothstep(0.45, 1.0, h));
    // 一点点低频起伏，避免大面积渐变看起来像静止色块
    color += 0.015 * sin(h * 6.28318 + uTime * 0.12) * (uTop - uBottom);
    // 地平线附近压一条柔和光带，给云层一个「落点」
    float band = exp(-pow((h - 0.30) / 0.20, 2.0));
    color += uMid * band * 0.45;
    // 雷阵雨闪光
    color += uFlash * vec3(0.85, 0.9, 1.0);
    // 底部压暗，让播放条区域的文字更稳
    color *= mix(0.72, 1.0, smoothstep(0.0, 0.35, h));
    gl_FragColor = vec4(color, 1.0);
  }
`

const CLOUD_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSpan;
  uniform float uSize;
  uniform float uPixel;
  uniform float uDrift;
  attribute float aSeed;
  attribute float aSize;
  varying float vFade;
  varying float vSeed;

  void main() {
    vec3 p = position;
    // 横向取模循环，云团整体缓慢漂移，永远不会「漂走」
    float speed = uDrift * (0.55 + aSeed * 0.9);
    p.x = mod(p.x + uTime * speed, uSpan) - uSpan * 0.5;
    p.y += sin(uTime * 0.28 + aSeed * 6.28318) * 0.42;
    p.z += cos(uTime * 0.21 + aSeed * 4.1) * 0.5;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * aSize * uPixel * (26.0 / max(0.001, -mv.z));
    // 左右边缘淡出，循环接缝不可见
    vFade = smoothstep(uSpan * 0.5, uSpan * 0.32, abs(p.x));
    vSeed = aSeed * mix(0.55, 1.0, smoothstep(3.0, 13.0, p.y));
  }
`

const CLOUD_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vFade;
  varying float vSeed;

  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    if (tex.a < 0.01) discard;
    float alpha = tex.a * uOpacity * (0.35 + 0.65 * vFade) * (0.6 + 0.4 * vSeed);
    gl_FragColor = vec4(uColor, alpha);
  }
`

const ASSET_CLOUD_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSpan;
  uniform float uSize;
  uniform float uPixel;
  uniform float uDrift;
  uniform float uW0;
  uniform float uW1;
  uniform float uW2;
  uniform float uW3;
  attribute float aKind;
  attribute float aSeed;
  varying float vFade;
  varying float vSeed;

  void main() {
    vec3 p = position;
    // 每层漂移速度不同：低云慢、卷云快，叠起来有视差
    float speed = uDrift * (0.45 + aKind * 0.22 + aSeed * 0.35);
    p.x = mod(p.x + uTime * speed, uSpan) - uSpan * 0.5;
    p.y += sin(uTime * 0.24 + aSeed * 6.28318) * 0.34;
    p.z += cos(uTime * 0.18 + aSeed * 4.7) * 0.42;

    float w = aKind < 0.5 ? uW0 : (aKind < 1.5 ? uW1 : (aKind < 2.5 ? uW2 : uW3));
    float size = 0.5 + aSeed * 1.25;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * size * mix(0.35, 1.0, w) * uPixel * (26.0 / max(0.001, -mv.z));
    vFade = smoothstep(uSpan * 0.5, uSpan * 0.30, abs(p.x)) * w;
    // 云底暗、云顶亮
    vSeed = aSeed * mix(0.55, 1.0, smoothstep(3.0, 15.0, p.y));
  }
`

const ASSET_CLOUD_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vFade;
  varying float vSeed;

  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    if (tex.a < 0.01) discard;
    float alpha = tex.a * uOpacity * (0.3 + 0.7 * vFade) * (0.55 + 0.45 * vSeed);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`

/**
 * 云团点云的上限点数。
 * .bin 里是 12.2 万点；点精灵是半透明的，填充率随「点数 × 尺寸²」增长，
 * 全量绘制在弱 GPU 上只有 4fps。抽稀到 4 万点、把精灵放大到 22px，观感和帧率都能兼顾。
 */
const CLOUD_POINT_LIMIT = 12000

/** 云团：若干团簇的球状高斯分布，压扁成层积云 */
const createCloudLayer = (
  count: number,
  texture: THREE.CanvasTexture
): THREE.Points => {
  const positions = new Float32Array(count * 3)
  const seeds = new Float32Array(count)
  const sizes = new Float32Array(count)

  // 团簇中心：横向铺开，越靠后越小（远山云）
  const clusters: { x: number; y: number; z: number; r: number }[] = []
  const clusterCount = 9
  for (let i = 0; i < clusterCount; i++) {
    clusters.push({
      x:
        (i / (clusterCount - 1)) * CLOUD_SPAN -
        CLOUD_SPAN / 2 +
        (Math.random() - 0.5) * 3,
      y: CLOUD_Y_MIN + Math.random() * (CLOUD_Y_MAX - CLOUD_Y_MIN),
      z: -14 + Math.random() * 16,
      r: 3.6 + Math.random() * 3.4
    })
  }

  for (let i = 0; i < count; i++) {
    const cluster = clusters[i % clusters.length]
    const gx = gaussian() * cluster.r * 0.65
    const gy = gaussian() * cluster.r * 0.3
    const gz = gaussian() * cluster.r * 0.5
    positions[i * 3] = cluster.x + gx
    positions[i * 3 + 1] = cluster.y + gy
    positions[i * 3 + 2] = cluster.z + gz
    seeds[i] = Math.random()
    sizes[i] = 0.55 + Math.random() * 1.25
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uColor: { value: anim.cloudColor },
      uOpacity: { value: 0.5 },
      uTime: { value: 0 },
      uSpan: { value: CLOUD_SPAN },
      uSize: { value: 116 },
      uPixel: { value: 1 },
      uDrift: { value: 0.62 }
    },
    vertexShader: CLOUD_VERT,
    fragmentShader: CLOUD_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending
  })
  cloudMaterial = material

  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  return points
}

/** 资源缓存：同一地址只拉一次 */
const cloudAssetCache = new Map<string, Promise<Float32Array | null>>()

const fetchCloudAsset = (url: string): Promise<Float32Array | null> => {
  const cached = cloudAssetCache.get(url)
  if (cached) return cached
  const task: Promise<Float32Array | null> = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.arrayBuffer()
    })
    .then((buf) => {
      if (buf.byteLength < 20 || buf.byteLength % 20 !== 0) {
        throw new Error('云团点云格式非法（长度不是 20 字节整数倍）')
      }
      return new Float32Array(buf)
    })
    .catch((err: unknown) => {
      console.warn('[Weather] 云团点云加载失败，回落到程序化云：', err)
      return null
    })
  cloudAssetCache.set(url, task)
  return task
}

/** 每点 5 个 float32 → position / aKind / aSeed 三个属性 */
const buildCloudGeometryFromAsset = (
  data: Float32Array
): THREE.BufferGeometry => {
  const source = Math.floor(data.length / 5)
  const stride = Math.max(1, Math.ceil(source / CLOUD_POINT_LIMIT))
  const count = Math.floor(source / stride)
  const positions = new Float32Array(count * 3)
  const kinds = new Float32Array(count)
  const seeds = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const src = i * stride
    positions[i * 3] = data[src * 5]
    positions[i * 3 + 1] = data[src * 5 + 1]
    positions[i * 3 + 2] = data[src * 5 + 2]
    kinds[i] = data[src * 5 + 3]
    seeds[i] = data[src * 5 + 4]
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1))
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
  return geometry
}

/** 用 .bin 点云建云层；几何和材质都缓存到模块变量，方便释放 */
const createAssetCloudLayer = (
  data: Float32Array,
  texture: THREE.CanvasTexture
): THREE.Points => {
  assetCloudGeometry = buildCloudGeometryFromAsset(data)
  assetCloudMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uColor: { value: anim.cloudColor },
      uOpacity: { value: 0.5 },
      uTime: { value: 0 },
      uSpan: { value: CLOUD_SPAN },
      // 点精灵尺寸：过大会把填充率吃光（12 万点 × 上百像素 = 几亿像素/帧）
      uSize: { value: 56 },
      uPixel: { value: 1 },
      uDrift: { value: 0.5 },
      uW0: { value: anim.layers[0] },
      uW1: { value: anim.layers[1] },
      uW2: { value: anim.layers[2] },
      uW3: { value: anim.layers[3] }
    },
    vertexShader: ASSET_CLOUD_VERT,
    fragmentShader: ASSET_CLOUD_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending
  })

  const points = new THREE.Points(assetCloudGeometry, assetCloudMaterial)
  points.frustumCulled = false
  return points
}

/**
 * 优先用资源点云；地址为空或加载失败就保留程序化云。
 * 资源云就绪后把程序化云移除，避免两套云叠在一起发灰。
 */
const rebuildCloudLayer = async (url: string): Promise<void> => {
  if (!url || !scene || !dotTexture || !puffTexture) return
  const data = await fetchCloudAsset(url)
  if (!data || disposed || !scene) return
  const assetPoints = createAssetCloudLayer(data, puffTexture)
  if (proceduralCloudPoints && proceduralCloudPoints.parent) {
    proceduralCloudPoints.parent.remove(proceduralCloudPoints)
    proceduralCloudPoints.geometry.dispose()
    if (proceduralCloudPoints.material instanceof THREE.Material)
      proceduralCloudPoints.material.dispose()
    proceduralCloudPoints = null
  }
  scene.add(assetPoints)
  if (assetCloudMaterial)
    assetCloudMaterial.uniforms.uPixel.value = renderer?.getPixelRatio() ?? 1
}

/** 雨：每条雨线两个顶点，斜着落 */
const createRainLayer = (): THREE.LineSegments => {
  const positions = new Float32Array(RAIN_COUNT * 6)
  rainDrops = new Float32Array(RAIN_COUNT * 5)

  for (let i = 0; i < RAIN_COUNT; i++) {
    const x = (Math.random() - 0.5) * 76
    const y = SKY_BOTTOM + Math.random() * (SKY_TOP - SKY_BOTTOM)
    const z = -18 + Math.random() * 26
    const speed = 26 + Math.random() * 22
    const len = 0.9 + Math.random() * 1.4
    rainDrops[i * 5] = x
    rainDrops[i * 5 + 1] = y
    rainDrops[i * 5 + 2] = z
    rainDrops[i * 5 + 3] = speed
    rainDrops[i * 5 + 4] = len
    positions[i * 6] = x
    positions[i * 6 + 1] = y
    positions[i * 6 + 2] = z
    positions[i * 6 + 3] = x + 0.28 * len
    positions[i * 6 + 4] = y - len
    positions[i * 6 + 5] = z
  }

  rainGeometry = new THREE.BufferGeometry()
  rainGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))

  rainMaterial = new THREE.LineBasicMaterial({
    color: anim.rainColor,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  })

  const lines = new THREE.LineSegments(rainGeometry, rainMaterial)
  lines.frustumCulled = false
  return lines
}

/** 雪：慢速飘落 + 左右摆动 */
const createSnowLayer = (texture: THREE.CanvasTexture): THREE.Points => {
  const positions = new Float32Array(SNOW_COUNT * 3)
  snowSeeds = new Float32Array(SNOW_COUNT * 3)

  for (let i = 0; i < SNOW_COUNT; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 76
    positions[i * 3 + 1] = SKY_BOTTOM + Math.random() * (SKY_TOP - SKY_BOTTOM)
    positions[i * 3 + 2] = -18 + Math.random() * 26
    snowSeeds[i * 3] = 0.5 + Math.random() * 1.5
    snowSeeds[i * 3 + 1] = 0.35 + Math.random() * 0.9
    snowSeeds[i * 3 + 2] = Math.random() * Math.PI * 2
  }

  snowGeometry = new THREE.BufferGeometry()
  snowGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))

  snowMaterial = new THREE.PointsMaterial({
    map: texture,
    color: anim.snowColor,
    size: 0.42,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  })

  const points = new THREE.Points(snowGeometry, snowMaterial)
  points.frustumCulled = false
  return points
}

/** 雾团：贴近地面的大颗粒，透明度极低，负责「浑浊感」 */
const createFogLayer = (texture: THREE.CanvasTexture): THREE.Points => {
  const positions = new Float32Array(FOG_COUNT * 3)
  for (let i = 0; i < FOG_COUNT; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 80
    positions[i * 3 + 1] = -12 + Math.random() * 16
    positions[i * 3 + 2] = -6 + Math.random() * 20
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))

  fogMaterial = new THREE.PointsMaterial({
    map: texture,
    color: anim.fogColor,
    size: 9,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.NormalBlending
  })

  const points = new THREE.Points(geometry, fogMaterial)
  points.frustumCulled = false
  return points
}

/** 太阳：两层柔光叠加，底层散光、上层核心 */
const createSun = (texture: THREE.CanvasTexture): THREE.Group => {
  const group = new THREE.Group()
  group.position.set(-16, 10.5, -34)

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      color: anim.sunColor,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending
    })
  )
  halo.scale.set(58, 58, 1)
  group.add(halo)
  sunSprite = halo

  const core = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      color: anim.sunColor,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending
    })
  )
  core.scale.set(13, 13, 1)
  group.add(core)
  sunCoreSprite = core

  return group
}

/* ------------------------------ 天气驱动 ------------------------------ */

/** 把当前天气种类 + 外观写进 target，再由每帧插值靠近 */
const applyWeatherTarget = (): void => {
  const palette = (currentTone() === 'light' ? LIGHT_PALETTES : DARK_PALETTES)[
    weatherKind.value
  ]
  const weights = WEIGHTS[weatherKind.value]

  const night = isNight.value && currentTone() === 'dark' ? 0.42 : 1

  target.sun = weights.sun
  target.cloud = weights.cloud
  target.rain = weights.rain
  target.snow = weights.snow
  target.fog = weights.fog

  const layerWeights = LAYER_WEIGHTS[weatherKind.value]
  for (let i = 0; i < 4; i++) target.layers[i] = layerWeights[i]

  target.top.set(palette.top).multiplyScalar(night)
  target.mid.set(palette.mid).multiplyScalar(night)
  target.bottom.set(palette.bottom).multiplyScalar(night)
  target.sunColor.set(palette.sun)
  target.cloudColor.set(palette.cloud)
  target.rainColor.set(palette.rain)
  target.snowColor.set(palette.snow)
  target.fogColor.set(palette.fog)

  // 夜晚的「太阳」换成冷白月亮，亮度压低
  if (isNight.value && currentTone() === 'dark') {
    target.sunColor.set('#dfe8ff')
    target.sun *= 0.6
  }

  // 雾/霾时云层颜色要跟着泛白
  if (weatherKind.value === 'haze')
    target.cloudColor.lerp(new THREE.Color(palette.fog), 0.55)

  if (weatherKind.value === 'thunder') {
    nextFlashAt = Math.max(nextFlashAt, elapsed + 2)
  }
}

/* ------------------------------ 数据获取 ------------------------------ */

/** 定位 + 天气；失败保留上一次数据（首次失败就停在「天气获取失败」） */
const refreshWeather = async (): Promise<void> => {
  if (status.value === 'loading') return
  status.value = 'loading'
  try {
    const {
      area,
      weather,
      degraded: isDegraded
    } = await resolveCurrentWeather()
    areaInfo.value = area
    weatherInfo.value = weather
    weatherKind.value = weather.kind
    degraded.value = isDegraded
    status.value = 'ready'
    applyWeatherTarget()
  } catch (err) {
    status.value = 'error'
    errorText.value = err instanceof Error ? err.message : String(err)
  }
}

/* ------------------------------ 每帧更新 ------------------------------ */

const lerpColor = (from: THREE.Color, to: THREE.Color, k: number): void => {
  from.lerp(to, k)
}

const lerpNum = (from: number, to: number, k: number): number =>
  from + (to - from) * k

const updateFrame = (dt: number): void => {
  if (!renderer || !scene || !camera) return
  elapsed += dt
  const ease = 1 - Math.pow(0.0016, dt)

  anim.sun = lerpNum(anim.sun, target.sun, ease)
  anim.cloud = lerpNum(anim.cloud, target.cloud, ease)
  anim.rain = lerpNum(anim.rain, target.rain, ease)
  anim.snow = lerpNum(anim.snow, target.snow, ease)
  anim.fog = lerpNum(anim.fog, target.fog, ease)

  lerpColor(anim.top, target.top, ease)
  lerpColor(anim.mid, target.mid, ease)
  lerpColor(anim.bottom, target.bottom, ease)
  lerpColor(anim.sunColor, target.sunColor, ease)
  lerpColor(anim.cloudColor, target.cloudColor, ease)
  lerpColor(anim.rainColor, target.rainColor, ease)
  lerpColor(anim.snowColor, target.snowColor, ease)
  lerpColor(anim.fogColor, target.fogColor, ease)

  // 天空
  if (skyMaterial) {
    skyMaterial.uniforms.uTop.value.copy(anim.top)
    skyMaterial.uniforms.uMid.value.copy(anim.mid)
    skyMaterial.uniforms.uBottom.value.copy(anim.bottom)
    skyMaterial.uniforms.uTime.value = elapsed
    skyMaterial.uniforms.uFlash.value = flash
  }

  // 分层权重一起插值：切天气时云是「重新堆叠」，不是整体淡入
  for (let i = 0; i < 4; i++) {
    anim.layers[i] = lerpNum(anim.layers[i], target.layers[i], ease)
  }

  // 资源云（weather-clouds.bin）
  if (assetCloudMaterial) {
    const u = assetCloudMaterial.uniforms
    u.uTime.value = elapsed
    u.uOpacity.value = 0.32 + anim.cloud * 0.62
    u.uPixel.value = renderer.getPixelRatio()
    u.uDrift.value = 0.35 + anim.cloud * 0.55
    u.uW0.value = anim.layers[0]
    u.uW1.value = anim.layers[1]
    u.uW2.value = anim.layers[2]
    u.uW3.value = anim.layers[3]
    ;(u.uColor.value as THREE.Color).copy(anim.cloudColor)
  }

  // 云
  if (cloudMaterial) {
    cloudMaterial.uniforms.uTime.value = elapsed
    cloudMaterial.uniforms.uOpacity.value = 0.3 + anim.cloud * 0.56
    cloudMaterial.uniforms.uPixel.value = renderer.getPixelRatio()
    cloudMaterial.uniforms.uDrift.value = 0.35 + anim.cloud * 0.55
    ;(cloudMaterial.uniforms.uColor.value as THREE.Color).copy(anim.cloudColor)
  }

  // 雨
  if (rainMaterial && rainGeometry) {
    rainMaterial.color.copy(anim.rainColor)
    rainMaterial.opacity = anim.rain * 0.55
    if (anim.rain > 0.01) {
      const attr = rainGeometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute
      const arr = attr.array as Float32Array
      for (let i = 0; i < RAIN_COUNT; i++) {
        const base = i * 5
        const speed = rainDrops[base + 3]
        const len = rainDrops[base + 4]
        let y = rainDrops[base + 1] - speed * dt
        if (y < SKY_BOTTOM) y = SKY_TOP + Math.random() * 6
        rainDrops[base + 1] = y
        rainDrops[base] += 9.5 * dt * 0.28

        const vert = i * 6
        arr[vert] = rainDrops[base]
        arr[vert + 1] = y
        arr[vert + 2] = rainDrops[base + 2]
        arr[vert + 3] = rainDrops[base] - 0.28 * len
        arr[vert + 4] = y - len
        arr[vert + 5] = rainDrops[base + 2]
      }
      attr.needsUpdate = true
    }
  }

  // 雪
  if (snowMaterial && snowGeometry) {
    snowMaterial.color.copy(anim.snowColor)
    snowMaterial.opacity = anim.snow * 0.85
    if (anim.snow > 0.01) {
      const attr = snowGeometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute
      const arr = attr.array as Float32Array
      for (let i = 0; i < SNOW_COUNT; i++) {
        const base = i * 3
        const seed = i * 3
        const fall = snowSeeds[seed] * dt
        const sway = snowSeeds[seed + 1]
        const phase = snowSeeds[seed + 2]
        let y = arr[base + 1] - fall
        if (y < SKY_BOTTOM) y = SKY_TOP
        arr[base + 1] = y
        arr[base] += Math.sin(elapsed * 0.7 + phase) * sway * dt * 2.2
      }
      attr.needsUpdate = true
    }
  }

  // 雾
  if (fogMaterial) {
    fogMaterial.color.copy(anim.fogColor)
    fogMaterial.opacity = anim.fog * 0.5
    fogMaterial.size = 9 + anim.fog * 5
  }

  // 太阳 / 月亮
  if (sunSprite && sunCoreSprite) {
    const mat = sunSprite.material as THREE.SpriteMaterial
    const coreMat = sunCoreSprite.material as THREE.SpriteMaterial
    mat.color.copy(anim.sunColor)
    coreMat.color.copy(anim.sunColor)
    mat.opacity = anim.sun * 0.5
    coreMat.opacity = anim.sun * 0.85
    const pulse = 1 + Math.sin(elapsed * 0.45) * 0.02
    sunSprite.scale.setScalar(58 * pulse)
    sunCoreSprite.scale.setScalar(13 * pulse)
    // 夜里把太阳的位置抬高到更像月亮的地方
    const group = sunSprite.parent
    if (group) group.position.y = isNight.value ? 13.5 : 10.5
  }

  // 雷阵雨闪光
  if (weatherKind.value === 'thunder' && anim.rain > 0.5) {
    if (elapsed > nextFlashAt) {
      flash = 0.55 + Math.random() * 0.45
      nextFlashAt = elapsed + 3.2 + Math.random() * 6.5
    }
  }
  flash = Math.max(0, flash - dt * 3.4)

  // 相机：默认缓慢呼吸，可交互时跟随指针
  const cam = camera
  const baseX = interaction.pointerX * 1.8
  const baseY = 3.4 + interaction.pointerY * 1.1
  const breathe = Math.sin(elapsed * 0.22) * 0.12
  cam.position.x += (baseX - cam.position.x) * Math.min(1, dt * 3)
  cam.position.y += (baseY + breathe - cam.position.y) * Math.min(1, dt * 3)
  const targetZ = 20 + interaction.zoom * 5
  cam.position.z += (targetZ - cam.position.z) * Math.min(1, dt * 4)
  cam.lookAt(0, 3.1, 0)

  renderer.render(scene, cam)
}

/* ------------------------------ 生命周期 ------------------------------ */

const handleResize = (): void => {
  const el = containerRef.value
  if (!el || !renderer || !camera) return
  const w = el.clientWidth || 1
  const h = el.clientHeight || 1
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, props.pixelRatioCap)
  )
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  if (cloudMaterial)
    cloudMaterial.uniforms.uPixel.value = renderer.getPixelRatio()
}

const onPointerMove = (e: PointerEvent): void => {
  const el = containerRef.value
  if (!el || !props.controllable) return
  const rect = el.getBoundingClientRect()
  interaction.pointerX =
    ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
  interaction.pointerY = -(
    ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 -
    1
  )
}

const onPointerLeave = (): void => {
  interaction.pointerX = 0
  interaction.pointerY = 0
}

const onWheel = (e: WheelEvent): void => {
  if (!props.controllable) return
  e.preventDefault()
  interaction.zoomTarget = clampRange(
    interaction.zoomTarget + e.deltaY * 0.0016,
    -1.2,
    1.4
  )
}

const onVisibilityChange = (): void => {
  if (document.hidden) {
    pausedByHidden = true
    cancelAnimationFrame(rafId)
    rafId = 0
    return
  }
  if (pausedByHidden) {
    pausedByHidden = false
    lastFrameAt = 0
    rafId = requestAnimationFrame(frame)
  }
}

const frame = (now: number): void => {
  if (disposed) return
  rafId = requestAnimationFrame(frame)
  // 弹窗盖住背景时停帧（原因见 utils/bg-pause.ts）
  if (isBackgroundPaused()) {
    lastFrameAt = now
    return
  }
  // 装饰性背景按 30fps 渲染即可：玻璃面板的模糊重算次数随之减半
  if (!backgroundFrameDue(lastFrameAt, now)) return
  const dt = lastFrameAt
    ? clampRange((now - lastFrameAt) / 1000, 0.001, 0.09)
    : 0.016
  lastFrameAt = now
  interaction.zoom = lerpNum(
    interaction.zoom,
    interaction.zoomTarget,
    Math.min(1, dt * 5)
  )
  updateFrame(dt)
}

const buildScene = (): void => {
  const el = containerRef.value
  if (!el) return

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance'
  })
  renderer.setClearColor(0x000000, 0)
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  renderer.domElement.style.pointerEvents = 'none'
  el.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  scene.background = null

  camera = new THREE.PerspectiveCamera(50, 1, 0.1, 220)
  camera.position.set(0, 3.4, 20)
  camera.lookAt(0, 3.1, 0)

  dotTexture = makeDotTexture()
  puffTexture = makePuffTexture()
  glowTexture = makeGlowTexture()

  // 天空：全屏四边形，永远在最底层
  skyMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: anim.top },
      uMid: { value: anim.mid },
      uBottom: { value: anim.bottom },
      uFlash: { value: 0 },
      uTime: { value: 0 }
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    depthTest: false,
    depthWrite: false,
    transparent: false
  })
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMaterial)
  sky.frustumCulled = false
  sky.renderOrder = -100
  scene.add(sky)

  scene.add(createSun(glowTexture))
  proceduralCloudPoints = createCloudLayer(CLOUD_BASE, dotTexture)
  scene.add(proceduralCloudPoints)
  scene.add(createRainLayer())
  scene.add(createSnowLayer(dotTexture))
  scene.add(createFogLayer(dotTexture))

  void rebuildCloudLayer(props.cloudUrl)

  handleResize()
  resizeObserver = new ResizeObserver(handleResize)
  resizeObserver.observe(el)
  el.addEventListener('pointermove', onPointerMove)
  el.addEventListener('pointerleave', onPointerLeave)
  el.addEventListener('wheel', onWheel, { passive: false })
  document.addEventListener('visibilitychange', onVisibilityChange)

  // 外观切换（纯黑 / 纯白 / 跟随背景）时重新取色
  toneObserver = new MutationObserver(() => applyWeatherTarget())
  toneObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-ui-tone']
  })

  const now = new Date()
  isNight.value = now.getHours() < 6 || now.getHours() >= 19

  applyWeatherTarget()
  lastFrameAt = 0
  rafId = requestAnimationFrame(frame)
}

const disposeScene = (): void => {
  disposed = true
  cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  toneObserver?.disconnect()
  const el = containerRef.value
  el?.removeEventListener('pointermove', onPointerMove)
  el?.removeEventListener('pointerleave', onPointerLeave)
  el?.removeEventListener('wheel', onWheel)
  document.removeEventListener('visibilitychange', onVisibilityChange)

  scene?.traverse((obj: THREE.Object3D) => {
    const renderable = obj as THREE.Mesh & {
      material?: THREE.Material | THREE.Material[]
    }
    renderable.geometry?.dispose()
    const material = renderable.material
    if (Array.isArray(material)) material.forEach((m) => m.dispose())
    else material?.dispose()
  })
  assetCloudGeometry?.dispose()
  assetCloudMaterial?.dispose()
  assetCloudMaterial = null
  assetCloudGeometry = null
  proceduralCloudPoints = null
  rainGeometry?.dispose()
  snowGeometry?.dispose()
  dotTexture?.dispose()
  puffTexture?.dispose()
  glowTexture?.dispose()
  renderer?.dispose()
  renderer?.domElement?.remove()
  renderer = null
  scene = null
  camera = null
}

let refreshTimer = 0

onMounted(() => {
  buildScene()
  void refreshWeather()
  // 每 10 分钟刷新一次，跨城/天气变化能跟上
  refreshTimer = window.setInterval(() => void refreshWeather(), 10 * 60 * 1000)
})

onBeforeUnmount(() => {
  if (refreshTimer) window.clearInterval(refreshTimer)
  disposeScene()
})

/** 允许外部手动刷新（设置页/调试用） */
const previewKind = (kind: WeatherKind): void => {
  weatherKind.value = kind
  status.value = 'ready'
  applyWeatherTarget()
}

// 开发态挂到 window 上，方便在控制台/CDP 里逐个天气校对
if (import.meta.env.DEV) {
  ;(window as unknown as Record<string, unknown>).__weatherPreview = previewKind
}

defineExpose({ refresh: refreshWeather, preview: previewKind })
</script>

<style scoped lang="scss" src="./style.scss"></style>
