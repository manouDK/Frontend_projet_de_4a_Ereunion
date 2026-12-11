import { Check, Download, Loader } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, Outlet, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/app/auth-context'
import { useMeeting } from '@/api/hooks/useMeetings'
import { useReview, useSaveBlock, useValidateMeeting } from '@/api/hooks/useReview'
import { people } from '@/api/mock/participants'
import type { Meeting, MinuteBlock, ReviewData, Speaker, ThemeKey } from '@/api/types'
import { Breadcrumb } from '@/components/common/Breadcrumb'
import { PageHeader } from '@/components/common/PageHeader'
import { AddBlockDialog } from '@/components/meeting/AddBlockDialog'
import { MeetingStatusBadge } from '@/components/meeting/MeetingStatusBadge'
import { meetingHref } from '@/components/meeting/meeting-links'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useToast } from '@/components/ui/use-toast'
import { download } from '@/lib/download'
import { formatDate, formatDuration } from '@/lib/format'
import { BlocksColumn } from './BlocksColumn'
import { buildMinutes, type ExportFormat } from './exportMinutes'
import { Player } from './Player'
import type { ReviewOutletContext } from './review-outlet'
import { ReviewTabs } from './ReviewTabs'
import { usePlayback } from './usePlayback'

/**
 * 07 · Meeting review — route /meetings/:id (UC2, UC8, US3, US10).
 * Relecture après l'enregistrement : lecteur synchronisé avec les blocs,
 * analyses (intervenants, glossaire, références, chiffres, actions),
 * export et validation finale. Un clic sur un bloc ouvre l'écran 08 (tiroir).
 */
export default function ReviewPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const meeting = useMeeting(id)
  const reviewable = meeting.data && ['finalizing', 'to_review', 'validated'].includes(meeting.data.status)
  const review = useReview(id, Boolean(reviewable))

  if (meeting.isPending || (reviewable && review.isPending)) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label={t('review.loading')}>
        <div className="h-4 w-48 animate-pulse rounded bg-border" />
        <div className="h-10 w-80 animate-pulse rounded bg-border" />
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="h-[420px] animate-pulse rounded-card bg-border/60" />
          <div className="h-[420px] animate-pulse rounded-card bg-border/60" />
        </div>
      </div>
    )
  }

  if (meeting.isError || review.isError || !meeting.data) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
        <h1 className="text-h2 text-text">{meeting.data === null ? t('ready.notFound.title') : t('review.loadError')}</h1>
        <Button variant="secondary" asChild>
          <Link to="/meetings">{t('ready.notFound.back')}</Link>
        </Button>
      </div>
    )
  }

  // Planifiée, en cours ou en échec : rien à relire, on ouvre l'écran adapté
  if (!reviewable) return <Navigate to={meetingHref(meeting.data)} replace />

  return <ReviewContent key={id} meeting={meeting.data} review={review.data!} />
}

