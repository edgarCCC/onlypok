import { test, expect } from '@playwright/test'
import { QUIZ_QUESTIONS } from '../../lib/ranges/quiz-questions'
import { quizMark } from '../../components/trainer/hand-quiz'

/* Quiz de mains : ce que chaque touche montre une fois la réponse donnée.
   Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test hand-quiz --reporter=list */

test.describe('Quiz de mains : marquage des touches', () => {
  test('avant la réponse, aucune touche n’est marquée', () => {
    for (const question of QUIZ_QUESTIONS) {
      const marks = question.options.map((option) => quizMark(option, question.correct, null))

      expect(marks.every((mark) => mark === null)).toBe(true)
    }
  })

  test('une bonne réponse passe en vert, seule', () => {
    for (const question of QUIZ_QUESTIONS) {
      // Act
      const marks = question.options.map((option) => quizMark(option, question.correct, question.correct))

      // Assert
      expect(marks.filter((mark) => mark === 'right')).toHaveLength(1)
      expect(marks).not.toContain('wrong')
      expect(quizMark(question.correct, question.correct, question.correct)).toBe('right')
    }
  })

  test('une erreur passe en rouge et la bonne ligne s’allume en vert', () => {
    for (const question of QUIZ_QUESTIONS) {
      for (const picked of question.options.filter((option) => option !== question.correct)) {
        // Act
        const marks = question.options.map((option) => quizMark(option, question.correct, picked))

        // Assert
        expect(quizMark(picked, question.correct, picked)).toBe('wrong')
        expect(quizMark(question.correct, question.correct, picked)).toBe('right')
        expect(marks.filter((mark) => mark !== null)).toHaveLength(2)
      }
    }
  })

  test('chaque question propose sa bonne réponse parmi ses touches', () => {
    for (const question of QUIZ_QUESTIONS) expect(question.options).toContain(question.correct)
  })
})
