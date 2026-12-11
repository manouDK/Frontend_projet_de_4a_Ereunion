import type { PaletteColor } from '@/components/meeting/colors'
import { mockUsers } from './mock/users'
import type { Role, User, UserStatus } from './types'

/**
 * Gestion des comptes (UC9, écran 13), réservée à l'admin. Version fictive en mémoire.
 * Avec le backend : GET /api/users, POST /api/users/invite, PATCH /api/users/:id,
 * POST /api/users/:id/resend-invite, DELETE /api/users/:id (invitation annulée).
 */

/** Refus métier, affichés tels quels à l'admin. */
export class UserRuleError extends Error {
  readonly code: 'emailTaken' | 'self' | 'notInvited'
  constructor(code: UserRuleError['code']) {
    super(code)
    this.code = code
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const COLORS: PaletteColor[] = ['blue', 'teal', 'orange', 'violet', 'pink', 'green', 'sky']

function find(id: string) {
  const user = mockUsers.find((u) => u.id === id)
  if (!user) throw new Error(`Unknown user ${id}`)
  return user
}

function assertEmailFree(email: string, exceptId?: string) {
  const taken = mockUsers.some((u) => u.id !== exceptId && u.email.toLowerCase() === email.toLowerCase())
  if (taken) throw new UserRuleError('emailTaken')
}

/** Copie : les écrans ne modifient jamais directement les données « serveur ». */
export async function listUsers(): Promise<User[]> {
  await delay(300)
  return mockUsers.map((u) => ({ ...u }))
}

/** Invitation : le compte existe tout de suite, mais il ne pourra se connecter qu'après l'avoir acceptée. */
export async function inviteUser({ fullName, email, role }: { fullName: string; email: string; role: Role }): Promise<User> {
  await delay(500)
  assertEmailFree(email)
  const user: User = {
    id: `u-${Date.now()}`,
    fullName,
    email,
    role,
    status: 'invited',
    lastActiveAt: null,
    color: COLORS[mockUsers.length % COLORS.length]!,
  }
  mockUsers.push(user)
  return { ...user }
}

/**
 * Modification du nom, de l'e-mail, de la photo ou du rôle.
 * Règle : on ne change pas son propre rôle (un admin ne peut pas se retirer ses droits par erreur).
 */
export async function updateUser({
  id,
  actorId,
  changes,
}: {
  id: string
  actorId: string
  changes: Partial<Pick<User, 'fullName' | 'email' | 'role' | 'photo'>>
}): Promise<User> {
  await delay(400)
  const user = find(id)
  if (changes.role && changes.role !== user.role && id === actorId) throw new UserRuleError('self')
  if (changes.email) assertEmailFree(changes.email, id)
  Object.assign(user, changes)
  return { ...user }
}

/** Désactiver / réactiver. On ne peut pas se désactiver soi-même. Les comptes rendus restent intacts. */
export async function setUserStatus({
  id,
  actorId,
  status,
}: {
  id: string
  actorId: string
  status: Extract<UserStatus, 'active' | 'deactivated'>
}): Promise<User> {
  await delay(400)
  const user = find(id)
  if (id === actorId) throw new UserRuleError('self')
  user.status = status
  return { ...user }
}

export async function resendInvite({ id }: { id: string }): Promise<User> {
  await delay(400)
  const user = find(id)
  if (user.status !== 'invited') throw new UserRuleError('notInvited')
  return { ...user }
}

/** Annuler une invitation supprime le compte : la personne ne s'est jamais connectée. */
export async function cancelInvite({ id }: { id: string }): Promise<void> {
  await delay(400)
  const user = find(id)
  if (user.status !== 'invited') throw new UserRuleError('notInvited')
  mockUsers.splice(mockUsers.indexOf(user), 1)
}