function ReviewContent({ meeting, review }: { meeting: Meeting; review: ReviewData }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const { user } = useAuth()
  const validate = useValidateMeeting()
  const saveBlock = useSaveBlock()
  const [adding, setAdding] = useState<number | null>(null)
  const [confirmValidate, setConfirmValidate] = useState(false)

  const toReview = review.blocks.filter((b) => b.status !== 'validated').length
  const firstToReview = [...review.blocks].sort((a, b) => a.startSec - b.startSec).find((b) => b.status !== 'validated')
  // ?t=2500 (lien « Écouter à… » de la recherche) : le lecteur démarre à cet instant
  const [params] = useSearchParams()
  const startAt = Number(params.get('t'))
  const playback = usePlayback(
    review.durationSec,
    params.has('t') && Number.isFinite(startAt) ? Math.min(Math.max(startAt, 0), review.durationSec) : (firstToReview?.startSec ?? 0),
  )
  const active = review.blocks.find((b) => playback.time >= b.startSec && playback.time <= (b.endSec ?? b.startSec))
  const validated = meeting.status === 'validated'
  const processing = meeting.status === 'finalizing'

  const seekTo = (block?: MinuteBlock) => block && playback.seek(block.startSec)

  const description = [
    formatDate(meeting.startsAt, i18n.language),
    formatDuration(review.durationSec),
    t('live.speakers', { count: review.speakers.filter((s) => s.talkSec > 0).length }),
    t(`review.source.${meeting.source}`),
    t('review.blocksCount', { count: review.blocks.length }),
  ].join(' · ')

  const exportAs = (format: ExportFormat) => {
    const content = buildMinutes(meeting, review, t, i18n.language, format)
    const slug = meeting.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    download(`${slug || 'compte-rendu'}.${format}`, content, format === 'md' ? 'text/markdown' : 'text/plain')
    toast.success(t('review.export.done'))
  }

  const runValidation = () =>
    validate.mutate(meeting.id, {
      onSuccess: () => {
        setConfirmValidate(false)
        toast.success(t('review.validate.done'))
      },
      onError: () => toast.error(t('review.validate.error')),
    })

  const addBlock = ({ text, theme }: { text: string; theme?: ThemeKey }) => {
    if (adding === null) return
    const person = Object.values(people).find((p) => p.name === user?.fullName)
    const speaker: Speaker = { id: 'spk-me', label: user?.fullName ?? '—', color: person?.color ?? 'slate', participantId: person?.id, talkSec: 0 }
    saveBlock.mutate(
      {
        meetingId: meeting.id,
        speaker,
        block: {
          id: `b-manual-${Date.now()}`,
          startSec: adding,
          endSec: adding,
          speakerId: speaker.id,
          theme,
          text,
          comments: 0,
          references: 0,
          status: 'validated',
        },
      },
      {
        onSuccess: () => toast.success(t('live.add.blockAdded')),
        onError: () => toast.error(t('review.saveError')),
      },
    )
    setAdding(null)
  }

  return (
    <div className="flex flex-col gap-4">
      <Breadcrumb current={meeting.title} />

      <PageHeader
        title={meeting.title}
        description={description}
        badge={<MeetingStatusBadge meeting={{ ...meeting, blocksToReview: toReview }} />}
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary">
                  <Download aria-hidden />
                  {t('review.export.button')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => exportAs('md')}>{t('review.export.md')}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => exportAs('txt')}>{t('review.export.txt')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              onClick={() => (toReview > 0 ? setConfirmValidate(true) : runValidation())}
              disabled={validated || processing || validate.isPending}
            >
              <Check aria-hidden />
              {validated ? t('review.validate.validated') : t('review.validate.button')}
            </Button>
          </>
        }
      />

      {processing && (
        <p role="status" className="flex items-center gap-2 rounded-card bg-info-bg px-4 py-2.5 text-small text-info">
          <Loader className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden />
          {t('review.processing', { progress: meeting.progress ?? 0 })}
          <Link to="finalizing" className="ml-auto font-semibold underline">
            {t('review.followProcessing')}
          </Link>
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,600fr)_minmax(0,516fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Player review={review} playback={playback} />
          <ReviewTabs review={review} onSeekBlock={(blockId) => seekTo(review.blocks.find((b) => b.id === blockId))} />
        </div>
        <BlocksColumn
          review={review}
          activeBlockId={active?.id}
          onOpenBlock={(block) => {
            seekTo(block)
            navigate(`blocks/${block.id}`)
          }}
          onAddBlock={() => setAdding(Math.floor(playback.time))}
        />
      </div>

      {adding !== null && (
        <AddBlockDialog kind="block" atSec={adding} onSubmit={addBlock} onClose={() => setAdding(null)} />
      )}

      <Dialog open={confirmValidate} onOpenChange={setConfirmValidate}>
        <DialogContent closeLabel={t('common.close')}>
          <DialogHeader>
            <DialogTitle>{t('review.validate.title')}</DialogTitle>
            <DialogDescription>{t('review.validate.text', { count: toReview })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmValidate(false)} disabled={validate.isPending}>
              {t('review.validate.cancel')}
            </Button>
            <Button onClick={runValidation} disabled={validate.isPending}>
              <Check aria-hidden />
              {t('review.validate.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Écrans 08 (tiroir « Modifier le bloc ») et 16 (modale « Attribuer l'intervenant ») */}
      <Outlet
        context={{ meeting, review, playbackTime: playback.time, seek: playback.seek } satisfies ReviewOutletContext}
      />
    </div>
  )
}
