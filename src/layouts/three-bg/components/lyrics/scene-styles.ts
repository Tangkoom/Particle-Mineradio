export interface SceneLyricStyle {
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
export const SCENE_STYLES: Record<number, SceneLyricStyle> = {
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

export const resolveSceneStyle = (theme: number): SceneLyricStyle =>
  SCENE_STYLES[theme] ?? SCENE_STYLES[5]
