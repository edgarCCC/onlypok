import { test, expect } from '@playwright/test'
import {
  COMPLETE_RATIO, MAX_RANGES, SEEK_JUMP_SECONDS, addPlayback, capRanges, formatTimecode, isWatched, maxPlaybackJump, mergeRanges,
  resumeAt, sameVideoDuration, sanitizeRanges, watchedRatio, watchedSeconds,
} from '../../lib/video-progress'

/* Progression vidéo : plages regardées, validation à 90 %, reprise.
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test video-progress --reporter=list */

test.describe('Progression vidéo : plages', () => {
  test('fusionne les plages qui se touchent ou se chevauchent, trie, ignore les invalides', () => {
    expect(mergeRanges([[10, 20], [0, 5], [19.5, 30], [5.5, 6], [40, 40], [50, 45], [NaN, 3]])).toEqual([[0, 6], [10, 30]])
  })

  test('la lecture continue s’ajoute, un saut (déplacement dans la vidéo) ne compte pas', () => {
    let ranges = addPlayback([], 0, 1)
    ranges = addPlayback(ranges, 1, 2)
    ranges = addPlayback(ranges, 2, 120)   // saut de 118 s : déplacement
    ranges = addPlayback(ranges, 120, 121)
    expect(ranges).toEqual([[0, 2], [120, 121]])
    expect(watchedSeconds(ranges)).toBe(3)
  })

  test('un retour en arrière ne compte pas, revoir un passage ne compte qu’une fois', () => {
    let ranges = addPlayback([], 10, 12)
    ranges = addPlayback(ranges, 12, 5)    // retour en arrière
    ranges = addPlayback(ranges, 10, 12)   // revu
    expect(watchedSeconds(ranges)).toBe(2)
  })

  test('onglet en arrière-plan : un relevé espacé compte si l’écart suit le temps réel écoulé', () => {
    expect(maxPlaybackJump(0.5)).toBe(SEEK_JUMP_SECONDS)
    expect(maxPlaybackJump(60)).toBe(121.5)
    expect(addPlayback([], 100, 160, maxPlaybackJump(61))).toEqual([[100, 160]])   // 60 s lus en 61 s
    expect(addPlayback([], 100, 400, maxPlaybackJump(61))).toEqual([])             // 300 s en 61 s : déplacement
  })

  test('les secondes regardées sont bornées à la durée', () => {
    expect(watchedSeconds([[0, 50], [90, 130]], 100)).toBe(60)
  })
})

test.describe('Progression vidéo : validation', () => {
  test('validée à partir de 90 % regardés, pas avant', () => {
    expect(COMPLETE_RATIO).toBe(0.9)
    expect(isWatched([[0, 89]], 100)).toBe(false)
    expect(isWatched([[0, 90]], 100)).toBe(true)
    expect(isWatched([[0, 45], [50, 95]], 100)).toBe(true)
  })

  test('avancer jusqu’à la fin sans regarder ne valide pas', () => {
    let ranges = addPlayback([], 0, 3)
    ranges = addPlayback(ranges, 3, 595)   // saut à la fin
    ranges = addPlayback(ranges, 595, 598)
    expect(isWatched(ranges, 600)).toBe(false)
    expect(watchedRatio(ranges, 600)).toBeCloseTo(0.01, 2)
  })

  test('durée inconnue : jamais validée, ratio nul', () => {
    expect(isWatched([[0, 100]], 0)).toBe(false)
    expect(watchedRatio([[0, 100]], null)).toBe(0)
  })
})

test.describe('Progression vidéo : reprise', () => {
  test('reprend à la dernière position, sauf au tout début ou près de la fin', () => {
    expect(resumeAt(245.7, 600)).toBe(245)
    expect(resumeAt(3, 600)).toBe(0)
    expect(resumeAt(590, 600)).toBe(0)
    expect(resumeAt(null, 600)).toBe(0)
    expect(resumeAt(120, null)).toBe(120)
  })

  test('code temporel lisible', () => {
    expect(formatTimecode(0)).toBe('0:00')
    expect(formatTimecode(65)).toBe('1:05')
    expect(formatTimecode(3729)).toBe('1:02:09')
    expect(formatTimecode(-4)).toBe('0:00')
  })
})

test.describe('Progression vidéo : données reçues du navigateur', () => {
  test('plages valides : bornées à la durée et fusionnées', () => {
    expect(sanitizeRanges([[-5, 10], [8, 20], [580, 700]], 600)).toEqual([[0, 20], [580, 600]])
  })

  test('forme invalide : rejetée', () => {
    expect(sanitizeRanges('0-10', 600)).toBeNull()
    expect(sanitizeRanges([[0, '10']], 600)).toBeNull()
    expect(sanitizeRanges([[0, 10, 20]], 600)).toBeNull()
    expect(sanitizeRanges([[0, Infinity]], 600)).toBeNull()
    expect(sanitizeRanges(Array.from({ length: MAX_RANGES * 2 + 1 }, (_, i) => [i * 10, i * 10 + 1]), 100000)).toBeNull()
  })

  test('trop de plages : plafonnées en gardant les plus longues, sans jamais compter un passage sauté', () => {
    const many = Array.from({ length: MAX_RANGES + 50 }, (_, i): [number, number] => [i * 4, i * 4 + (i % 2 ? 1 : 2)])
    const capped = capRanges(many)
    expect(capped.length).toBeLessThanOrEqual(MAX_RANGES)
    expect(watchedSeconds(capped)).toBeLessThanOrEqual(watchedSeconds(many))
    // Survol d'une vidéo de 2 h : 2 s regardées toutes les 12 s → environ 17 %, jamais validée
    const skim = Array.from({ length: 600 }, (_, i): [number, number] => [i * 12, i * 12 + 2])
    expect(isWatched(capRanges(skim), 7200)).toBe(false)
  })

  test('même vidéo si la durée concorde, sinon remplacée', () => {
    expect(sameVideoDuration(600, 603)).toBe(true)
    expect(sameVideoDuration(3600, 3650)).toBe(true)
    expect(sameVideoDuration(3600, 1200)).toBe(false)
    expect(sameVideoDuration(null, 1200)).toBe(true)
  })
})
