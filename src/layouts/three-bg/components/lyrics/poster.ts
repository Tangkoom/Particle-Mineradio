import * as THREE from 'three'
import type { NeteaseSong } from '@src/utils/netease'
import { PLANE_VERTEX, POSTER_FRAGMENT } from './shaders'
import type { SceneLyricStyle } from './scene-styles'

export interface PosterFrame {
  dt: number
  elapsed: number
  bass: number
  beat: number
  opacity: number
  parallaxX: number
  parallaxY: number
  camera: THREE.PerspectiveCamera
}

/** 屏幕坐标（CSS px）下的海报外框，用于让控制台与海报同宽 */
export interface PosterRect {
  left: number
  right: number
  top: number
  bottom: number
}

export interface PosterController {
  setStyle: (style: SceneLyricStyle, aspect: number) => void
  showSong: (song: NeteaseSong | null) => void
  update: (frame: PosterFrame) => void
  projectRect: (
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) => PosterRect | null
  dispose: () => void
}

const WIDTH = 7
const HEIGHT = 8.6
const TEXTURE_SIZE = 1024
/** 海报右缘固定在画面宽度的这个比例上，随窗口比例自适应 */
const RIGHT_ANCHOR = 0.86
const CAMERA_Z = 16
const FOV = 50
const HALO_SIZE = 256
/** 四边渐隐的过渡带占比：照片在这里化进星空 */

const FONT_FAMILY = 'harmonyos, "Microsoft YaHei", "PingFang SC", sans-serif'

/**
 * 右侧海报：一张被光打亮的照片，四边用 alpha 渐隐化进星空。
 * 没有边框、没有纸张、没有文字——信息交给下方控制台。
 */
