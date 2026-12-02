/** 天气场景的调参与调色板（纯常量，方便单独调） */
import type { WeatherKind } from '@src/utils/amap'

/* ------------------------------ 调参 ------------------------------ */

/** 云团点数（约 1.1 万，按屏幕面积再缩放） */
export const CLOUD_BASE = 9000
/** 雨线数量（每条雨线 = 2 个顶点） */
export const RAIN_COUNT = 2400
/** 雪点数 */
export const SNOW_COUNT = 1400
/** 低空雾团点数 */
export const FOG_COUNT = 620
/** 云团横向循环宽度，云点按此宽度取模循环，形成无缝漂移 */
export const CLOUD_SPAN = 78
/** 云团高度区间 */
export const CLOUD_Y_MIN = 7.4
export const CLOUD_Y_MAX = 13.2
/** 雨/雪的下落边界 */
export const SKY_TOP = 20
export const SKY_BOTTOM = -16

/* ------------------------------ 调色板 ------------------------------ */

export interface Palette {
  top: string
  mid: string
  bottom: string
  sun: string
  cloud: string
  rain: string
  snow: string
  fog: string
}

/** 每种天气的视觉权重（0..1 是目标透明度） */
export interface Weights {
  sun: number
  cloud: number
  rain: number
  snow: number
  fog: number
}

export const WEIGHTS: Record<WeatherKind, Weights> = {
  clear: { sun: 1, cloud: 0.34, rain: 0, snow: 0, fog: 0.04 },
  cloudy: { sun: 0.42, cloud: 0.72, rain: 0, snow: 0, fog: 0.08 },
  overcast: { sun: 0.06, cloud: 1, rain: 0, snow: 0, fog: 0.13 },
  rain: { sun: 0, cloud: 0.94, rain: 1, snow: 0, fog: 0.18 },
  thunder: { sun: 0, cloud: 1, rain: 1, snow: 0, fog: 0.22 },
  snow: { sun: 0.14, cloud: 0.82, rain: 0, snow: 1, fog: 0.12 },
  haze: { sun: 0.3, cloud: 0.36, rain: 0, snow: 0, fog: 1 }
}

/**
 * 每种天气下四层云的显隐权重：0 卷云 1 中云 2 积云 3 雨层云。
 * 切换天气时这些权重一起做插值，看上去是「云在重新堆叠」而不是整体淡入淡出。
 */
export const LAYER_WEIGHTS: Record<WeatherKind, [number, number, number, number]> = {
  clear: [0.95, 0.42, 0.14, 0],
  cloudy: [0.55, 0.95, 0.55, 0],
  overcast: [0.15, 0.78, 1, 0.38],
  rain: [0, 0.52, 1, 1],
  thunder: [0, 0.6, 1, 1],
  snow: [0.22, 0.72, 0.86, 0.16],
  haze: [0.38, 0.32, 0.26, 0.12]
}

/** 深色外观（默认）：偏夜色，跟应用「纯黑」主题一致 */
export const DARK_PALETTES: Record<WeatherKind, Palette> = {
  clear: {
    top: '#071228',
    mid: '#1a3f74',
    bottom: '#4d86bd',
    sun: '#ffd9a0',
    cloud: '#b8d2f2',
    rain: '#bcdfff',
    snow: '#ffffff',
    fog: '#8ea8c9'
  },
  cloudy: {
    top: '#0a141f',
    mid: '#22374f',
    bottom: '#4a6076',
    sun: '#d7e6f7',
    cloud: '#c6d5e6',
    rain: '#bcdfff',
    snow: '#ffffff',
    fog: '#93a6bb'
  },
  overcast: {
    top: '#0a0f15',
    mid: '#1d2833',
    bottom: '#3a4756',
    sun: '#9fb0c4',
    cloud: '#aab8c8',
    rain: '#bcdfff',
    snow: '#ffffff',
    fog: '#8d9cad'
  },
  rain: {
    top: '#070d13',
    mid: '#152330',
    bottom: '#2a3d4d',
    sun: '#7f93a8',
    cloud: '#8fa3b8',
    rain: '#c8e9ff',
    snow: '#ffffff',
    fog: '#7f93a8'
  },
  thunder: {
    top: '#05090e',
    mid: '#111c26',
    bottom: '#233342',
    sun: '#7086a0',
    cloud: '#7e93a9',
    rain: '#d2efff',
    snow: '#ffffff',
    fog: '#6f849b'
  },
  snow: {
    top: '#0b1526',
    mid: '#243a55',
    bottom: '#4d6a89',
    sun: '#dfeaf8',
    cloud: '#dbe7f5',
    rain: '#cfeeff',
    snow: '#ffffff',
    fog: '#a6b8cc'
  },
  haze: {
    top: '#181513',
    mid: '#3b352c',
    bottom: '#6d6250',
    sun: '#e6c9a0',
    cloud: '#c2b49c',
    rain: '#c3d7e6',
    snow: '#ffffff',
    fog: '#b9ac97'
  }
}

/** 浅色外观：粉蓝天空，跟「Mac 玻璃」主题搭 */
export const LIGHT_PALETTES: Record<WeatherKind, Palette> = {
  clear: {
    top: '#8ec4ef',
    mid: '#cfe6fa',
    bottom: '#ffe9c9',
    sun: '#fff3c4',
    cloud: '#ffffff',
    rain: '#bfe4ff',
    snow: '#ffffff',
    fog: '#e8f1fa'
  },
  cloudy: {
    top: '#a9c3da',
    mid: '#d7e4ef',
    bottom: '#eef2f5',
    sun: '#fff2d2',
    cloud: '#ffffff',
    rain: '#bfe4ff',
    snow: '#ffffff',
    fog: '#e4ecf3'
  },
  overcast: {
    top: '#9aa8b6',
    mid: '#c3ccd6',
    bottom: '#dfe4e8',
    sun: '#f0ead9',
    cloud: '#eef1f4',
    rain: '#bfe4ff',
    snow: '#ffffff',
    fog: '#d9e0e6'
  },
  rain: {
    top: '#7f93a6',
    mid: '#b7c6d4',
    bottom: '#d8e2ea',
    sun: '#e7e2d2',
    cloud: '#e6ecf2',
    rain: '#a8d8f7',
    snow: '#ffffff',
    fog: '#d2dce5'
  },
  thunder: {
    top: '#5f7285',
    mid: '#9fb0c0',
    bottom: '#c6d2dc',
    sun: '#d9d4c4',
    cloud: '#dbe4ec',
    rain: '#b6e2fb',
    snow: '#ffffff',
    fog: '#c8d4de'
  },
  snow: {
    top: '#9fc0dd',
    mid: '#d8e8f6',
    bottom: '#f2f7fb',
    sun: '#fff5d8',
    cloud: '#ffffff',
    rain: '#bfe4ff',
    snow: '#ffffff',
    fog: '#e6eef5'
  },
  haze: {
    top: '#b8ab96',
    mid: '#d8cfbe',
    bottom: '#ece5d8',
    sun: '#ffe2b0',
    cloud: '#efe8da',
    rain: '#c3d7e6',
    snow: '#ffffff',
    fog: '#e8dfcf'
  }
}


