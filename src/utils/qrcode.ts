import qrcode from 'qrcode-generator'

/**
 * 把文本编码成二维码，返回可直接放进 `<img src>` 的 data URL。
 *
 * 用 canvas 画而不是 `createSvgTag()`，因为 canvas 出来的 PNG 在任何主题下
 * 都能保持清晰的方形边界，也方便在小尺寸下保持 1:1 的像素对齐。
 *
 * @param text 要编码的内容（网易云扫码登录是 `https://music.163.com/login?codekey=xxx`）
 * @param pixels 输出图片边长（默认 220px，够 140px 展示位在 2x 屏上清晰）
 */
export function createQrDataUrl(text: string, pixels = 220): string {
  // typeNumber 0 = 自动选择版本；'M' 是网易云登录二维码常用的纠错等级
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()

  const modules = qr.getModuleCount()
  // 每个码点取整数像素，避免出现半像素导致的模糊
  const quiet = 2
  const cell = Math.max(2, Math.floor(pixels / (modules + quiet * 2)))
  const size = (modules + quiet * 2) * cell

  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前环境不支持 canvas')

  // 白底黑码：扫码器对纯黑白最敏感，也避免深色主题下反色二维码扫不出来
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = '#0f1115'
  for (let row = 0; row < modules; row++) {
    for (let col = 0; col < modules; col++) {
      if (!qr.isDark(row, col)) continue
      ctx.fillRect((col + quiet) * cell, (row + quiet) * cell, cell, cell)
    }
  }
  return canvas.toDataURL('image/png')
}
