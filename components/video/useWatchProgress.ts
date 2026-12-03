'use client'
/* Suivi du visionnage d'une vidéo, quel que soit le lecteur (YouTube, Vimeo, fichier) : le lecteur appelle
   onTime à chaque relevé de temps, onPause, onEnded, onSeeked. Le hook accumule les plages réellement
   regardées (lib/video-progress.ts), valide la vidéo à 90 % et envoie la progression à POST /api/progress :
   toutes les 15 s de lecture, à la pause, à la fin, à la validation, et à la fermeture de la page (fetch keepalive). */
import { useCallback, useEffect, useRef } from 'react'
import { addPlayback, isWatched, maxPlaybackJump, watchedRatio, type Range } from '@/lib/video-progress'

export interface WatchTarget { formationId: string; lessonId: string | null }
export interface WatchSnapshot { position: number; duration: number; ratio: number; completed: boolean }
export interface WatchInitial { ranges?: readonly Range[] | null; completed?: boolean }

const FLUSH_EVERY_PLAYED_SECONDS = 15
const ENDPOINT = '/api/progress'

export interface WatchProgressOptions {
  /** Sans cible (aperçu, élève non connecté), rien n'est suivi ni envoyé. */
  target: WatchTarget | null
  initial?: WatchInitial
  /** Appelé une fois, quand la vidéo passe le seuil de validation. */
  onCompleted?: () => void
  /** Appelé à chaque envoi : position et part regardée, pour l'affichage. */
  onProgress?: (snapshot: WatchSnapshot) => void
}

export interface WatchProgressHandlers {
  onTime: (seconds: number, duration: number, playing: boolean) => void
  onPause: () => void
  onEnded: () => void
  onSeeked: () => void
}

export function useWatchProgress({ target, initial, onCompleted, onProgress }: WatchProgressOptions): WatchProgressHandlers {
  const ranges = useRef<Range[]>([...(initial?.ranges ?? [])])
  const completed = useRef(Boolean(initial?.completed))
  const last = useRef<number | null>(null)
  const lastWall = useRef(0)
  const position = useRef(0)
  const flushedPosition = useRef(0)
  const duration = useRef(0)
  const playedSinceFlush = useRef(0)
  const dirty = useRef(false)
  const targetRef = useRef(target)
  const callbacks = useRef({ onCompleted, onProgress })
  useEffect(() => { targetRef.current = target; callbacks.current = { onCompleted, onProgress } })

  const payload = useCallback((): string | null => {
    const current = targetRef.current
    if (!current || duration.current <= 0) return null
    return JSON.stringify({
      formationId: current.formationId,
      lessonId: current.lessonId,
      position: Math.min(position.current, duration.current),
      duration: duration.current,
      ranges: ranges.current,
    })
  }, [])

  /** Envoi en fetch keepalive : la requête part même si la page se ferme (pagehide), en JSON comme la route l'exige. */
  const flush = useCallback(() => {
    if (!dirty.current) return
    const body = payload()
    if (!body) return
    dirty.current = false
    playedSinceFlush.current = 0
    flushedPosition.current = position.current
    callbacks.current.onProgress?.({ position: position.current, duration: duration.current, ratio: watchedRatio(ranges.current, duration.current), completed: completed.current })
    fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })
      .then((res) => { if (!res.ok && res.status !== 401 && res.status !== 403) dirty.current = true })
      .catch(() => { dirty.current = true }) // réseau coupé : renvoyé au prochain envoi
  }, [payload])

  const onTime = useCallback((seconds: number, total: number, playing: boolean) => {
    if (!Number.isFinite(seconds) || seconds < 0) return
    if (Number.isFinite(total) && total > 0) duration.current = total
    const wall = performance.now()
    if (playing && last.current !== null) {
      const delta = seconds - last.current
      // L'écart toléré suit le temps réel écoulé (onglet en arrière-plan) ; au-delà, c'est un déplacement : rien n'est compté
      const maxJump = maxPlaybackJump((wall - lastWall.current) / 1000)
      if (delta > 0 && delta <= maxJump) {
        ranges.current = addPlayback(ranges.current, last.current, seconds, maxJump)
        playedSinceFlush.current += delta
      }
    }
    last.current = playing ? seconds : null
    lastWall.current = wall
    // Comparé à la dernière position envoyée (pas au relevé précédent, qui n'avance que d'une demi-seconde)
    if (Math.abs(seconds - flushedPosition.current) >= 1) dirty.current = true
    position.current = seconds
    if (!completed.current && isWatched(ranges.current, duration.current)) {
      completed.current = true
      dirty.current = true
      callbacks.current.onCompleted?.()
      flush()
      return
    }
    if (playedSinceFlush.current >= FLUSH_EVERY_PLAYED_SECONDS) { dirty.current = true; flush() }
  }, [flush])

  const onPause = useCallback(() => { last.current = null; flush() }, [flush])
  const onSeeked = useCallback(() => { last.current = null }, [])
  const onEnded = useCallback(() => {
    // Le dernier relevé tombe souvent une fraction de seconde avant la fin : on la complète
    if (last.current !== null && duration.current > 0) {
      ranges.current = addPlayback(ranges.current, last.current, duration.current, maxPlaybackJump((performance.now() - lastWall.current) / 1000))
      position.current = duration.current
    }
    last.current = null
    dirty.current = true
    if (!completed.current && isWatched(ranges.current, duration.current)) {
      completed.current = true
      callbacks.current.onCompleted?.()
    }
    flush()
  }, [flush])

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    const onPageHide = () => flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
      flush() // fermeture du lecteur ou changement de leçon
    }
  }, [flush])

  return { onTime, onPause, onEnded, onSeeked }
}
