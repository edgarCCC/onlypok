'use client'
// Quiz de mains : un spot, une décision, le raisonnement. La première question est fixe (même rendu serveur et navigateur), la suite est tirée au sort.
// Le résultat se lit comme dans le drill : la bonne ligne en vert, l'erreur en rouge, un bandeau « Juste » ou « Faux », puis le raisonnement.
import { useEffect, useRef, useState } from 'react'
import { cx } from '@/lib/cx'
import { QUIZ_QUESTIONS, type QuizAction } from '@/lib/ranges/quiz-questions'
import { quizMark } from './hand-quiz'
import KeyMark from './KeyMark'
import ToolBar from './ToolBar'
import './trainer.css'

const FAMILY: Partial<Record<QuizAction, string>> = { Raise: 'raise', Jam: 'allin', '3-bet': 'threebet', Call: 'call', Fold: 'fold', Check: 'fold' }

export default function HandQuiz({ backHref = '/trainer' }: { backHref?: string }) {
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<QuizAction | null>(null)
  const [score, setScore] = useState({ correct: 0, total: 0 })
  const keysRef = useRef<HTMLDivElement>(null)
  const focusKeys = useRef(false)

  const question = QUIZ_QUESTIONS[index]
  const answered = selected !== null
  const success = selected === question.correct

  const pick = (action: QuizAction) => {
    if (answered) return
    setSelected(action)
    setScore((s) => ({ correct: s.correct + (action === question.correct ? 1 : 0), total: s.total + 1 }))
  }
  const next = () => {
    let following = index
    while (following === index) following = Math.floor(Math.random() * QUIZ_QUESTIONS.length)
    focusKeys.current = true
    setIndex(following)
    setSelected(null)
  }

  // « Question suivante » disparaît avec la réponse : le focus qu'il portait passe aux touches de la nouvelle question, au lieu de retomber en haut de page.
  useEffect(() => {
    if (!focusKeys.current) return
    focusKeys.current = false
    keysRef.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [index])

  return (
    <div className="tr">
      <ToolBar
        backHref={backHref}
        title="Quiz de mains"
        actions={score.total > 0 ? (
          <dl className="tr-score tr-score-inline">
            <div><dt>Justes</dt><dd>{score.correct}/{score.total}</dd></div>
            <div><dt>Réussite</dt><dd>{Math.round((score.correct / score.total) * 100)} %</dd></div>
          </dl>
        ) : undefined}
      />
      <div className="qz">
        <p className="qz-meta"><span>{question.position}</span><span>{question.stack.replace('BB', ' bb')}</span><span>{question.difficulty}</span></p>
        <h2 className="qz-hand">{question.hand}{question.board && <span className="qz-board">{question.board}</span>}</h2>
        <p className="qz-action">{question.action}</p>
        <div ref={keysRef} className={cx('tr-keys', answered && 'is-judged')} role="group" aria-label="Ta décision">
          {question.options.map((option) => {
            const mark = quizMark(option, question.correct, selected)
            return (
              <button
                key={option}
                type="button"
                data-fam={FAMILY[option] ?? 'fold'}
                className={cx('tr-key', mark && `is-${mark}`)}
                aria-disabled={answered}
                onClick={() => pick(option)}
                // Entrée maintenue sur « Question suivante » ne doit pas répondre à la question qui arrive.
                onKeyDown={(event) => { if (event.repeat) event.preventDefault() }}
              >
                <KeyMark mark={mark} />{option}
              </button>
            )
          })}
        </div>
        <div className="qz-answer" aria-live="polite">
          <div className={cx('tr-verdict', answered && (success ? 'is-right' : 'is-wrong'))}>
            {answered ? (
              <>
                <p><strong className="tr-verdict-tag">{success ? 'Juste' : 'Faux'}</strong>{' '}La bonne ligne&nbsp;: {question.correct}.</p>
                <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={next}>Question suivante</button>
              </>
            ) : <p className="t-3">Choisis ta ligne, le raisonnement s’affiche ensuite.</p>}
          </div>
          {answered && <p className="qz-why">{question.explanation}</p>}
        </div>
      </div>
    </div>
  )
}
