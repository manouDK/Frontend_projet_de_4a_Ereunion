import { countAbbreviation } from '@/lib/abbreviations'
import { peekLiveSession } from './live'
import { findMeeting, save } from './meetings'
import { corpusReview, hasCorpus } from './mock/corpus'
import { mockGlossary, registerDetected } from './mock/glossary'
import { reviewFromSession, steeringCommitteeReview } from './mock/review'
import type { ActionItem, BlockComment, BlockReference, GlossaryTerm, Meeting, MinuteBlock, Participant, ReviewData, Speaker } from './types'

/**
 * Relecture d'une réunion (écran 07). Version fictive en mémoire.
 * Avec le backend : GET /api/meetings/:id/review, POST /api/meetings/:id/validate.
 */
const reviews = new Map<string, ReviewData>()
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Réunion « Weekly steering committee » terminée dont le compte rendu est celui du Figma (écran 07). */
const STEERING_FIXTURE = 'm12'

/**
 * Vrai si la réunion a son propre compte rendu (enregistrée dans l'application,
 * corpus de démo ou maquette du Figma). Les autres réunions de démonstration
 * réutilisent la maquette : la recherche (écran 09) les ignore pour éviter les doublons.
 */
export const hasOwnContent = (meetingId: string) =>
  Boolean(peekLiveSession(meetingId)) || hasCorpus(meetingId) || meetingId === STEERING_FIXTURE

/**
 * Glossaire d'une réunion : les termes du glossaire partagé (écran 14) détectés pendant
 * la réunion ou présents dans ses blocs. Définitions et statuts viennent toujours du partagé.
 */
function meetingGlossary(review: ReviewData): GlossaryTerm[] {
  const detected = new Set(review.glossary.map((g) => g.term))
  return mockGlossary
    .filter((g) => detected.has(g.term) || review.blocks.some((b) => countAbbreviation(b.text, g.term) > 0))
    .map(({ term, definition, status }) => ({ term, definition, status }))
}

export async function getReview(meetingId: string): Promise<ReviewData> {
  await delay(350)
  let review = reviews.get(meetingId)
  if (!review) {
    const session = peekLiveSession(meetingId)
    const durationSec = findMeeting(meetingId)?.durationSec
    review =
      (session && durationSec ? reviewFromSession(session, durationSec) : null) ??
      corpusReview(meetingId, durationSec ?? 0) ??
      steeringCommitteeReview()
    // Abréviations entendues pendant l'enregistrement : ajoutées au glossaire partagé, à confirmer
    if (session) registerDetected(review.glossary)
    // Réunion de démonstration déjà validée : tous ses blocs sont relus
    if (findMeeting(meetingId)?.status === 'validated') {
      review = { ...review, blocks: review.blocks.map((b) => ({ ...b, status: 'validated' as const })) }
    }
    reviews.set(meetingId, review)
  }
  return { ...review, glossary: meetingGlossary(review) }
}

/**
 * Valide la réunion (UC2) : tous les blocs passent « validés »
 * et la réunion devient « validée ».
 */
export async function validateMeeting(meetingId: string): Promise<{ meeting: Meeting; review: ReviewData }> {
  await delay(500)
  const current = await getReview(meetingId)
  const review = { ...current, blocks: current.blocks.map((b) => ({ ...b, status: 'validated' as const })) }
  reviews.set(meetingId, review)
  const meeting = save(meetingId, { status: 'validated', blocksToReview: 0, progress: undefined })
  return { meeting, review }
}

/** Le nombre de blocs à relire de la liste des réunions suit les modifications. */
function store(meetingId: string, review: ReviewData) {
  reviews.set(meetingId, review)
  save(meetingId, { blocksToReview: review.blocks.filter((b) => b.status !== 'validated').length })
  return review
}

/**
 * Ajoute ou remplace un bloc (ajout manuel dans l'écran 07, modification dans l'écran 08).
 * - `speaker` : intervenant à ajouter s'il est nouveau (auteur d'une note).
 * - `references` / `comments` : s'ils sont fournis, remplacent ceux du bloc
 *   et les compteurs affichés sur la carte sont recalculés.
 */
export async function saveBlock({
  meetingId,
  block,
  speaker,
  references,
  comments,
}: {
  meetingId: string
  block: MinuteBlock
  speaker?: Speaker
  references?: BlockReference[]
  comments?: BlockComment[]
}): Promise<ReviewData> {
  await delay(300)
  const current = await getReview(meetingId)
  const others = <T extends { blockId: string }>(list: T[]) => list.filter((x) => x.blockId !== block.id)
  const saved: MinuteBlock = {
    ...block,
    references: references?.length ?? block.references,
    comments: comments?.length ?? block.comments,
  }
  const exists = current.blocks.some((b) => b.id === block.id)
  return store(meetingId, {
    ...current,
    blocks: exists ? current.blocks.map((b) => (b.id === block.id ? saved : b)) : [...current.blocks, saved],
    speakers:
      speaker && !current.speakers.some((s) => s.id === speaker.id)
        ? [...current.speakers, { ...speaker, interventions: 0 }]
        : current.speakers,
    references: references ? [...others(current.references), ...references] : current.references,
    comments: comments ? [...others(current.comments), ...comments] : current.comments,
  })
}

