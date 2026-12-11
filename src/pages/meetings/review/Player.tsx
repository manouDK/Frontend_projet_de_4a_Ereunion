import { Captions, Maximize, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { MinuteBlock, ReviewData } from '@/api/types'
import { solidBg } from '@/components/meeting/colors'
import { formatClock } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { usePlayback } from './usePlayback'

const BAR_COUNT = 96

/** Hauteurs « naturelles » mais fixes (même onde à chaque affichage). */
const BAR_HEIGHTS = Array.from({ length: BAR_COUNT }, (_, i) =>
  Math.round(16 + Math.abs(Math.sin(i * 1.7) * 38 + Math.sin(i * 0.37) * 22)),
)

/** Lecteur (Figma › Player) : onde colorée par intervenant, sous-titre, commandes, frise des blocs. */
export function Player({
  review,
  playback,
}: {
  review: ReviewData
  playback: ReturnType<typeof usePlayback>
}) {
  const { t } = useTranslation()
  const rootRef = useRef<HTMLDivElement>(null)
  const [subtitles, setSubtitles] = useState(true)
  const [muted, setMuted] = useState(false)
  const { time, playing, setPlaying, rate, cycleRate, seek } = playback
  const duration = review.durationSec || 1

  const speakerColor = new Map(review.speakers.map((s) => [s.id, s.color]))
  const blockAt = (sec: number): MinuteBlock | undefined =>
    review.blocks.find((b) => sec >= b.startSec && sec <= (b.endSec ?? b.startSec))
  const line = [...review.lines].reverse().find((l) => l.atSec <= time && time - l.atSec < 30)

  /** Clic ou glissé sur l'onde : on se place à cet endroit. */
  const seekFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    seek(((e.clientX - rect.left) / rect.width) * duration)
  }
  /** Clavier sur le curseur : flèches = 5 s, Page = 1 min, Début/Fin. */
  const onSliderKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const steps: Record<string, number> = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 60, PageDown: -60 }
    if (e.key in steps) seek(time + steps[e.key]!)
    else if (e.key === 'Home') seek(0)
    else if (e.key === 'End') seek(duration)
    else if (e.key === ' ') setPlaying(!playing)
    else return
    e.preventDefault()
  }

  return (
    <div ref={rootRef} className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4 shadow-card">
      <div
        role="slider"
        tabIndex={0}
        aria-label={t('review.player.position')}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(time)}
        aria-valuetext={`${formatClock(time)} / ${formatClock(duration)}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          seekFromPointer(e)
        }}
        onPointerMove={(e) => e.buttons === 1 && seekFromPointer(e)}
        onKeyDown={onSliderKey}
        className="flex h-[120px] cursor-pointer touch-none items-center gap-[2px] overflow-hidden rounded-lg bg-navy px-3"
      >
        {BAR_HEIGHTS.map((h, i) => {
          const at = ((i + 0.5) / BAR_COUNT) * duration
          const color = speakerColor.get(blockAt(at)?.speakerId ?? '') ?? 'slate'
          return (
            <span
              key={i}
              className={cn('min-w-0 flex-1 rounded-[2px]', solidBg[color], at > time && 'opacity-45')}
              style={{ height: h }}
            />
          )
        })}
      </div>

      {/* Sous-titre : la phrase prononcée à cet instant */}
      <p
        className={cn(
          'min-h-[26px] self-start rounded-[4px] bg-text/75 px-2.5 py-1 text-small text-surface',
          !(subtitles && line) && 'invisible',
        )}
      >
        {line?.text ?? '—'}
      </p>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setPlaying(!playing)}
          aria-label={playing ? t('review.player.pause') : t('review.player.play')}
          className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-surface hover:bg-primary-hover"
        >
          {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
        </button>
        <span className="font-mono text-caption font-normal text-text">
          {formatClock(time)} / {formatClock(duration)}
        </span>
        <div className="ml-auto flex items-center gap-1 text-text-muted">
          <button
            type="button"
            onClick={cycleRate}
            aria-label={t('review.player.rate', { rate })}
            className="cursor-pointer rounded-field px-1.5 text-body font-semibold hover:bg-neutral-bg"
          >
            {rate}×
          </button>
          <PlayerIcon label={t('review.player.subtitles')} pressed={subtitles} onClick={() => setSubtitles(!subtitles)}>
            <Captions aria-hidden />
          </PlayerIcon>
          <PlayerIcon label={t('review.player.mute')} pressed={muted} onClick={() => setMuted(!muted)}>
            {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
          </PlayerIcon>
          <PlayerIcon
            label={t('review.player.fullscreen')}
            onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : rootRef.current?.requestFullscreen())}
          >
            <Maximize aria-hidden />
          </PlayerIcon>
        </div>
      </div>

      {/* Frise des blocs, colorée par intervenant (décorative : la liste des blocs est à droite) */}
      <div className="relative h-2.5 overflow-hidden rounded-[2px]" aria-hidden>
        {review.blocks.map((b) => (
          <span
            key={b.id}
            className={cn('absolute inset-y-0 rounded-[2px] border-r-2 border-surface', solidBg[speakerColor.get(b.speakerId) ?? 'slate'])}
            style={{
              left: `${(b.startSec / duration) * 100}%`,
              width: `${(((b.endSec ?? b.startSec) - b.startSec) / duration) * 100}%`,
            }}
          />
        ))}
      </div>
    </div>
  )
}

function PlayerIcon({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        'flex size-8 cursor-pointer items-center justify-center rounded-field hover:bg-neutral-bg [&_svg]:size-[18px]',
        pressed && 'text-primary',
      )}
    >
      {children}
    </button>
  )
}
