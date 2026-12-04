import * as THREE from 'three'
import lyricParticlesUrl from '@src/assets/lyric-particles.bin?url'
import { PARTICLE_FRAGMENT, PARTICLE_VERTEX } from './shaders'

export interface ParticleField {
  points: THREE.Points
  material: THREE.ShaderMaterial
  dispose: () => void
}

const binUrlCandidates = (): string[] => {
  const primary = lyricParticlesUrl
  const list = [primary, primary.split('?')[0]]
  return list.filter((url, index) => !!url && list.indexOf(url) === index)
}

const fetchParticleData = async (): Promise<Float32Array | null> => {
  for (const url of binUrlCandidates()) {
    try {
      if (typeof fetch !== 'function') return null
      const response = await fetch(url, { cache: 'reload' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const buffer = await response.arrayBuffer()
      if (buffer.byteLength < 20 || buffer.byteLength % 20 !== 0) {
        throw new Error('点云格式非法（长度不是 20 字节的整数倍）')
      }
      return new Float32Array(buffer)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[Lyrics] 粒子资源加载失败 ${url}: ${message}`)
    }
  }
  return null
}

const buildFallbackPoints = (count = 14000): Float32Array => {
  const data = new Float32Array(count * 5)
  for (let i = 0; i < count; i++) {
    const lane = Math.floor(Math.random() * 7)
    data[i * 5] = (Math.random() - 0.5) * 40
    data[i * 5 + 1] = 2.4 + (lane - 3) * 0.42 + (Math.random() - 0.5) * 0.5
    data[i * 5 + 2] = (Math.random() - 0.5) * 7
    data[i * 5 + 3] = i % 9 === 0 ? 2 : i % 4 === 0 ? 0 : 1
    data[i * 5 + 4] = Math.random()
  }
  return data
}

const buildGeometry = (data: Float32Array): THREE.BufferGeometry => {
  const count = Math.floor(data.length / 5)
  const positions = new Float32Array(count * 3)
  const kinds = new Float32Array(count)
  const seeds = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    positions[i * 3] = data[i * 5]
    positions[i * 3 + 1] = data[i * 5 + 1]
    positions[i * 3 + 2] = data[i * 5 + 2]
    kinds[i] = data[i * 5 + 3]
    seeds[i] = data[i * 5 + 4]
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('kind', new THREE.BufferAttribute(kinds, 1))
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1))
  return geometry
}

/** 背景粒子云：优先加载点云资源，失败时用程序化点云兜底 */
export const createParticleField = async (
  pixelRatio: number,
  colorA: string,
  colorB: string
): Promise<ParticleField> => {
  const data = (await fetchParticleData()) ?? buildFallbackPoints()
  const geometry = buildGeometry(data)
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixel: { value: pixelRatio },
      uBass: { value: 0 },
      uBeat: { value: 0 },
      uOpacity: { value: 0 },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) }
    },
    vertexShader: PARTICLE_VERTEX,
    fragmentShader: PARTICLE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  })
  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  points.renderOrder = 1
  return {
    points,
    material,
    dispose: () => {
      geometry.dispose()
      material.dispose()
      points.removeFromParent()
    }
  }
}
