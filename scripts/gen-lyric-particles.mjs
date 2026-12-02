/**
 * 生成歌词舞台用的粒子点云：src/assets/lyric-particles.bin
 *
 * 二进制格式与骷髅 / 天气点云保持一致（每点 5 个 float32 = x, y, z, kind, seed），
 * lyrics/index.vue 直接复用同一套反序列化方式：
 *   kind: 0 环境尘埃  1 星河主体  2 高亮火花
 *   seed: 0..1，着色器里用来做速度、大小、闪烁扰动
 *
 * 构图（相机在 z≈16、看向 y≈2.2 的歌词带）：
 *   - 星河主体集中在 y≈2.4 的分层带状区域，横向铺满画面，配合着色器做水平流动；
 *   - 环境尘埃铺在更大的空间里，做景深感；
 *   - 火花靠近歌词带，向上漂移。
 *
 * 用法：node scripts/gen-lyric-particles.mjs [输出路径]
 */

import { Buffer } from 'node:buffer'
import { mkdirSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outFile = resolve(
  process.argv[2] || resolve(__dirname, '../src/assets/lyric-particles.bin')
)

/** 固定随机种子，保证每次生成的文件完全一致（可复现） */
const SEED = 20261203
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

const gaussian = () => {
  let u = 0
  let v = 0
  while (u === 0) u = rng()
  while (v === 0) v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

const lerp = (a, b, t) => a + (b - a) * t
const clamp = (v, min, max) => (v < min ? min : v > max ? max : v)

/** 星河带中心高度，与歌词组的 y 保持一致 */
const BAND_Y = 2.4
/** 横向铺开宽度，和着色器里的取模宽度一致 */
const SPAN = 40

/* ------------------------------ 三类粒子 ------------------------------ */

const points = []

/** 星河主体：7 条轻微错落的“车道”，每条用高斯抖动做絮状边缘 */
const RIVER_LANES = 7
const RIVER_COUNT = 26000
for (let i = 0; i < RIVER_COUNT; i++) {
  const lane = Math.floor(rng() * RIVER_LANES)
  const laneY = BAND_Y + (lane - (RIVER_LANES - 1) / 2) * 0.42
  const x = lerp(-SPAN / 2, SPAN / 2, rng())
  // 车道内的高斯抖动 + 少量横向拉伸的起伏，避免一条直带
  const y = laneY + gaussian() * 0.16 + Math.sin(x * 0.22 + lane) * 0.10
  const z = gaussian() * 2.1 - 0.4
  // 两端渐隐，避免星河在画面边缘生硬截断
  const edge = 1 - Math.abs(x) / (SPAN / 2)
  if (rng() > 0.35 + edge * 0.65) continue
  points.push(x, y, clamp(z, -5.5, 4.5), 1, rng())
}

/** 环境尘埃：更大空间里的稀疏点，制造景深与漂浮感 */
const DUST_COUNT = 16000
for (let i = 0; i < DUST_COUNT; i++) {
  const x = lerp(-SPAN * 0.6, SPAN * 0.6, rng())
  const y = lerp(-2.5, 10.5, rng())
  const z = lerp(-10, 3.5, rng())
  // 越靠中间越密，边缘稀疏
  const dx = x / (SPAN * 0.6)
  const dy = (y - 4) / 6.5
  const falloff = clamp(1 - Math.sqrt(dx * dx + dy * dy) * 0.9, 0, 1)
  if (rng() > 0.25 + falloff * 0.75) continue
  points.push(x, y, z, 0, rng())
}

/** 高亮火花：贴着歌词带，着色器里会缓慢上升 */
const SPARK_COUNT = 2800
for (let i = 0; i < SPARK_COUNT; i++) {
  const x = lerp(-SPAN * 0.45, SPAN * 0.45, rng())
  const y = BAND_Y + gaussian() * 1.1
  const z = lerp(-2.5, 2.5, rng())
  points.push(x, clamp(y, -0.5, 8), z, 2, rng())
}

/* ------------------------------ 写出 ------------------------------ */

const array = Float32Array.from(points)
mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, Buffer.from(array.buffer))

const total = array.length / 5
console.log(
  `歌词粒子：${total} 点，${(array.byteLength / 1024 / 1024).toFixed(2)} MB → ${outFile}`
)
