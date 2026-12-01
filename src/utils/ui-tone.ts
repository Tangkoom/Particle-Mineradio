/**
 * 界面字体与背景的对比度适配。
 *
 * 背景是用户自己的图片 / 视频时，固定用白字会在浅色画面上糊成一片，
 * 所以这里先估算背景的平均亮度，再把结果写到 <html data-ui-tone>，
 * 由样式表里的 CSS 变量统一切换深色 / 浅色文字。
 */

export type UiTone = 'light' | 'dark'

/** 整体界面配色：纯黑 / 纯白 / 跟随背景 */
export type Appearance = 'dark' | 'light' | 'auto'

/** 平均亮度高于该阈值时背景视为「偏白」，文字转黑 */
const LIGHT_THRESHOLD = 0.52

/** 采样画布边长：只要平均值，几像素也足够，且能避免大图解码卡顿 */
const SAMPLE_SIZE = 24

export const luminanceToTone = (luminance: number): UiTone =>
  luminance > LIGHT_THRESHOLD ? 'light' : 'dark'

/** 用户在设置里选的配色策略，默认纯黑（与历史版本一致） */
let appearance: Appearance = 'dark'

/** 背景自身测出来的明暗，只在 appearance === 'auto' 时生效 */
let measuredTone: UiTone = 'dark'

/**
 * 把当前 tone 写到 <html> 上。
 *
 * 只切换属性而不是逐个改颜色，样式表里 `html[data-ui-tone='light']`
 * 重写 --ui-* 变量即可，动画过渡由 CSS 负责。
 */
export const applyUiTone = (tone: UiTone): void => {
  const root = document.documentElement
  if (root.dataset.uiTone === tone) return
  root.dataset.uiTone = tone
  // 同步给宿主窗口，方便原生层做标题栏等区域的跟随
  root.style.colorScheme = tone === 'light' ? 'light' : 'dark'
}

/** 按「配色策略 + 背景明暗」决定最终要用的 tone */
const syncTone = (): void => {
  applyUiTone(appearance === 'auto' ? measuredTone : appearance)
}

/** 切换整体配色（纯黑 / 纯白 / 跟随背景） */
export const setAppearance = (value: Appearance): void => {
  appearance = value
  syncTone()
}

/** 背景组件测出明暗后上报；没有背景时传 null 表示回到默认深色 */
export const setMeasuredTone = (tone: UiTone | null): void => {
  measuredTone = tone ?? 'dark'
  syncTone()
}

export const resetUiTone = (): void => setMeasuredTone(null)


/** 从 ImageData 算平均亮度（sRGB 加权，0~1） */
const averageLuminance = (
  data: Uint8ClampedArray,
  length: number
): number => {
  let total = 0
  let count = 0
  for (let i = 0; i < length; i += 4) {
    // 0.2126R + 0.7152G + 0.0722B，对人眼感知更接近
    total += (data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722) / 255
    count += 1
  }
  return count ? total / count : 0
}

const drawToSample = (
  source: CanvasImageSource,
  width: number,
  height: number
): number => {
  const canvas = document.createElement('canvas')
  canvas.width = SAMPLE_SIZE
  canvas.height = SAMPLE_SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 0
  ctx.drawImage(source, 0, 0, width, height, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
  const image = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
  return averageLuminance(image.data, image.data.length)
}

/**
 * 分析图片字节的平均亮度。
 *
 * 字节由 Rust 侧的 `read_media_bytes` 读入，走 Blob 就不会触发
 * asset 协议的跨域限制，画布也不会被污染。
 */
export const analyzeImageBytes = async (bytes: Uint8Array): Promise<number> => {
  const blob = new Blob([bytes as BlobPart])
  const bitmap = await createImageBitmap(blob)
  try {
    return drawToSample(bitmap, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}

/**
 * 采样视频当前帧的平均亮度；跨域污染画布时返回 null，调用方回退到手动设置。
 */
export const analyzeVideoFrame = (video: HTMLVideoElement): number | null => {
  if (!video.videoWidth || !video.videoHeight) return null
  try {
    return drawToSample(video, video.videoWidth, video.videoHeight)
  } catch {
    return null
  }
}
