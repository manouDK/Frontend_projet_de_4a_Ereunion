import { useEffect, useState } from 'react'

const RATES = [1, 1.5, 2] as const

/**
 * Lecture simulée de l'enregistrement : pas encore de vrai fichier audio/vidéo,
 * le temps avance à la vitesse choisie. Le backend fournira l'URL du média.
 */
export function usePlayback(durationSec: number, startAt: number) {
  const [time, setTime] = useState(startAt)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState<(typeof RATES)[number]>(1)

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      setTime((t) => {
        const next = t + 0.25 * rate
        if (next >= durationSec) {
          setPlaying(false)
          return durationSec
        }
        return next
      })
    }, 250)
    return () => window.clearInterval(timer)
  }, [playing, rate, durationSec])

  const seek = (sec: number) => setTime(Math.min(durationSec, Math.max(0, sec)))
  const cycleRate = () => setRate((r) => RATES[(RATES.indexOf(r) + 1) % RATES.length]!)

  return { time, playing, setPlaying, rate, cycleRate, seek }
}
