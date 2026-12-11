import { periodStart, PERIODS, type Period } from '@/lib/period'
import { getActionsOverview, type MeetingRef } from './actions'
import { listMeetings } from './meetings'
import { demoFigures, type MeetingFigures } from './mock/analytics'
import { people } from './mock/participants'
import { getReview, hasOwnContent } from './review'
import type { Meeting, Participant, ReviewData, ThemeKey } from './types'

/**
 * Tableau de bord (UC7, écran 12). Règle du cadrage : on ne compte QUE des blocs validés
 * par un humain. Une réunion entre dans les chiffres dès qu'elle a au moins un bloc validé.
 * Avec le backend : GET /api/dashboard?period=…&meeting=…
 */
export interface DashboardFilters {
  period: Period
  meetingId: string | null
}

export interface TalkRow {
  participant: Participant
  totalSec: number
  /** Moyenne par réunion où la personne a parlé. */
  avgSec: number
  /** Réunion où elle a le plus parlé. */
  maxSec: number
  meetings: number
}

export interface TrendPoint {
  meeting: MeetingRef
  sec: number
}

export interface DashboardData {
  meetingCount: number
  analysedSec: number
  speakerCount: number
  /** Valeurs de la période précédente de même durée ; null pour « toutes les dates » ou une seule réunion. */
  previous: { meetingCount: number; analysedSec: number; newSpeakers: number } | null
  openActions: number
  overdueActions: number
  talk: TalkRow[]
  themes: { theme: ThemeKey; sec: number }[]
  words: { word: string; count: number; theme: ThemeKey }[]
  /** Temps passé sur chaque thème, réunion par réunion (8 dernières). */
  trend: Partial<Record<ThemeKey, TrendPoint[]>>
  /** Réunions comptées sur la période (liste « Réunion »). */
  meetings: MeetingRef[]
}

const TREND_LENGTH = 8
const WORD_COUNT = 14

/** Mots vides ignorés dans le nuage de mots (anglais + français). */
const STOP_WORDS = new Set(
  (
    'about after again against because before being below between could doing during every first further ' +
    'having mainly other should still their there these those three through under until where which while ' +
    'would cannot planned their avant après cette leurs alors comme encore depuis entre notre votre aussi ' +
    'toujours dans pour avec sans sont était seront parce'
  ).split(' '),
)

/** Chiffres tirés des blocs validés d'un compte rendu ; null s'il n'y en a aucun. */
function figuresFromReview(review: ReviewData): MeetingFigures | null {
  const validated = review.blocks.filter((b) => b.status === 'validated' && b.endSec !== null)
  if (validated.length === 0) return null
  const figures: MeetingFigures = { talk: {}, themes: {}, words: {} }
  const wordThemes: Record<string, Partial<Record<ThemeKey, number>>> = {}

  for (const block of validated) {
    const sec = block.endSec! - block.startSec
    const owner = review.speakers.find((s) => s.id === block.speakerId)?.participantId
    if (owner) figures.talk[owner] = (figures.talk[owner] ?? 0) + sec
    if (!block.theme) continue
    figures.themes[block.theme] = (figures.themes[block.theme] ?? 0) + sec
    // Mots d'au moins 5 lettres, ou sigles en capitales (CAPEX)
    for (const raw of block.text.match(/\p{L}+/gu) ?? []) {
      const word = /^\p{Lu}{3,}$/u.test(raw) ? raw : raw.toLowerCase()
      if ((word.length < 5 && word === raw.toLowerCase()) || STOP_WORDS.has(word)) continue
      const counts = (wordThemes[word] ??= {})
      counts[block.theme] = (counts[block.theme] ?? 0) + 1
    }
  }
  for (const [word, counts] of Object.entries(wordThemes)) {
    const entries = Object.entries(counts) as [ThemeKey, number][]
    figures.words[word] = {
      count: entries.reduce((s, [, n]) => s + n, 0),
      theme: entries.sort((a, b) => b[1] - a[1])[0]![0],
    }
  }
  return figures
}

async function figuresFor(meeting: Meeting): Promise<MeetingFigures | null> {
  if (hasOwnContent(meeting.id)) return figuresFromReview(await getReview(meeting.id))
  // Réunion de démonstration sans compte rendu : seulement si elle est validée
  return meeting.status === 'validated' && meeting.durationSec ? demoFigures(meeting) : null
}

