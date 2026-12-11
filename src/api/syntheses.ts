import { periodStart, type Period } from '@/lib/period'
import { decisionText, isDecision } from '@/lib/decisions'
import { getReview } from './review'
import { listSearchableMeetings } from './search'
import type { Meeting, MinuteBlock, Speaker, Synthesis, SynthesisAxis, SynthesisItem } from './types'

/**
 * Synthèses (UC7, écran 10). Version fictive en mémoire.
 * Avec le backend : GET /api/syntheses?axis=…&target=…, POST …/generate, PUT, POST …/validate.
 * Règle du cadrage : une synthèse n'utilise QUE des blocs validés par un humain.
 */
export interface SynthesisSelection {
  axis: SynthesisAxis
  /** id de réunion, clé de thème ou id de participant selon l'axe */
  target: string
  period: Period
}

export interface SourceBlock {
  meeting: Pick<Meeting, 'id' | 'title' | 'startsAt'>
  block: MinuteBlock
  speaker?: Speaker
}

export interface SynthesisData {
  sources: SourceBlock[]
  meetingCount: number
  speakerCount: number
  synthesis: Synthesis | null
}

export const synthesisKey = (s: SynthesisSelection) => `${s.axis}:${s.target}:${s.period}`

const syntheses = new Map<string, Synthesis>()
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Blocs validés qui correspondent à la sélection, du plus récent au plus ancien. */
async function sourcesFor(selection: SynthesisSelection): Promise<SourceBlock[]> {
  const since = periodStart(selection.period)
  const meetings = (await listSearchableMeetings()).filter(
    (m) =>
      (selection.axis !== 'meeting' || m.id === selection.target) && (!since || new Date(m.startsAt) >= since),
  )
  const reviews = await Promise.all(meetings.map((m) => getReview(m.id)))

  return meetings
    .flatMap((meeting, i) =>
      reviews[i]!.blocks.map((block) => ({
        meeting: { id: meeting.id, title: meeting.title, startsAt: meeting.startsAt },
        block,
        speaker: reviews[i]!.speakers.find((s) => s.id === block.speakerId),
      })),
    )
    .filter(
      ({ block, speaker }) =>
        block.status === 'validated' &&
        (selection.axis !== 'theme' || block.theme === selection.target) &&
        (selection.axis !== 'speaker' || speaker?.participantId === selection.target),
    )
    .sort((a, b) => b.meeting.startsAt.localeCompare(a.meeting.startsAt) || a.block.startSec - b.block.startSec)
}

async function load(selection: SynthesisSelection): Promise<SynthesisData> {
  const sources = await sourcesFor(selection)
  return {
    sources,
    meetingCount: new Set(sources.map((s) => s.meeting.id)).size,
    speakerCount: new Set(sources.map((s) => s.speaker?.participantId ?? s.block.speakerId)).size,
    synthesis: syntheses.get(synthesisKey(selection)) ?? null,
  }
}

export async function getSynthesis(selection: SynthesisSelection): Promise<SynthesisData> {
  await delay(300)
  return load(selection)
}

const QUESTION = /\?|not confirmed|to be confirmed|unclear|may need|depends on|à confirmer|pas confirm/i

/**
 * « Générer la synthèse » : simulation de l'IA. Chaque bloc validé devient un point,
 * rangé en décision, question ouverte ou point clé, avec un lien vers son moment.
 * La synthèse obtenue est un brouillon (violet) tant qu'un humain ne l'a pas validée.
 */
export async function generateSynthesis(selection: SynthesisSelection): Promise<SynthesisData> {
  await delay(1500)
  const sources = await sourcesFor(selection)
  const sections: Pick<Synthesis, 'keyPoints' | 'decisions' | 'questions'> = { keyPoints: [], decisions: [], questions: [] }

  for (const { meeting, block } of sources) {
    const item: SynthesisItem = {
      id: `${meeting.id}-${block.id}`,
      text: decisionText(block),
      sources: [
        { meetingId: meeting.id, meetingTitle: meeting.title, startsAt: meeting.startsAt, blockId: block.id, startSec: block.startSec },
      ],
    }
    if (isDecision(block)) sections.decisions.push(item)
    else if (QUESTION.test(block.text)) sections.questions.push(item)
    else sections.keyPoints.push(item)
  }

  syntheses.set(synthesisKey(selection), {
    key: synthesisKey(selection),
    ...sections,
    status: 'draft',
    generatedAt: new Date().toISOString(),
  })
  return load(selection)
}

/** Corrections à la main : une synthèse modifiée redevient un brouillon à revalider. */
export async function saveSynthesis({
  selection,
  sections,
}: {
  selection: SynthesisSelection
  sections: Pick<Synthesis, 'keyPoints' | 'decisions' | 'questions'>
}): Promise<SynthesisData> {
  await delay(300)
  const current = syntheses.get(synthesisKey(selection))
  if (!current) throw new Error('No synthesis to save')
  syntheses.set(current.key, {
    ...current,
    ...sections,
    status: 'draft',
    edited: true,
    validatedBy: undefined,
    validatedAt: undefined,
  })
  return load(selection)
}

export async function validateSynthesis({
  selection,
  validatedBy,
}: {
  selection: SynthesisSelection
  validatedBy: string
}): Promise<SynthesisData> {
  await delay(400)
  const current = syntheses.get(synthesisKey(selection))
  if (!current) throw new Error('No synthesis to validate')
  syntheses.set(current.key, { ...current, status: 'validated', validatedBy, validatedAt: new Date().toISOString() })
  return load(selection)
}
