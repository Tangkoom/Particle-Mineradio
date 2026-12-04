/** 从播放器 AnalyserNode 提取低频能量与节拍脉冲 */
export interface AudioPulse {
  bass: number
  beat: number
  update: (dt: number, isPlaying: boolean) => void
  dispose: () => void
}

export const createAudioPulse = (
  getAnalyser: () => AnalyserNode | null
): AudioPulse => {
  let analyser: AnalyserNode | null = null
  let freqData: Uint8Array | null = null
  let bass = 0
  let beat = 0
  let lastBass = 0
  let lastBeatAt = 0
  let pseudoPhase = 0

  const ensureAnalyser = (): void => {
    const node = getAnalyser()
    if (analyser !== node) {
      analyser = node
      freqData = node ? new Uint8Array(node.frequencyBinCount) : null
    }
  }

  const pseudoBass = (): number => {
    pseudoPhase += 0.016
    return (
      0.28 +
      0.3 * Math.abs(Math.sin(pseudoPhase * 1.7)) +
      0.18 * Math.abs(Math.sin(pseudoPhase * 0.9))
    )
  }

  return {
    get bass() {
      return bass
    },
    get beat() {
      return beat
    },
    update: (dt: number, isPlaying: boolean): void => {
      if (isPlaying) ensureAnalyser()

      let level: number
      if (analyser && freqData) {
        analyser.getByteFrequencyData(freqData as never)
        const count = Math.min(8, freqData.length)
        let sum = 0
        for (let i = 0; i < count; i++) sum += freqData[i]
        level = sum / (count * 255)
        if (level === 0) level = pseudoBass()
      } else {
        level = pseudoBass()
      }

      bass += (level - bass) * Math.min(1, dt * 8)

      const now = performance.now()
      const rising = bass - lastBass > 0.06 && bass > 0.18
      if (rising && now - lastBeatAt > 150) {
        beat = 1
        lastBeatAt = now
      }
      beat = Math.max(0, beat - dt * 3.2)
      lastBass = bass
    },
    dispose: (): void => {
      analyser = null
      freqData = null
    }
  }
}
