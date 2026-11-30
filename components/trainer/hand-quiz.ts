/* Quiz de mains : ce que chaque touche montre une fois la réponse donnée. Pur et sans état : testable seul. */
import type { QuizAction } from '@/lib/ranges/quiz-questions'
import type { KeyMarkKind } from './KeyMark'

/** Rien n'est marqué avant la réponse. Ensuite la bonne ligne passe en vert, choisie ou non, et le choix du joueur en rouge s'il est faux. */
export function quizMark(option: QuizAction, correct: QuizAction, picked: QuizAction | null): KeyMarkKind {
  if (picked === null) return null
  if (option === correct) return 'right'
  return option === picked ? 'wrong' : null
}