/** Supprime un bloc avec tout ce qui y est rattaché (références, commentaires, écarts, actions). */
export async function deleteBlock({ meetingId, blockId }: { meetingId: string; blockId: string }): Promise<ReviewData> {
  await delay(300)
  const current = await getReview(meetingId)
  const keep = <T extends { blockId?: string }>(list: T[]) => list.filter((x) => x.blockId !== blockId)
  return store(meetingId, {
    ...current,
    blocks: current.blocks.filter((b) => b.id !== blockId),
    references: keep(current.references),
    comments: keep(current.comments),
    figures: keep(current.figures),
    actions: keep(current.actions),
  })
}

/**
 * Attribue une voix détectée (UC3, écran 16), pour tous ses blocs d'un coup :
 * - `participant` : la voix devient ce participant. S'il a déjà sa propre voix,
 *   les deux sont fusionnées (temps de parole et interventions additionnés).
 * - `mergeInto` : la voix est fusionnée avec un autre intervenant détecté.
 * Un participant qui n'était pas invité est ajouté à la réunion.
 */
export async function assignSpeaker({
  meetingId,
  speakerId,
  participant,
  mergeInto,
}: {
  meetingId: string
  speakerId: string
  participant?: Participant
  mergeInto?: string
}): Promise<{ review: ReviewData; meeting: Meeting }> {
  await delay(400)
  const current = await getReview(meetingId)
  const source = current.speakers.find((s) => s.id === speakerId)
  if (!source) throw new Error(`Unknown speaker ${speakerId}`)

  const targetId =
    mergeInto ?? current.speakers.find((s) => s.participantId === participant?.id && s.id !== speakerId)?.id
  let review: ReviewData

  if (targetId) {
    // Fusion : tout ce qui pointait vers la voix source pointe vers la cible
    const move = <T extends { speakerId: string }>(list: T[]) =>
      list.map((x) => (x.speakerId === speakerId ? { ...x, speakerId: targetId } : x))
    review = {
      ...current,
      speakers: current.speakers
        .filter((s) => s.id !== speakerId)
        .map((s) =>
          s.id === targetId
            ? { ...s, talkSec: s.talkSec + source.talkSec, interventions: s.interventions + source.interventions }
            : s,
        ),
      blocks: move(current.blocks),
      lines: move(current.lines),
      actions: current.actions.map((a) => (a.ownerId === speakerId ? { ...a, ownerId: targetId } : a)),
    }
  } else if (participant) {
    // La voix prend le nom et la couleur du participant
    review = {
      ...current,
      speakers: current.speakers.map((s) =>
        s.id === speakerId ? { ...s, label: participant.name, color: participant.color, participantId: participant.id } : s,
      ),
    }
  } else {
    throw new Error('Nothing to assign')
  }

  reviews.set(meetingId, review)
  const meeting = findMeeting(meetingId)!
  const invited = !participant || meeting.participants.some((p) => p.id === participant.id)
  return {
    review,
    meeting: invited ? meeting : save(meetingId, { participants: [...meeting.participants, participant] }),
  }
}

/**
 * Ajoute ou modifie une action de la réunion (écran 11).
 * `owner` : participant responsable. S'il n'a pas encore de voix dans la réunion,
 * il est ajouté aux intervenants (sans temps de parole).
 */
export async function saveAction({
  meetingId,
  action,
  owner,
}: {
  meetingId: string
  action: Omit<ActionItem, 'ownerId'>
  owner: Participant
}): Promise<ReviewData> {
  await delay(300)
  const current = await getReview(meetingId)
  const existing = current.speakers.find((s) => s.participantId === owner.id)
  const ownerSpeaker = existing ?? {
    id: `spk-${owner.id}`,
    label: owner.name,
    color: owner.color,
    participantId: owner.id,
    talkSec: 0,
    interventions: 0,
  }
  const saved: ActionItem = { ...action, ownerId: ownerSpeaker.id }
  const exists = current.actions.some((a) => a.id === action.id)
  const review: ReviewData = {
    ...current,
    speakers: existing ? current.speakers : [...current.speakers, ownerSpeaker],
    actions: exists ? current.actions.map((a) => (a.id === action.id ? saved : a)) : [...current.actions, saved],
  }
  reviews.set(meetingId, review)
  return review
}

export async function deleteAction({ meetingId, actionId }: { meetingId: string; actionId: string }): Promise<ReviewData> {
  await delay(300)
  const current = await getReview(meetingId)
  const review = { ...current, actions: current.actions.filter((a) => a.id !== actionId) }
  reviews.set(meetingId, review)
  return review
}
