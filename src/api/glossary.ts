import { countAbbreviation } from '@/lib/abbreviations'
import { plainText } from '@/lib/markdown'
import { listMeetings } from './meetings'
import { mockGlossary, rejectedTerms, sameTerm, type GlossaryEntry } from './mock/glossary'
import { getReview } from './review'
import { listSearchableMeetings } from './search'
import type { GlossaryRow, GlossaryTerm } from './types'

/**
 * Glossaire des abréviations (écran 14). Version fictive en mémoire.
 * Avec le backend : GET /api/glossary, GET /api/glossary/usage,
 * POST /api/glossary, PATCH /api/glossary/:id, DELETE /api/glossary/:id.
 */

/** L'abréviation existe déjà (sans tenir compte des majuscules). */
export class TermTakenError extends Error {}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Termes et définitions seulement : pour les infobulles des blocs, lues par tous les utilisateurs. */
export async function listGlossary(): Promise<GlossaryTerm[]> {
  await delay(150)
  return mockGlossary.map(({ term, definition, status }) => ({ term, definition, status }))
}

/** La phrase du texte qui contient l'abréviation. */
const sentenceWith = (text: string, term: string) =>
  text.split(/(?<=[.!?…])\s+/).find((s) => countAbbreviation(s, term) > 0)

/** Glossaire avec les réunions et le nombre d'usages de chaque terme, pour l'écran d'administration. */
export async function listGlossaryUsage(): Promise<GlossaryRow[]> {
  const [meetings, searchable] = await Promise.all([listMeetings(), listSearchableMeetings()])
  // Lire les comptes rendus ajoute aussi au glossaire les termes détectés dans les nouvelles réunions
  const contents = await Promise.all(
    searchable.map(async (m) => ({ id: m.id, texts: (await getReview(m.id)).blocks.map((b) => plainText(b.text)) })),
  )

  return mockGlossary.map(({ id, term, definition, status, demo }) => {
    const found = contents
      .map((m) => ({ id: m.id, uses: m.texts.reduce((sum, x) => sum + countAbbreviation(x, term), 0) }))
      .filter((m) => m.uses > 0)
    const ids = demo?.meetingIds ?? found.map((m) => m.id)
    return {
      id,
      term,
      definition,
      status,
      uses: demo?.uses ?? found.reduce((sum, m) => sum + m.uses, 0),
      meetings: ids.flatMap((meetingId) => {
        const m = meetings.find((x) => x.id === meetingId)
        return m ? [{ id: m.id, title: m.title }] : []
      }),
      example: contents
        .flatMap((m) => m.texts)
        .map((x) => sentenceWith(x, term))
        .find(Boolean),
    }
  })
}

/**
 * Ajoute (sans `id`) ou modifie un terme. Un terme enregistré par l'admin a été
 * relu par un humain : il devient « confirmé ».
 */
export async function saveTerm({ id, term, definition }: { id?: string; term: string; definition: string }): Promise<GlossaryTerm> {
  await delay(400)
  if (mockGlossary.some((g) => g.id !== id && sameTerm(g.term, term))) throw new TermTakenError(term)
  const existing = mockGlossary.find((g) => g.id === id)
  if (id && !existing) throw new Error(`Unknown term ${id}`)
  const saved: GlossaryEntry = {
    id: id ?? `g-${Date.now()}`,
    term,
    definition,
    status: 'confirmed',
    // Terme renommé : les usages de démonstration ne le concernent plus
    demo: existing?.term === term ? existing.demo : undefined,
  }
  if (existing) mockGlossary[mockGlossary.indexOf(existing)] = saved
  else mockGlossary.unshift(saved)
  rejectedTerms.delete(term.toLowerCase())
  return { term, definition, status: saved.status }
}

/** Supprime un terme. L'IA ne le proposera plus ; l'admin peut toujours le rajouter à la main. */
export async function deleteTerm({ id }: { id: string }): Promise<void> {
  await delay(400)
  const index = mockGlossary.findIndex((g) => g.id === id)
  if (index === -1) throw new Error(`Unknown term ${id}`)
  rejectedTerms.add(mockGlossary[index]!.term.toLowerCase())
  mockGlossary.splice(index, 1)
}
