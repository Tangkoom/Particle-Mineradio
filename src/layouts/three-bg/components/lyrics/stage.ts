import * as THREE from 'three'
import { backgroundFrameDue, isBackgroundPaused } from '@src/utils/bg-pause'
import type { usePlayerStore } from '@src/stores/player'
import { createAudioPulse } from './audio-pulse'
import { createLyricTracker, type LyricTracker } from './lyric-tracker'
import { createParticleField, type ParticleField } from './particles'
import { createPoster, type PosterController } from './poster'
import { resolveSceneStyle, type SceneLyricStyle } from './scene-styles'
import { attachInteractions } from './interactions'

type PlayerStore = ReturnType<typeof usePlayerStore>

export interface StageOptions {
  container: () => HTMLElement | null
  playerStore: PlayerStore
  theme: () => number
  controllable: () => boolean
  is3d: () => boolean
  onInteract: () => void
  emptyText: () => string
}

export interface LyricsStage {
  mount: () => Promise<void>
  destroy: () => void
  applyStyle: () => void
}

const CAMERA_POSITION = new THREE.Vector3(0, 3.1, 16)
const CAMERA_LOOK_AT = new THREE.Vector3(0, 2.5, 0)

const songKeyOf = (
  song: { provider?: string; mid?: string; id?: number } | null
): string => (song ? `${song.provider ?? ''}:${song.mid || song.id}` : '')

