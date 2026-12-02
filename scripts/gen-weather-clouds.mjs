/**
 * 生成天气背景用的云团点云：src/assets/weather-clouds.bin
 *
 * 二进制格式与骷髅点云保持一致（每点 5 个 float32 = x, y, z, kind, seed），
 * 这样 weather.vue 可以直接复用 skull-head.vue 那套反序列化 + BufferAttribute 的写法：
 *   kind: 0 卷云（高空薄云） 1 中云 2 积云 3 雨层云
 *   seed: 0..1，着色器里用来做点大小/透明度扰动
 *
 * 生成方式是「体积密度采样」：每一层先布若干团簇，再在团簇包围盒里撒候选点，
 * 用 3D 值噪声 fbm 决定保留概率 —— 保留率高的区域密、低的区域稀，天然带出云的絮状边缘。
 *
 * 用法：node scripts/gen-weather-clouds.mjs [输出路径]
 */

import { Buffer } from 'node:buffer'
import { mkdirSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outFile = resolve(process.argv[2] || resolve(__dirname, '../src/assets/weather-clouds.bin'))

/** 固定随机种子，保证每次生成的文件完全一致（可复现） */
const SEED = 20261202
const rng = (() => {
  let a = SEED >>> 0
  return () => {
    a += 0x6d2b79f5
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
})()

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (t) => t * t * (3 - 2 * t)

/** 32 位整数哈希 → 0..1 */
const hash3 = (x, y, z) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** 3D 值噪声（三线性插值 + smoothstep） */
const valueNoise = (x, y, z) => {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  const tx = smooth(x - xi)
  const ty = smooth(y - yi)
  const tz = smooth(z - zi)
  const c000 = hash3(xi, yi, zi)
  const c100 = hash3(xi + 1, yi, zi)
  const c010 = hash3(xi, yi + 1, zi)
  const c110 = hash3(xi + 1, yi + 1, zi)
  const c001 = hash3(xi, yi, zi + 1)
  const c101 = hash3(xi + 1, yi, zi + 1)
  const c011 = hash3(xi, yi + 1, zi + 1)
  const c111 = hash3(xi + 1, yi + 1, zi + 1)
  const x00 = lerp(c000, c100, tx)
  const x10 = lerp(c010, c110, tx)
  const x01 = lerp(c001, c101, tx)
  const x11 = lerp(c011, c111, tx)
  return lerp(lerp(x00, x10, ty), lerp(x01, x11, ty), tz)
}

/** 4 阶 fbm，输出大约 0..1 */
const fbm = (x, y, z, octaves = 4) => {
  let sum = 0
  let amp = 0.5
  let freq = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, y * freq, z * freq) * amp
    norm += amp
    amp *= 0.5
    freq *= 2.07
  }
  return sum / norm
}

const gaussian = () => {
  let u = 0
  let v = 0
  while (u === 0) u = rng()
  while (v === 0) v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

/* ------------------------------ 云层定义 ------------------------------ */

const SPAN = 96 // 横向铺开宽度，和着色器里的取模宽度一致

/**
 * 每层参数：
 *  yRange   垂直范围
 *  puffs    团簇数量
 *  radius   单团半径
 *  count    目标点数
 *  scale    噪声采样频率（越小越"大块"，越大越碎）
 *  stretch  噪声各轴拉伸，卷云靠拉伸做丝状
 *  threshold 保留阈值（越低越密）
 *  flatTop  顶部压扁系数，积云/雨层云更有"盖"的感觉
 */
const LAYERS = [
  {
    kind: 0,
    yRange: [13.6, 17.2],
    puffs: 16,
    radius: [3.2, 5.4],
    count: 22000,
    scale: 0.11,
    stretch: [0.32, 1.5, 0.62],
    threshold: 0.5,
    flatTop: 0.86
  },
  {
    kind: 1,
    yRange: [9.2, 13.2],
    puffs: 20,
    radius: [3.4, 6.2],
    count: 30000,
    scale: 0.2,
    stretch: [0.72, 1.15, 0.82],
    threshold: 0.42,
    flatTop: 0.95
  },
  {
    kind: 2,
    yRange: [5.4, 10.8],
    puffs: 24,
    radius: [3.8, 7.4],
    count: 42000,
    scale: 0.26,
    stretch: [1, 0.82, 1],
    threshold: 0.34,
    flatTop: 0.78
  },
  {
    kind: 3,
    yRange: [8.4, 14.4],
    puffs: 18,
    radius: [6.5, 10],
    count: 28000,
    scale: 0.15,
    stretch: [0.55, 1.9, 0.6],
    threshold: 0.3,
    flatTop: 1
  }
]

/* ------------------------------ 采样 ------------------------------ */

const buildLayer = (layer) => {
  const points = []
  const [yMin, yMax] = layer.yRange

  // 团簇：横向均布 + 随机纵向/纵深，避免规律感
  const puffs = []
  for (let i = 0; i < layer.puffs; i++) {
    const x = (i / layer.puffs) * SPAN + (rng() - 0.5) * (SPAN / layer.puffs) * 1.6
    const y = lerp(yMin, yMax, 0.25 + rng() * 0.7)
    const z = -20 + rng() * 24
    const r = lerp(layer.radius[0], layer.radius[1], rng())
    puffs.push({ x, y, z, r })
  }

  let guard = 0
  while (points.length / 5 < layer.count && guard < layer.count * 60) {
    guard++
    const puff = puffs[Math.floor(rng() * puffs.length)]
    // 团内高斯分布：中间密、边缘稀
    const px = puff.x + gaussian() * puff.r * 0.72
    const py = puff.y + gaussian() * puff.r * 0.42
    const pz = puff.z + gaussian() * puff.r * 0.55

    // 团外一点点也保留，用来做拖尾
    const dx = (px - puff.x) / puff.r
    const dz = (pz - puff.z) / puff.r
    const dy = (py - puff.y) / (puff.r * 0.6)
    const falloff = clamp01(1 - Math.sqrt(dx * dx + dy * dy + dz * dz) * 0.55)
    if (falloff <= 0) continue

    // 顶部压扁：越接近该层顶部，密度衰减越快
    const topRatio = clamp01((py - yMin) / Math.max(0.001, yMax - yMin))
    const topFade = topRatio > layer.flatTop ? clamp01(1 - (topRatio - layer.flatTop) / (1 - layer.flatTop)) : 1

    const [sx, sy, sz] = layer.stretch
    const n = fbm(px * layer.scale * sx, py * layer.scale * sy, pz * layer.scale * sz, 4)
    const density = n * falloff * topFade

    if (rng() < density * 1.35 - layer.threshold * 0.55) {
      points.push(px, py, pz, layer.kind, rng())
    }
  }

  return points
}

/* ------------------------------ 写出 ------------------------------ */

const chunks = []
let total = 0
for (const layer of LAYERS) {
  const start = Date.now()
  const pts = buildLayer(layer)
  const chunk = Float32Array.from(pts)
  chunks.push(chunk)
  const n = chunk.length / 5
  total += n
  console.log(`层 ${layer.kind}: ${n} 点  ${Date.now() - start} ms`)
}

const array = new Float32Array(total * 5)
let offset = 0
for (const chunk of chunks) {
  array.set(chunk, offset)
  offset += chunk.length
}
mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, Buffer.from(array.buffer))

console.log(`总计 ${total} 点，${(array.byteLength / 1024 / 1024).toFixed(2)} MB → ${outFile}`)
