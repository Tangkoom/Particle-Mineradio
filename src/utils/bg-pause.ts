/**
 * 背景动画的「让路」判定。
 *
 * 设置/登录/账号这些弹窗都用了 `backdrop-filter` 做毛玻璃，打开时整块区域每帧都要重算模糊。
 * 如果背景 canvas 还在 60fps 重绘，合成器就得每帧重新采样整屏模糊 —— 实测这台机器会从 60fps
 * 掉到 3~5fps，滚弹窗都和幻灯片一样。
 *
 * 所以只要页面上有 `.dialog-content`（ComDialog 的根节点），就让背景动画停帧：
 * 画面停在最后一帧不影响观感，弹窗操作立刻恢复流畅。
 */

/** 是否有模态面板盖住背景 */
export const isBackgroundPaused = (): boolean =>
  document.querySelector('.dialog-content') !== null

/**
 * 背景画面的目标帧率。
 *
 * 即使没有弹窗，卡片/标题栏/播放条也都是 backdrop-filter 玻璃：背景一动，浏览器每帧
 * 都要重算一次模糊。背景 60fps 时天气场景只能跑到 47fps 左右；压到 30fps（纯装饰
 * 画面观感几乎无差）可把模糊重算次数减半。
 */
export const BACKGROUND_FPS = 30

/** 距离上一帧是否已经够久，够久才需要真的渲染这一帧 */
export const backgroundFrameDue = (lastAt: number, now: number): boolean =>
  now - lastAt >= 1000 / BACKGROUND_FPS - 1.5
