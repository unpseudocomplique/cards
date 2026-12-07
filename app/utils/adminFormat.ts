/** "7 déc. 2026, 21:04" */
export function formatDateTime(date: string | Date | null | undefined) {
  if (!date) {
    return '—'
  }
  return new Date(date).toLocaleString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

/** "1 h 12", "8 min" */
export function formatDuration(from: string | Date | null | undefined, to: string | Date | null | undefined) {
  if (!from || !to) {
    return '—'
  }
  const minutes = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000))
  if (minutes < 60) {
    return `${minutes} min`
  }
  const hours = Math.floor(minutes / 60)
  return `${hours} h ${String(minutes % 60).padStart(2, '0')}`
}

export function formatPercent(part: number, total: number) {
  return total ? `${Math.round((100 * part) / total)} %` : '—'
}

export function formatSigned(value: number) {
  return value > 0 ? `+${value}` : String(value)
}

export const roleLabels: Record<string, string> = {
  taker: 'Preneur',
  partner: 'Partenaire',
  defender: 'Défense'
}

export const botLevelLabels: Record<string, string> = {
  facile: 'Bot facile',
  moyen: 'Bot moyen',
  difficile: 'Bot difficile'
}

export const chelemLabels: Record<string, string> = {
  announced_made: 'Chelem annoncé réussi',
  unannounced_made: 'Chelem non annoncé',
  announced_failed: 'Chelem annoncé chuté',
  defense: 'Chelem de la défense'
}

export function providerLabel(user: { google: boolean, hasPassword: boolean }) {
  if (user.google && user.hasPassword) {
    return 'Google + mot de passe'
  }
  return user.google ? 'Google' : 'Mot de passe'
}

/** Final places from scores: 1 = best, equal scores share the place. */
export function ranksOf(scores: number[]) {
  return scores.map(score => 1 + scores.filter(other => other > score).length)
}
