/* Import : on donne des fichiers, quels qu'ils soient ; on récupère les tournois et un compte rendu lisible. */
import { buildBetclicTournaments, isBetclicFile, parseBetclicHands, type BetclicHand } from './betclic'
import type { Tournament } from './types'
import { buildWinamaxTournaments, parseWinamaxHands, parseWinamaxSummaries, winamaxFileKind, type WinamaxEntry, type WinamaxHand } from './winamax'

export interface SourceFile { name: string; text: string }
export type SkipReason = 'unknown_format' | 'empty'
export interface ImportReport {
  filesRead: number
  /** Fichiers dont rien n'a pu être tiré, avec la raison. */
  skipped: { name: string; reason: SkipReason }[]
  /** Tournois dont le résultat reste inconnu : des mains, mais pas de classement. */
  withoutResult: number
}
export interface ImportResult { tournaments: Tournament[]; report: ImportReport }

export function importFiles(files: readonly SourceFile[]): ImportResult {
  const entries: WinamaxEntry[] = []
  const winamaxHands: WinamaxHand[] = []
  const betclicHands: BetclicHand[] = []
  const skipped: ImportReport['skipped'] = []
  let filesRead = 0

  for (const file of files) {
    let found = 0
    if (isBetclicFile(file.text)) {
      const hands = parseBetclicHands(file.text)
      betclicHands.push(...hands)
      found = hands.length
    } else {
      const kind = winamaxFileKind(file.text)
      if (kind === 'unknown') { skipped.push({ name: file.name, reason: 'unknown_format' }); continue }
      if (kind === 'summary') {
        const parsed = parseWinamaxSummaries(file.text)
        entries.push(...parsed)
        found = parsed.length
      } else {
        const hands = parseWinamaxHands(file.text)
        winamaxHands.push(...hands)
        found = hands.length
      }
    }
    if (found === 0) skipped.push({ name: file.name, reason: 'empty' })
    else filesRead++
  }

  const tournaments = [...buildWinamaxTournaments(entries, winamaxHands), ...buildBetclicTournaments(betclicHands)]
    .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
  return { tournaments, report: { filesRead, skipped, withoutResult: tournaments.filter((tournament) => tournament.placement === null).length } }
}
