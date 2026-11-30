'use client'
// Le drill sur tous les spots préflop : ouverture, face à une ouverture, face à un 3-bet, blinde contre blinde.
// Une main, une action. Une réponse exacte enchaîne seule, « Main suivante » coupe l'attente, une erreur reste affichée tant que tu n'as pas lu la grille.
// Le même composant sert de module au hero de la landing : première main tirée dans le navigateur à chaque visite, clavier limité à l'outil, sans la range, lien vers la suite en fin de série.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cx } from '@/lib/cx'
import { SPOT_KINDS, mainAction, pathOf, potText, seatName, seatsOf, spotFamily, storyOf, type Spot } from '@/lib/ranges/spots'
import { formatPct } from './actions'
import KeyMark from './KeyMark'
import Matrix from './Matrix'
import { ActionPath, Table, cardsSentence } from './Spot'
import Summary, { type SummaryPitch, type SummaryRow } from './Summary'
import { answerText, drawDeal, drillButtons, gradeOf, isExact, keyMark, whereOf, type DrillButton, type DrillFilter, type KeyGrade, type SpotDeal } from './spot-drill'

const ADVANCE_MS = 1400
/** Dans une phrase, une taille de mise ne se sépare pas de son unité : « 2,5 bb » reste sur la même ligne. */
const keepSizes = (text: string): string => text.replace(/ bb\b/g, '\u00a0bb')

/** Le libellé d'une touche. Sur une touche étroite il ne passe à la ligne qu'entre l'action et sa taille : « Raise » puis « 2,5 bb », jamais « 2,5 » puis « bb » ni « All- » puis « in ». */
function KeyLabel({ text }: { text: string }) {
  const cut = text.search(/ \d/)
  if (cut < 0) return <span className="tr-key-label"><span>{text}</span></span>
  return <span className="tr-key-label"><span>{text.slice(0, cut)}</span> <span>{text.slice(cut + 1)}</span></span>
}

interface Answer extends SummaryRow { picked: string; right: boolean; grade: KeyGrade }

/** L'étiquette du verdict. « Accepté » : un fold ou un raise admis sur une main à la frontière, la réponse exacte étant autre. */
const VERDICT_TAG: Record<KeyGrade, string> = { right: 'Juste', accepted: 'Accepté', wrong: 'Faux' }

export interface SpotDrillProps {
  spots: Spot[]
  filter: DrillFilter
  count: number
  onOpenSettings?: () => void
  onError?: (message: string) => void
  /** Les spots imposés main par main, tirés à chaque série (landing : une ouverture simple d'abord, puis au moins un 3-bet). Une main sans spot disponible retombe sur `filter`. */
  plan?: () => DrillFilter[]
  /** Donne affichée, masquée, avant le premier tirage : elle donne sa taille au module, sur le serveur comme au premier rendu du navigateur (landing). */
  placeholder?: SpotDeal
  /** Raccourcis clavier : dans toute la page (trainer) ou seulement quand le focus est dans l'outil (landing, où Espace doit continuer à faire défiler). */
  keyScope?: 'page' | 'tool'
  /** Fin de série : un lien vers la suite à la place de « Réglages » (landing : créer un compte). */
  cta?: { href: string; label: string }
  /** Ce que la série dit au joueur, selon son score (landing). */
  pitch?: (good: number, count: number) => SummaryPitch
  /** La range à côté de la table. La landing la retire, le verdict suffit (Edgar, 08/11). */
  withRange?: boolean
}