const add = <K extends string>(into: Partial<Record<K, number>>, from: Partial<Record<K, number>>) => {
  for (const [k, v] of Object.entries(from) as [K, number][]) into[k] = (into[k] ?? 0) + v
}

export async function getDashboard({ period, meetingId }: DashboardFilters): Promise<DashboardData> {
  const all = (await listMeetings()).filter((m) => m.status === 'to_review' || m.status === 'validated')
  const figures = await Promise.all(all.map(figuresFor))
  const counted = all
    .map((meeting, i) => ({ meeting, figures: figures[i]! }))
    .filter((x) => x.figures !== null)
    .sort((a, b) => a.meeting.startsAt.localeCompare(b.meeting.startsAt))

  const since = periodStart(period)
  const inPeriod = counted.filter((x) => !since || new Date(x.meeting.startsAt) >= since)
  const current = inPeriod.filter((x) => !meetingId || x.meeting.id === meetingId)

  // Période précédente de même durée (ex. les 3 mois d'avant), pour les évolutions
  let previous: DashboardData['previous'] = null
  if (since && !meetingId) {
    const before = new Date(since)
    before.setMonth(before.getMonth() - PERIODS[period]!)
    const prev = counted.filter((x) => {
      const d = new Date(x.meeting.startsAt)
      return d >= before && d < since
    })
    const known = new Set(
      counted.filter((x) => new Date(x.meeting.startsAt) < since).flatMap((x) => Object.keys(x.figures.talk)),
    )
    previous = {
      meetingCount: prev.length,
      analysedSec: prev.reduce((s, x) => s + (x.meeting.durationSec ?? 0), 0),
      newSpeakers: new Set(current.flatMap((x) => Object.keys(x.figures.talk)).filter((id) => !known.has(id))).size,
    }
  }

  // Temps de parole : total, moyenne par réunion, maximum sur une réunion
  const directory = new Map<string, Participant>(Object.values(people).map((p) => [p.id, p]))
  const talkMap = new Map<string, TalkRow>()
  for (const { figures: f } of current) {
    for (const [id, sec] of Object.entries(f.talk)) {
      const participant = directory.get(id)
      if (!participant || sec <= 0) continue
      const row = talkMap.get(id) ?? { participant, totalSec: 0, avgSec: 0, maxSec: 0, meetings: 0 }
      row.totalSec += sec
      row.maxSec = Math.max(row.maxSec, sec)
      row.meetings += 1
      talkMap.set(id, row)
    }
  }
  const talk = [...talkMap.values()].map((r) => ({ ...r, avgSec: Math.round(r.totalSec / r.meetings) }))

  const themes: Partial<Record<ThemeKey, number>> = {}
  const words: Record<string, { count: number; theme: ThemeKey }> = {}
  for (const { figures: f } of current) {
    add(themes, f.themes)
    for (const [word, w] of Object.entries(f.words)) {
      const prev = words[word]
      words[word] = { count: (prev?.count ?? 0) + w.count, theme: prev && prev.count > w.count ? prev.theme : w.theme }
    }
  }

  const trend: DashboardData['trend'] = {}
  for (const theme of Object.keys(themes) as ThemeKey[]) {
    trend[theme] = current
      .filter((x) => (x.figures.themes[theme] ?? 0) > 0)
      .slice(-TREND_LENGTH)
      .map((x) => ({ meeting: ref(x.meeting), sec: x.figures.themes[theme]! }))
  }

  const scope = new Set(current.map((x) => x.meeting.id))
  const actions = (await getActionsOverview()).actions.filter((a) => scope.has(a.meeting.id) && a.status !== 'done')

  return {
    meetingCount: current.length,
    analysedSec: current.reduce((s, x) => s + (x.meeting.durationSec ?? 0), 0),
    speakerCount: talk.length,
    previous,
    openActions: actions.length,
    overdueActions: actions.filter((a) => a.overdue).length,
    talk,
    themes: (Object.entries(themes) as [ThemeKey, number][]).map(([theme, sec]) => ({ theme, sec })),
    words: Object.entries(words)
      .map(([word, w]) => ({ word, ...w }))
      .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
      .slice(0, WORD_COUNT),
    trend,
    meetings: inPeriod.map((x) => ref(x.meeting)).reverse(),
  }
}

const ref = (m: Meeting): MeetingRef => ({ id: m.id, title: m.title, startsAt: m.startsAt })