export const createPoster = (stage: THREE.Group): PosterController => {
  const root = new THREE.Group()
  const billboard = new THREE.Group()
  root.add(billboard)
  stage.add(root)

  const canvas = document.createElement('canvas')
  canvas.width = TEXTURE_SIZE
  canvas.height = TEXTURE_SIZE
  const ctx = canvas.getContext('2d')
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter

  const haloCanvas = document.createElement('canvas')
  haloCanvas.width = HALO_SIZE
  haloCanvas.height = HALO_SIZE
  const haloTexture = new THREE.CanvasTexture(haloCanvas)
  haloTexture.minFilter = THREE.LinearFilter
  haloTexture.magFilter = THREE.LinearFilter

  const buildHalo = (): void => {
    const haloCtx = haloCanvas.getContext('2d')
    if (!haloCtx) return
    const half = HALO_SIZE / 2
    haloCtx.clearRect(0, 0, HALO_SIZE, HALO_SIZE)
    const gradient = haloCtx.createRadialGradient(
      half,
      half,
      HALO_SIZE * 0.18,
      half,
      half,
      half
    )
    gradient.addColorStop(0, 'rgba(255,255,255,0.24)')
    gradient.addColorStop(0.55, 'rgba(255,255,255,0.06)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    haloCtx.fillStyle = gradient
    haloCtx.fillRect(0, 0, HALO_SIZE, HALO_SIZE)
    haloTexture.needsUpdate = true
  }
  buildHalo()

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: haloTexture,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending
    })
  )
  halo.scale.set(WIDTH * 1.2, HEIGHT * 1.15, 1)
  halo.position.z = -0.5
  halo.renderOrder = 1
  billboard.add(halo)

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uTime: { value: 0 },
      uOpacity: { value: 0.96 },
      uSize: { value: new THREE.Vector2(WIDTH, HEIGHT) },
      uRadius: { value: 0.34 },
      uAccent: { value: new THREE.Color('#7fe8ff') }
    },
    vertexShader: PLANE_VERTEX,
    fragmentShader: POSTER_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: false
  })

  const geometry = new THREE.PlaneGeometry(WIDTH, HEIGHT)
  const plane = new THREE.Mesh(geometry, material)
  plane.renderOrder = 3
  billboard.add(plane)

  /** 用封面铺满画布，再叠颗粒、暗部与四边渐隐 */
  const drawCoverTexture = (
    song: NeteaseSong | null,
    image: HTMLImageElement | null
  ): void => {
    if (!ctx) return
    const size = TEXTURE_SIZE
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.clearRect(0, 0, size, size)

    if (image && image.width > 0 && image.height > 0) {
      const scale = Math.max(size / image.width, size / image.height)
      const drawW = image.width * scale
      const drawH = image.height * scale
      ctx.save()
      ctx.filter = 'saturate(0.95) contrast(1.05) brightness(1.12)'
      ctx.drawImage(image, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH)
      ctx.restore()
    } else {
      const base = ctx.createLinearGradient(0, 0, size, size)
      base.addColorStop(0, '#16222f')
      base.addColorStop(0.55, '#0c141d')
      base.addColorStop(1, '#06090e')
      ctx.fillStyle = base
      ctx.fillRect(0, 0, size, size)

      const glyph = (song?.name?.trim().charAt(0) || '♪').toUpperCase()
      ctx.fillStyle = 'rgba(226,238,250,0.28)'
      ctx.font = `500 ${Math.round(size * 0.2)}px ${FONT_FAMILY}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(glyph, size / 2, size / 2)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
    }

    // 纸面颗粒，压掉数字图片的塑料感
    for (let i = 0; i < 16000; i += 1) {
      const x = Math.random() * size
      const y = Math.random() * size
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.02})`
      ctx.fillRect(x, y, 1.2, 1.2)
    }

    // 底部压暗，让下方的控制台文字有依靠
    const scrim = ctx.createLinearGradient(0, size * 0.62, 0, size)
    scrim.addColorStop(0, 'rgba(0,0,0,0)')
    scrim.addColorStop(1, 'rgba(0,0,0,0.48)')
    ctx.save()
    ctx.globalCompositeOperation = 'source-atop'
    ctx.fillStyle = scrim
    ctx.fillRect(0, size * 0.62, size, size * 0.38)
    ctx.restore()

    // 四边渐隐 + 椭圆收角：照片先被一层横向、纵向的软带削掉直边，
    // 再用一团椭圆把四个角收掉，于是它从星空里浮出来，而不是贴在上面
    if (ctx) {
      const size = TEXTURE_SIZE
      const mask = (horizontal: boolean): CanvasGradient =>
        horizontal
          ? ctx.createLinearGradient(0, 0, size, 0)
          : ctx.createLinearGradient(0, 0, 0, size)
      const stops: Array<[number, string]> = [
        [0, 'rgba(0,0,0,0)'],
        [0.12, 'rgba(0,0,0,1)'],
        [0.88, 'rgba(0,0,0,1)'],
        [1, 'rgba(0,0,0,0)']
      ]

      ctx.save()
      ctx.globalCompositeOperation = 'destination-in'
      for (const horizontal of [false, true]) {
        const gradient = mask(horizontal)
        stops.forEach(([offset, color]) => gradient.addColorStop(offset, color))
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, size, size)
      }
      const round = ctx.createRadialGradient(
        size * 0.5,
        size * 0.46,
        size * 0.24,
        size * 0.5,
        size * 0.46,
        size * 0.72
      )
      round.addColorStop(0, 'rgba(0,0,0,1)')
      round.addColorStop(0.7, 'rgba(0,0,0,0.9)')
      round.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = round
      ctx.fillRect(0, 0, size, size)
      ctx.restore()
    }

    texture.needsUpdate = true
  }

  const paintPlaceholder = (): void => {
    drawCoverTexture(null, null)
  }
  paintPlaceholder()

  let baseY = 3.4
  let coverKey = ''
  let coverToken = 0
  let disposed = false

  const showSong = (song: NeteaseSong | null): void => {
    const url = song?.coverUrl ?? ''
    const key = `${url}|${song?.name ?? ''}`
    if (key === coverKey) return
    coverKey = key
    const token = ++coverToken
    drawCoverTexture(song, null)
    if (!url) return
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = (): void => {
      if (token !== coverToken || disposed) return
      drawCoverTexture(song, image)
    }
    image.onerror = (): void => {
      if (token !== coverToken || disposed) return
      drawCoverTexture(song, null)
    }
    image.src = url
  }

  const setStyle = (style: SceneLyricStyle, aspect: number): void => {
    material.uniforms.uAccent.value.set(style.particleA)
    halo.material.color.set(style.particleA)

    const z = style.z + 0.4
    const distance = Math.max(1, CAMERA_Z - z)
    const halfHeight = Math.tan((FOV * Math.PI) / 360) * distance
    const halfWidth = halfHeight * Math.max(0.6, aspect)
    const x = halfWidth * RIGHT_ANCHOR - WIDTH / 2

    baseY = style.y + 0.9
    root.position.set(x, baseY, z)
  }

  const update = (frame: PosterFrame): void => {
    const { elapsed, camera } = frame
    root.position.y = baseY + Math.sin(elapsed * 0.5) * 0.08
    billboard.lookAt(camera.position)
    billboard.rotateY(
      Math.sin(elapsed * 0.24) * 0.022 + frame.parallaxX * 0.045
    )
    billboard.rotateX(-frame.parallaxY * 0.03)

    halo.material.opacity = 0.05 + frame.bass * 0.035

    material.uniforms.uTime.value = elapsed
    material.uniforms.uOpacity.value = 0.78 + frame.opacity * 0.22
  }

  const projectRect = (
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ): PosterRect | null => {
    if (!width || !height) return null
    billboard.updateWorldMatrix(true, false)
    const point = new THREE.Vector3()
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        point
          .set((sx * WIDTH) / 2, (sy * HEIGHT) / 2, 0)
          .applyMatrix4(billboard.matrixWorld)
          .project(camera)
        const px = (point.x * 0.5 + 0.5) * width
        const py = (-point.y * 0.5 + 0.5) * height
        minX = Math.min(minX, px)
        maxX = Math.max(maxX, px)
        minY = Math.min(minY, py)
        maxY = Math.max(maxY, py)
      }
    }
    return { left: minX, right: maxX, top: minY, bottom: maxY }
  }

  const dispose = (): void => {
    disposed = true
    coverToken += 1
    coverKey = ''
    root.removeFromParent()
    geometry.dispose()
    material.dispose()
    texture.dispose()
    haloTexture.dispose()
    halo.material.dispose()
  }

  return { setStyle, showSong, update, projectRect, dispose }
}