export default function SpotDrill({ spots, filter, count, onOpenSettings, onError, plan, placeholder, keyScope = 'page', cta, pitch, withRange = true }: SpotDrillProps) {
  const [deal, setDeal] = useState<SpotDeal | null>(placeholder ?? null)
  const [ready, setReady] = useState(false)
  const [index, setIndex] = useState(0)
  const [answered, setAnswered] = useState<Answer | null>(null)
  const [results, setResults] = useState<Answer[]>([])
  const [peek, setPeek] = useState(false)
  const [finished, setFinished] = useState(false)
  const timer = useRef<number | null>(null)
  const keysRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  // Les spots peuvent s'enrichir en cours de série (landing : le jeu complet se charge pendant la première main). Le tirage lit toujours les derniers, sans relancer la série.
  const source = useRef({ spots, filter })
  useEffect(() => { source.current = { spots, filter } })
  const planned = useRef<DrillFilter[]>([])
  // Le focus suit le joueur d'une main à l'autre s'il était déjà dans l'outil ; jamais au chargement de la page.
  const focusKeys = useRef(false)

  const clearTimer = () => { if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null } }
  const keepFocus = () => { if (rootRef.current?.contains(document.activeElement)) focusKeys.current = true }

  const dealAt = useCallback((at: number) => {
    const from = source.current
    const wanted = planned.current[at]
    const next = (wanted ? drawDeal(from.spots, wanted) : null) ?? drawDeal(from.spots, from.filter)
    if (!next) { onError?.('Aucun spot pour ces réglages : ajoute une situation, une position ou une profondeur.'); onOpenSettings?.(); return }
    setDeal(next)
    setReady(true)
    setAnswered(null)
    setPeek(false)
  }, [onError, onOpenSettings])

  const restart = useCallback(() => {
    clearTimer()
    planned.current = plan?.() ?? []
    setIndex(0); setResults([]); setFinished(false)
    dealAt(0)
  }, [dealAt, plan])

  /** « Rejouer » depuis le bilan : la nouvelle série reprend le focus, le bouton qui l'avait vient de disparaître. */
  const replay = useCallback(() => { focusKeys.current = true; restart() }, [restart])

  // Le tirage est aléatoire : il n'a lieu que dans le navigateur, une fois le composant monté.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { restart(); return clearTimer }, [restart])

  useEffect(() => {
    if (!focusKeys.current || finished) return
    focusKeys.current = false
    keysRef.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [deal, finished])

  const spot = deal?.spot
  const buttons = useMemo(() => (spot ? drillButtons(spot) : []), [spot])
  const seats = useMemo(() => (spot ? seatsOf(spot) : undefined), [spot])
  const steps = useMemo(() => (spot ? pathOf(spot) : undefined), [spot])

  const goNext = useCallback(() => {
    clearTimer()
    keepFocus()
    if (index + 1 >= count) { setFinished(true); return }
    setIndex((value) => value + 1)
    dealAt(index + 1)
  }, [index, count, dealAt])

  const answer = useCallback((button: DrillButton) => {
    if (!deal || !ready || answered) return
    const grade = gradeOf(deal.spot, deal.hand, button)
    const right = grade !== 'wrong'
    const result: Answer = { hand: deal.hand, where: whereOf(deal.spot), userAction: button.text, correctAction: answerText(deal.spot, deal.hand), pts: right ? 1 : 0, picked: button.id, right, grade }
    setAnswered(result)
    setResults((previous) => [...previous, result])
    if (isExact(deal.spot, deal.hand, button)) timer.current = window.setTimeout(goNext, ADVANCE_MS)
  }, [deal, ready, answered, goNext])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Une touche maintenue ne doit pas répondre à la main suivante à la place du joueur.
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || finished) return
      if (keyScope === 'tool' && !rootRef.current?.contains(event.target as Node)) return
      const target = event.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (answered) {
        if ((event.key === 'Enter' || event.key === ' ') && target.tagName !== 'BUTTON') { event.preventDefault(); goNext() }
        return
      }
      const button = buttons.find((item) => item.shortcut === event.key.toLowerCase())
      if (button) answer(button)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [answered, finished, buttons, answer, goNext, keyScope])

  if (finished) return <Summary results={results} count={count} onReplay={replay} onOpenSettings={onOpenSettings} cta={cta} pitch={pitch} />
  if (!deal || !spot) return <div className="tr-main" />

  const points = results.reduce((sum, result) => sum + result.pts, 0)
  const revealed = !!answered || peek
  const kindLabel = SPOT_KINDS.find((item) => item.id === spot.kind)?.label
  const story = storyOf(spot)

  return (
    <div ref={rootRef} className={cx('tr-main', !ready && 'is-pending')} inert={!ready}>
      <section className="tr-spot" data-kind={spot.kind} aria-label="La main à jouer">
        <header className="tr-spot-head">
          <div>
            <h2 className="tr-spot-title">{seatName(spot.hero)} <span>{spot.depth} bb</span></h2>
            <p className="tr-spot-sub">{story}</p>
          </div>
          <dl className="tr-score">
            <div><dt>Main</dt><dd>{index + 1}/{count}</dd></div>
            <div><dt>Justes</dt><dd>{points}</dd></div>
          </dl>
        </header>
        {/* Le coup et la table vont ensemble : sur la landing, ils forment la scène de droite et les touches passent à gauche. Ailleurs, l'enveloppe ne compte pas (display: contents). */}
        <div className="tr-stage">
          <ActionPath position={spot.hero} stack={spot.depth} steps={steps} label={`Déroulé du coup. ${story}`} />
          <Table position={spot.hero} stack={spot.depth} cards={deal.cards} seats={seats} pot={potText(spot)} />
        </div>
        <p className="sr" aria-live="polite">Main {index + 1} sur {count}. {seatName(spot.hero)}, {spot.depth} blindes. {story} Pot : {potText(spot)}. Ta main : {cardsSentence(deal.cards)}.</p>
        <div ref={keysRef} className={cx('tr-keys', answered && 'is-judged')} role="group" aria-label="Ta décision">
          {buttons.map((button) => {
            // Après la réponse : la réponse de la main en vert, ta touche en rouge si elle est fausse ou en contour vert si elle est admise. Rien d'autre.
            const mark = answered ? keyMark(spot, deal.hand, button, answered.picked) : null
            return (
              <button
                key={button.id}
                type="button"
                className={cx('tr-key', mark && `is-${mark}`)}
                data-fam={button.family}
                onClick={() => answer(button)}
                onKeyDown={(event) => { if (event.repeat) event.preventDefault() }}
                aria-disabled={!!answered}
              >
                <KeyMark mark={mark} />
                <KeyLabel text={button.text} />
                <kbd aria-hidden="true">{button.shortcut}</kbd>
              </button>
            )
          })}
        </div>
        <div className={cx('tr-verdict', answered && (answered.right ? 'is-right' : 'is-wrong'))} aria-live="polite">
          {answered ? (
            <>
              <p>
                <strong className={cx('tr-verdict-tag', answered.grade === 'accepted' && 'is-accepted')}>{VERDICT_TAG[answered.grade]}</strong>
                {' '}{answered.hand} : {keepSizes(answered.correctAction)}.
              </p>
              <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={goNext}>{index + 1 >= count ? 'Voir le résultat' : 'Main suivante'}</button>
            </>
          ) : (
            <p className="t-3">Choisis ton action.</p>
          )}
        </div>
      </section>

      {withRange && (
        <section className="tr-panel" aria-label="La range de ce spot">
          <header className="tr-panel-head">
            <div>
              <p className="t-caps">{kindLabel}</p>
              <p className="tr-panel-title">{spot.title} · {spot.depth} bb</p>
            </div>
            {!answered && (
              <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" aria-pressed={peek} onClick={() => setPeek((value) => !value)}>
                {peek ? 'Masquer' : 'Voir la range'}
              </button>
            )}
          </header>
          <Matrix
            actionOf={(hand) => { const top = mainAction(spot, hand); return top && !(top.family === 'fold' && spot.hands[hand].length === 1) ? top.label : undefined }}
            mixOf={(hand) => spot.hands[hand].map((part) => ({ family: spot.actions[part.action].family, pct: part.pct }))}
            family={spotFamily}
            absent={(hand) => !mainAction(spot, hand)}
            current={deal.hand}
            revealed={revealed}
          />
          <div className={cx('tr-split', revealed && 'is-on')}>
            <div className="tr-split-bar" aria-hidden="true">
              {spot.actions.map((action) => <i key={action.label} data-fam={action.family} style={{ flexGrow: action.pct ?? 0 }} />)}
            </div>
            <dl className="tr-split-legend">
              {spot.actions.map((action) => (
                <div key={action.label}>
                  <dt><i data-fam={action.family} aria-hidden="true" />{action.text}</dt>
                  <dd>{action.pct === null ? '—' : formatPct(action.pct)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}
    </div>
  )
}
