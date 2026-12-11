import { MOCK_PASSWORD, mockUsers } from './mock/users'
import type { User } from './types'

/** Erreur renvoyée quand l'email ou le mot de passe est incorrect (équivalent d'un HTTP 401). */
export class InvalidCredentialsError extends Error {
  constructor() {
    super('invalid_credentials')
  }
}

/** Compte désactivé, ou invitation pas encore acceptée (équivalent d'un HTTP 403). */
export class AccountInactiveError extends Error {
  constructor() {
    super('account_inactive')
  }
}

/** Mot de passe actuel incorrect au moment d'en changer. */
export class WrongPasswordError extends Error {}

/** Mots de passe modifiés depuis l'écran 15 (en mémoire : retour à « demo » au rechargement). */
const passwords = new Map<string, string>()
const passwordOf = (userId: string) => passwords.get(userId) ?? MOCK_PASSWORD

/** Petit délai pour simuler le temps de réponse du serveur (et voir l'état « chargement »). */
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Connexion. Version fictive : compare avec les comptes de api/mock/users.ts.
 * Avec le backend, cette fonction fera un POST /api/auth/login et renverra
 * l'utilisateur + le jeton JWT ; les écrans n'auront pas à changer.
 */
export async function signIn(email: string, password: string): Promise<User> {
  await delay(600)
  const user = mockUsers.find((u) => u.email.toLowerCase() === email.trim().toLowerCase())
  if (!user || password !== passwordOf(user.id)) throw new InvalidCredentialsError()
  if (user.status !== 'active') throw new AccountInactiveError()
  user.lastActiveAt = new Date().toISOString()
  return { ...user }
}

/** Changement de mot de passe (écran 15). Avec le backend : POST /api/users/me/password. */
export async function changePassword({ userId, current, next }: { userId: string; current: string; next: string }) {
  await delay(400)
  if (current !== passwordOf(userId)) throw new WrongPasswordError()
  passwords.set(userId, next)
}