export const createLyricsStage = (options: StageOptions): LyricsStage => {
  const playerStore = options.playerStore
  const tracker: LyricTracker = createLyricTracker()
  const audio = createAudioPulse(() => playerStore.getAnalyser())

  let renderer: THREE.WebGLRenderer | null = null
  let scene: THREE.Scene | null = null
  let stage: THREE.Group | null = null
  let camera: THREE.PerspectiveCamera | null = null
  let particles: ParticleField | null = null
  let poster: PosterController | null = null
  let detachInteractions: (() => void) | null = null
  let resizeObserver: ResizeObserver | null = null
  let rafId: number | null = null
  let destroyed = false
  let lastFrameTime = 0
  let elapsed = 0
  let lastSongKey = ''
  let globalOpacity = 0.6
  let pointerX = 0
  let pointerY = 0
  let parallaxX = 0
  let parallaxY = 0
  let tiltY = 0
  let tiltX = 0
  let style: SceneLyricStyle = resolveSceneStyle(options.theme())

  const applyStyle = (): void => {
    style = resolveSceneStyle(options.theme())
    tracker.setStyle(style)
    // 歌词占据画面左半边：整块歌词列更靠左，宽度也放大
    tracker.group.position.set(-5.4, style.y - 0.15, style.z)
    if (poster && camera) poster.setStyle(style, camera.aspect)
    if (particles) {
      ;(particles.material.uniforms.uColorA.value as THREE.Color).set(
        style.particleA
      )
      ;(particles.material.uniforms.uColorB.value as THREE.Color).set(
        style.particleB
      )
      particles.points.position.y = style.y - 2.4
    }
    syncDock()
  }

  /**
   * 把海报在屏幕上的外框同步给 DOM：右下角那块控制台与海报同宽、
   * 左边缘对齐，于是它读起来是海报的说明文字，而不是一条通栏播放器。
   */
  const syncDock = (): void => {
    const container = options.container()
    if (!container || !poster || !camera) return
    const rect = poster.projectRect(
      camera,
      container.clientWidth,
      container.clientHeight
    )
    if (!rect) return
    container.style.setProperty('--dock-left', `${rect.left.toFixed(1)}px`)
    container.style.setProperty(
      '--dock-width',
      `${Math.max(160, rect.right - rect.left).toFixed(1)}px`
    )
  }

  const onPointerMove = (event: PointerEvent): void => {
    const container = options.container()
    if (!container) return
    const rect = container.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    pointerX = ((event.clientX - rect.left) / rect.width) * 2 - 1
    pointerY = -(((event.clientY - rect.top) / rect.height) * 2 - 1)
  }

  const onResize = (): void => {
    const container = options.container()
    if (!container || !renderer || !camera) return
    const width = container.clientWidth
    const height = container.clientHeight
    if (!width || !height) return
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.setSize(width, height)
    if (particles) {
      particles.material.uniforms.uPixel.value = renderer.getPixelRatio()
    }
    if (poster) poster.setStyle(style, camera.aspect)
    syncDock()
  }

  const animate = (): void => {
    rafId = requestAnimationFrame(animate)
    if (isBackgroundPaused() || !renderer || !scene || !camera) return

    const now = performance.now()
    if (!backgroundFrameDue(lastFrameTime, now)) return
    const dt = Math.min(0.1, (now - lastFrameTime) / 1000) || 0.016
    lastFrameTime = now
    elapsed += dt

    const song = playerStore.current
    const key = songKeyOf(song)
    if (key && key !== lastSongKey) {
      lastSongKey = key
      if (song) {
        void tracker.load(song, options.emptyText())
        poster?.showSong(song)
      }
    } else if (!key && lastSongKey) {
      lastSongKey = ''
      tracker.clear()
      poster?.showSong(null)
    }

    if (tracker.lines.length) {
      const audioEl = playerStore.getAudioElement()
      const time =
        audioEl && Number.isFinite(audioEl.currentTime)
          ? audioEl.currentTime
          : playerStore.currentTime
      tracker.sync(time, dt, {
        bass: audio.bass,
        beat: audio.beat,
        is3d: options.is3d(),
        controllable: options.controllable()
      })
    }

    audio.update(dt, playerStore.isPlaying)

    const targetOpacity = options.controllable() ? 1 : 0.9
    globalOpacity += (targetOpacity - globalOpacity) * Math.min(1, dt * 2.4)

    if (particles) {
      const uniforms = particles.material.uniforms
      uniforms.uTime.value = elapsed
      uniforms.uBass.value = audio.bass
      uniforms.uBeat.value = audio.beat
      uniforms.uOpacity.value =
        globalOpacity * style.particleOpacity * (0.85 + audio.bass * 0.35)
    }

    poster?.update({
      dt,
      elapsed,
      bass: audio.bass,
      beat: audio.beat,
      opacity: globalOpacity,
      parallaxX,
      parallaxY,
      camera
    })

    const container = options.container()
    if (container) container.style.setProperty('--beat', audio.beat.toFixed(3))

    // ===== 视角视差 =====
    const targetX = options.controllable()
      ? pointerX
      : Math.sin(elapsed * 0.16) * 0.3
    const targetY = options.controllable()
      ? pointerY
      : Math.sin(elapsed * 0.11) * 0.2
    parallaxX += (targetX - parallaxX) * Math.min(1, dt * 2.2)
    parallaxY += (targetY - parallaxY) * Math.min(1, dt * 2.2)
    if (stage) {
      stage.rotation.y = parallaxX * 0.045
      stage.rotation.x = -0.015 - parallaxY * 0.025
    }

    // 外层始终朝向相机：2D 歌词保持完全平整，不随场景旋转产生透视
    tracker.group.updateWorldMatrix(true, false)
    tracker.group.lookAt(camera.position)

    const targetTiltY = options.is3d() ? 0.36 + style.tiltY : 0
    const targetTiltX = options.is3d() ? style.tiltX : 0
    tiltY += (targetTiltY - tiltY) * Math.min(1, dt * 6)
    tiltX += (targetTiltX - tiltX) * Math.min(1, dt * 6)
    tracker.setTilt(tiltY, tiltX)

    renderer.render(scene, camera)
  }

  const mount = async (): Promise<void> => {
    const container = options.container()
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

    const loaded = await createParticleField(
      renderer.getPixelRatio(),
      style.particleA,
      style.particleB
    )
    if (destroyed) {
      loaded.dispose()
      return
    }
    particles = loaded
    stage.add(particles.points)

    stage.add(tracker.group)
    poster = createPoster(stage)
    applyStyle()

    detachInteractions = attachInteractions({
      container: options.container,
      camera: () => camera,
      tracker,
      seek: (time) => playerStore.seek(time),
      onInteract: options.onInteract
    })
    container.addEventListener('pointermove', onPointerMove)

    resizeObserver = new ResizeObserver(onResize)
    resizeObserver.observe(container)

    rafId = requestAnimationFrame(animate)
  }

  const destroy = (): void => {
    destroyed = true
    if (rafId !== null) cancelAnimationFrame(rafId)
    rafId = null
    detachInteractions?.()
    detachInteractions = null
    options.container()?.removeEventListener('pointermove', onPointerMove)
    resizeObserver?.disconnect()
    resizeObserver = null

    tracker.dispose()
    poster?.dispose()
    poster = null
    particles?.dispose()
    particles = null
    audio.dispose()

    if (renderer) {
      const container = options.container()
      if (renderer.domElement.parentNode === container) {
        container?.removeChild(renderer.domElement)
      }
      renderer.dispose()
    }
    renderer = null
    scene = null
    stage = null
    camera = null
  }

  return { mount, destroy, applyStyle }
}
