import { mockMeetings } from './mock/meetings'
import type { CaptureSettings, Meeting, NewMeetingInput } from './types'

/**
 * Accès aux réunions. Version fictive : les données vivent en mémoire
 * (les changements durent jusqu'au rechargement de la page).
 * Avec le backend : GET /api/meetings, GET/PATCH/DELETE /api/meetings/:id,
 * POST /api/meetings, POST /api/meetings/:id/recording (start / stop).
 */
let store = [...mockMeetings]
let nextId = store.length + 1
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Traitement IA simulé (UC10) : une réunion « finalizing » avance de 0 à 100 %
 * en PROCESSING_MS, puis passe « à relire ». Le chrono d'une réunion démarre
 * à l'arrêt de l'enregistrement, à l'import, ou à la première ouverture de l'écran 06.
 */
const PROCESSING_MS = 60_000
const processing = new Map<string, { from: number; startedAt: number }>()

function startProcessing(id: string, from: number) {
  processing.set(id, { from, startedAt: Date.now() })
}

/** Met à jour l'avancement d'une réunion en cours de traitement. */
function advance(m: Meeting): Meeting {
  const p = processing.get(m.id)
  if (m.status !== 'finalizing' || !p) return m
  const progress = Math.min(100, Math.floor(p.from + ((Date.now() - p.startedAt) / PROCESSING_MS) * 100))
  if (progress < 100) return save(m.id, { progress })
  processing.delete(m.id)
  return save(m.id, { status: 'to_review', progress: undefined, blocksToReview: m.blocksToReview ?? 6 })
}

export async function listMeetings(): Promise<Meeting[]> {
  await delay(400)
  store.forEach(advance)
  // Plus récente en premier ; la réunion en cours toujours en tête
  return [...store].sort((a, b) =>
    a.status === 'recording' ? -1 : b.status === 'recording' ? 1 : b.startsAt.localeCompare(a.startsAt),
  )
}

/** Une réunion par son identifiant ; null si elle n'existe pas (ou plus). */
export async function getMeeting(id: string): Promise<Meeting | null> {
  await delay(300)
  const meeting = store.find((m) => m.id === id)
  if (!meeting) return null
  if (meeting.status === 'finalizing' && !processing.has(id)) startProcessing(id, meeting.progress ?? 0)
  return advance(meeting)
}

/** Lecture directe du store, pour les autres modules de l'API fictive. */
export function findMeeting(id: string) {
  return store.find((m) => m.id === id)
}

/** Remplace la réunion `id` par sa version modifiée et la renvoie. */
export function save(id: string, patch: Partial<Meeting>): Meeting {
  const current = store.find((m) => m.id === id)
  if (!current) throw new Error(`Réunion ${id} introuvable`)
  const updated = { ...current, ...patch }
  store = store.map((m) => (m.id === id ? updated : m))
  return updated
}

/** Modifie une réunion planifiée (titre, date, ordre du jour, participants…). */
export async function updateMeeting({ id, patch }: { id: string; patch: Partial<Meeting> }): Promise<Meeting> {
  await delay(400)
  if (patch.agenda) patch = { ...patch, agendaCount: patch.agenda.length }
  return save(id, patch)
}

/**
 * Lance l'enregistrement (écran 04 -> 05) : la réunion passe « en cours »
 * avec les réglages de capture choisis. Le chronomètre part de maintenant.
 */
export async function startRecording({
  id,
  capture,
  startedBy,
}: {
  id: string
  capture: CaptureSettings
  startedBy: string
}): Promise<Meeting> {
  await delay(400)
  return save(id, {
    status: 'recording',
    startsAt: new Date().toISOString(),
    blocksDrafted: 0,
    capture,
    startedBy,
  })
}

/**
 * Arrête l'enregistrement (écran 05 -> 06) : la réunion passe en finalisation,
 * l'IA termine le compte rendu (UC10).
 */
export async function stopRecording({
  id,
  durationSec,
  blocksDrafted,
  blocksToReview,
}: {
  id: string
  durationSec: number
  blocksDrafted: number
  blocksToReview: number
}): Promise<Meeting> {
  await delay(400)
  startProcessing(id, 0)
  return save(id, {
    status: 'finalizing',
    progress: 0,
    durationSec: Math.round(durationSec),
    blocksDrafted,
    blocksToReview,
  })
}

/** Relance un traitement qui a échoué (statut failed). */
export async function retryProcessing(id: string): Promise<Meeting> {
  await delay(400)
  startProcessing(id, 0)
  return save(id, { status: 'finalizing', progress: 0 })
}

/**
 * Crée une réunion (UC1).
 * - import d'un fichier : statut « finalizing », le traitement IA démarre (UC10)
 * - capture en direct ou « enregistrer comme planifiée » : statut « scheduled »
 */
export async function createMeeting(input: NewMeetingInput): Promise<Meeting> {
  await delay(500)
  const isImport = input.source === 'import' && !input.scheduleOnly
  const meeting: Meeting = {
    id: `m${nextId++}`,
    title: input.title,
    agendaCount: input.agenda.length,
    agenda: input.agenda,
    startsAt: input.startsAt,
    durationSec: null,
    participants: input.participants,
    source: input.source,
    status: isImport ? 'finalizing' : 'scheduled',
    progress: isImport ? 0 : undefined,
    documents: input.documents,
    capture: input.capture,
  }
  store = [meeting, ...store]
  if (isImport) startProcessing(meeting.id, 0)
  return meeting
}

export async function deleteMeeting(id: string): Promise<void> {
  await delay(300)
  store = store.filter((m) => m.id !== id)
}
