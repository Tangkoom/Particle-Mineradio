import * as THREE from 'three'
import type { LyricTracker } from './lyric-tracker'

interface InteractionDeps {
  container: () => HTMLElement | null
  camera: () => THREE.PerspectiveCamera | null
  tracker: LyricTracker
  seek: (time: number) => void
  onInteract: () => void
}

const DRAG_FACTOR = 0.006
const CLICK_THRESHOLD = 6
const HOVER_THROTTLE = 60

/**
 * 歌词列的滚轮 / 拖拽 / 点击跳转 / 悬停。
 * 只负责把指针行为翻译成 tracker 的动作，渲染状态仍由 tracker 维护。
 */
export const attachInteractions = (deps: InteractionDeps): (() => void) => {
  const container = deps.container()
  if (!container) return () => undefined

  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  let dragging = false
  let pointerId = -1
  let lastY = 0
  let moved = 0
  let lastHoverAt = 0

  const lineIndexAt = (clientX: number, clientY: number): number => {
    const camera = deps.camera()
    if (!camera) return -1
    const rect = container.getBoundingClientRect()
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    )
    raycaster.setFromCamera(ndc, camera)
    return deps.tracker.hoveredIndex(raycaster)
  }

  const hoverAt = (clientX: number, clientY: number): void => {
    const now = performance.now()
    if (now - lastHoverAt < HOVER_THROTTLE) return
    lastHoverAt = now
    container.style.cursor = lineIndexAt(clientX, clientY) >= 0 ? 'pointer' : ''
  }

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    deps.onInteract()
    deps.tracker.scrollBy(event.deltaY * 0.01)
    hoverAt(event.clientX, event.clientY)
  }

  const onPointerDown = (event: PointerEvent): void => {
    deps.onInteract()
    dragging = true
    pointerId = event.pointerId
    lastY = event.clientY
    moved = 0
    container.setPointerCapture(pointerId)
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (!dragging) {
      hoverAt(event.clientX, event.clientY)
      return
    }
    const delta = lastY - event.clientY
    lastY = event.clientY
    moved += Math.abs(delta)
    deps.tracker.scrollBy(delta * DRAG_FACTOR)
    hoverAt(event.clientX, event.clientY)
  }

  const settle = (event: PointerEvent): void => {
    if (!dragging) return
    dragging = false
    if (pointerId >= 0 && container.hasPointerCapture(pointerId)) {
      container.releasePointerCapture(pointerId)
    }
    pointerId = -1
    if (moved < CLICK_THRESHOLD) {
      const index = lineIndexAt(event.clientX, event.clientY)
      const line = deps.tracker.lineAt(index)
      if (line) {
        deps.seek(line.time)
        deps.tracker.cancelReturn()
        return
      }
    }
    deps.tracker.scheduleReturn()
  }

  const onPointerLeave = (): void => {
    if (dragging) return
    container.style.cursor = ''
  }

  const options: AddEventListenerOptions = { passive: false }
  container.addEventListener('wheel', onWheel, options)
  container.addEventListener('pointerdown', onPointerDown)
  container.addEventListener('pointermove', onPointerMove)
  container.addEventListener('pointerup', settle)
  container.addEventListener('pointercancel', settle)
  container.addEventListener('pointerleave', onPointerLeave)

  return () => {
    container.removeEventListener('wheel', onWheel, options)
    container.removeEventListener('pointerdown', onPointerDown)
    container.removeEventListener('pointermove', onPointerMove)
    container.removeEventListener('pointerup', settle)
    container.removeEventListener('pointercancel', settle)
    container.removeEventListener('pointerleave', onPointerLeave)
  }
}
