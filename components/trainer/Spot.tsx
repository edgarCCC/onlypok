import { cx } from '@/lib/cx'
import type { PathStep, SeatBet, SeatView } from '@/lib/ranges/spots'
import { SEATS, type Position } from './actions'

const SUIT: Record<string, { symbol: string; name: string; red: boolean }> = {
  h: { symbol: '♥', name: 'cœur', red: true },
  d: { symbol: '♦', name: 'carreau', red: true },
  s: { symbol: '♠', name: 'pique', red: false },
  c: { symbol: '♣', name: 'trèfle', red: false },
}
/** Six emplacements autour de la table, le héros toujours en bas : ta place ne bouge pas d'une main à l'autre (apple-design §7). */
const SLOTS = [[50, 100], [6.7, 75], [6.7, 25], [50, 0], [93.3, 25], [93.3, 75]]
const POT_BB = '1,5 bb'

const parse = (card: string) => {
  const [rank, suit] = card.split(' ')
  return { rank: rank === 'T' ? '10' : rank, ...(SUIT[suit] ?? SUIT.s) }
}

export const cardsSentence = (cards: [string, string]) => cards.map((card) => { const c = parse(card); return `${c.rank} de ${c.name}` }).join(' et ')

function seatAction(seat: string, index: number, hero: number, stack: number) {
  if (index < hero) return 'Fold'
  if (index === hero) return 'À toi'
  if (seat === 'SB') return `${stack - 0.5}`.replace('.', ',')
  if (seat === 'BB') return `${stack - 1}`
  return `${stack}`
}

/** Les places d'une étape : une seule, ou une suite de places qui passent, écrite de la première à la dernière (« BTN–BB »). */
function StepSeats({ seats }: { seats: string[] }) {
  if (seats.length === 1) return <>{seats[0]}</>
  return <><span aria-hidden="true">{seats[0]}–{seats[seats.length - 1]}</span><span className="sr">{seats.join(', ')}</span></>
}

/** Le texte d'une étape. L'unité se masque sur un petit écran, où la place manque : « Open 2,5 bb » devient « Open 2,5 ». */
function StepText({ text }: { text: string }) {
  if (!text.endsWith(' bb')) return <>{text}</>
  return <>{text.slice(0, -3)}<span className="tr-unit"> bb</span></>
}

/** Le déroulé du coup, dans l'ordre où il s'est joué : qui a passé, qui a misé, ton open si tu as déjà parlé, puis « À toi ». */
export function ActionPath({ position, stack, steps, label }: { position: string; stack: number; steps?: PathStep[]; label?: string }) {
  const hero = SEATS.indexOf(position as Position)
  if (steps) {
    return (
      <ol className="tr-path is-timeline" aria-label={label}>
        {steps.map((step, index) => (
          <li key={index} className={cx('tr-step', `is-${step.state}`)} aria-current={step.state === 'hero' ? 'step' : undefined}>
            <span className="tr-step-name"><StepSeats seats={step.seats} /></span>
            <span className="tr-step-act"><StepText text={step.text} /></span>
          </li>
        ))}
      </ol>
    )
  }
  return (
    <ol className="tr-path" aria-label={`Déroulé du coup : tout le monde a passé jusqu'à ${position}`}>
      {SEATS.map((seat, index) => (
        <li key={seat} className={cx('tr-step', index === hero && 'is-hero', index > hero && 'is-wait')} aria-current={index === hero ? 'step' : undefined}>
          <span className="tr-step-name">{seat}</span>
          <span className="tr-step-act">{seatAction(seat, index, hero, stack)}</span>
        </li>
      ))}
    </ol>
  )
}

/** Les jetons posés devant une place : un jeton à la couleur de l'action, l'action et le montant. Une blinde posée reste discrète. */
function Bet({ bet, mine = false }: { bet: SeatBet; mine?: boolean }) {
  return (
    <span className={cx('tr-bet', !bet.family && 'is-blind', mine && 'is-mine')} data-fam={bet.family ?? undefined}>
      <i className="tr-bet-dot" />
      {bet.verb && <span className="tr-bet-verb">{bet.verb}</span>}
      {bet.amount}
    </span>
  )
}

export function Table({ position, stack, cards, seats, pot = POT_BB }: { position: string; stack: number; cards: [string, string]; seats?: SeatView[]; pot?: string }) {
  const hero = SEATS.indexOf(position as Position)
  const mine = seats?.find((view) => view.state === 'hero')?.bet
  return (
    <div className="tr-table" aria-hidden="true">
      <div className="tr-felt on-forest">
        <span className="tr-pot">Pot {pot}</span>
      </div>
      {SEATS.map((seat, index) => {
        const slot = (index - hero + SEATS.length) % SEATS.length
        const [left, top] = SLOTS[slot]
        const view = seats?.find((item) => item.seat === seat)
        const out = view ? view.state === 'out' : index < hero
        return (
          <div key={seat} className={cx('tr-seat', index === hero && 'is-hero', out && 'is-out', view?.state === 'in' && 'is-in')} data-slot={slot} style={{ left: `${left}%`, top: `${top}%` }}>
            <span>{seat}</span>
            {seat === 'BTN' && <i className="tr-dealer">D</i>}
            {view?.bet && index !== hero && <Bet bet={view.bet} />}
          </div>
        )
      })}
      <div className="tr-cards">
        {cards.map((card, index) => {
          const c = parse(card)
          return (
            <div key={index} className={cx('tr-card', c.red && 'is-red')}>
              <span>{c.rank}</span>
              <span className="tr-card-suit">{c.symbol}</span>
            </div>
          )
        })}
      </div>
      {/* Ta mise se pose devant tes cartes, comme à une vraie table : face à un 3-bet, ton open reste visible. */}
      {mine && <Bet bet={mine} mine />}
      <span className="tr-stack">{stack} bb</span>
    </div>
  )
}
