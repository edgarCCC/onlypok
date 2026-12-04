'use client'
/* Lecteur vidéo qui suit le visionnage : YouTube (API IFrame officielle), Vimeo (protocole postMessage du
   lecteur, sans dépendance) ou fichier (<video>). Il reprend à `startAt`, remonte le temps au hook
   useWatchProgress (plages regardées, validation à 90 %, envoi à /api/progress) et expose seek() pour
   « Recommencer ». Il occupe tout son conteneur : le parent fixe le format (16/9). */
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { parseVideoUrl, withEmbedParams } from '@/lib/video-url'
import { useWatchProgress, type WatchInitial, type WatchSnapshot, type WatchTarget } from './useWatchProgress'

export interface TrackedVideoHandle {
  seek: (seconds: number) => void
  /** Envoie la progression non enregistrée, avant de passer à un autre lecteur. */
  flush: () => void
}

export interface TrackedVideoProps {
  url: string
  title: string
  autoPlay?: boolean
  /** Position de reprise, en secondes (0 = début). */
  startAt?: number
  /** Sans cible, la vidéo se lit sans rien enregistrer (aperçu, visiteur). */
  target?: WatchTarget | null
  initial?: WatchInitial
  poster?: string | null
  onCompleted?: () => void
  onProgress?: (snapshot: WatchSnapshot) => void
  onEnded?: () => void
  ref?: Ref<TrackedVideoHandle>
}

const FILL: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, display: 'block', background: '#000' }
const POLL_MS = 500

/* ── YouTube : chargement unique de l'API IFrame ─────────────────────────── */
interface YTPlayer {
  getCurrentTime(): number
  getDuration(): number
  seekTo(seconds: number, allowSeekAhead: boolean): void
  destroy(): void
}
interface YTNamespace {
  Player: new (element: HTMLElement, options: Record<string, unknown>) => YTPlayer
  PlayerState: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number; CUED: number }
}
type YTWindow = Window & { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }

let youtubeApi: Promise<YTNamespace> | null = null
function loadYouTubeApi(): Promise<YTNamespace> {
  const win = window as YTWindow
  if (win.YT?.Player) return Promise.resolve(win.YT)
  if (!youtubeApi) {
    youtubeApi = new Promise((resolve, reject) => {
      const previous = win.onYouTubeIframeAPIReady
      win.onYouTubeIframeAPIReady = () => { previous?.(); if (win.YT) resolve(win.YT) }
      const script = document.createElement('script')
      script.src = 'https://www.youtube.com/iframe_api'
      script.async = true
      script.onerror = () => { youtubeApi = null; reject(new Error('API YouTube indisponible')) }
      document.head.appendChild(script)
    })
  }
  return youtubeApi
}

/* ── Vimeo : messages du lecteur ──────────────────────────────────────────── */
const VIMEO_ORIGIN = 'https://player.vimeo.com'
interface VimeoMessage { event?: string; method?: string; data?: { seconds?: number; duration?: number }; value?: unknown }
function readVimeoMessage(data: unknown): VimeoMessage | null {
  if (typeof data === 'string') { try { return JSON.parse(data) as VimeoMessage } catch { return null } }
  return data && typeof data === 'object' ? data as VimeoMessage : null
}

export default function TrackedVideo({
  url, title, autoPlay = false, startAt = 0, target = null, initial, poster, onCompleted, onProgress, onEnded, ref,
}: TrackedVideoProps) {
  const parsed = parseVideoUrl(url)
  const provider = parsed?.provider ?? 'file'
  const track = useWatchProgress({ target, initial, onCompleted, onProgress })
  const trackRef = useRef(track)
  const endedRef = useRef(onEnded)
  useEffect(() => { trackRef.current = track; endedRef.current = onEnded })

  const ytHost = useRef<HTMLDivElement>(null)
  const ytPlayer = useRef<YTPlayer | null>(null)
  const vimeoFrame = useRef<HTMLIFrameElement>(null)
  const nativeVideo = useRef<HTMLVideoElement>(null)
  // Position de départ figée au montage : la reprise ne se rejoue pas quand la progression avance
  const [start] = useState(startAt)
  // Fichier : position voulue au chargement des métadonnées (« Recommencer » avant la lecture sur iOS)
  const nativeStart = useRef(start)
  const [failed, setFailed] = useState(false)

  useImperativeHandle(ref, () => ({
    seek: (seconds: number) => {
      const to = Math.max(0, seconds)
      trackRef.current.onSeeked()
      if (provider === 'youtube') {
        // seekTo n'existe qu'après onReady
        if (typeof ytPlayer.current?.seekTo === 'function') ytPlayer.current.seekTo(to, true)
      } else if (provider === 'vimeo') {
        vimeoFrame.current?.contentWindow?.postMessage({ method: 'setCurrentTime', value: to }, VIMEO_ORIGIN)
      } else {
        nativeStart.current = to
        if (nativeVideo.current) nativeVideo.current.currentTime = to
      }
    },
    flush: () => trackRef.current.flush(),
  }), [provider])

  /* YouTube */
  const youtubeId = provider === 'youtube' ? parsed?.id ?? null : null
  useEffect(() => {
    if (!youtubeId || !ytHost.current) return
    let cancelled = false
    let poll: ReturnType<typeof setInterval> | null = null
    const mount = document.createElement('div')
    ytHost.current.appendChild(mount)
    const stopPoll = () => { if (poll) clearInterval(poll); poll = null }

    loadYouTubeApi().then((YT) => {
      if (cancelled) return
      // Les getters n'existent qu'après onReady, et renvoient 0 ou undefined tant que la vidéo n'est pas chargée
      const sample = (playing: boolean) => {
        const player = ytPlayer.current
        if (!player || typeof player.getCurrentTime !== 'function') return
        const seconds = Number(player.getCurrentTime())
        const duration = Number(player.getDuration())
        if (Number.isFinite(seconds)) trackRef.current.onTime(seconds, Number.isFinite(duration) ? duration : 0, playing)
      }
      try {
      ytPlayer.current = new YT.Player(mount, {
        videoId: youtubeId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: autoPlay ? 1 : 0, rel: 0, playsinline: 1,
          start: Math.floor(start), origin: window.location.origin,
        },
        events: {
          onStateChange: ({ data }: { data: number }) => {
            if (data === YT.PlayerState.PLAYING) {
              // Point de départ de la plage, sans compter le saut éventuel qui précède
              trackRef.current.onSeeked(); sample(true)
              stopPoll()
              poll = setInterval(() => sample(true), POLL_MS)
            } else if (data === YT.PlayerState.PAUSED) {
              // Le bout lu depuis le dernier relevé compte (l'écart toléré écarte un saut)
              stopPoll(); sample(true); trackRef.current.onPause()
            } else if (data === YT.PlayerState.ENDED) {
              stopPoll(); trackRef.current.onEnded(); endedRef.current?.()
            } else if (data === YT.PlayerState.BUFFERING) {
              stopPoll()
            }
          },
          onError: () => setFailed(true), // 100 : privée ou supprimée, 101/150 : intégration refusée
        },
      })
      } catch {
        setFailed(true) // identifiant refusé par le constructeur
      }
    }).catch(() => { if (!cancelled) setFailed(true) })

    return () => {
      cancelled = true
      stopPoll()
      try { ytPlayer.current?.destroy() } catch { /* lecteur déjà retiré */ }
      ytPlayer.current = null
      mount.remove()
    }
  }, [youtubeId, autoPlay, start])

  /* Vimeo */
  const vimeoSrc = provider === 'vimeo' && parsed
    ? `${withEmbedParams(parsed.embedUrl, { autoplay: autoPlay ? '1' : '0' })}${start > 0 ? `#t=${Math.floor(start)}s` : ''}`
    : null
  useEffect(() => {
    if (!vimeoSrc) return
    const frame = vimeoFrame.current
    const send = (method: string, value?: unknown) => frame?.contentWindow?.postMessage(value === undefined ? { method } : { method, value }, VIMEO_ORIGIN)
    let lastSeconds = 0
    // Inconnu tant qu'aucun « play » n'est arrivé : en lecture automatique, il peut partir avant l'abonnement
    let playing: boolean | null = null
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== VIMEO_ORIGIN || event.source !== frame?.contentWindow) return
      const message = readVimeoMessage(event.data)
      if (!message?.event) return
      const seconds = message.data?.seconds
      const duration = message.data?.duration ?? 0
      switch (message.event) {
        case 'ready':
          // La reprise passe par le fragment #t= de l'URL : aucun setCurrentTime avant la lecture
          for (const name of ['play', 'pause', 'ended', 'timeupdate', 'seeked']) send('addEventListener', name)
          break
        case 'play':
          playing = true
          trackRef.current.onSeeked()
          if (typeof seconds === 'number') trackRef.current.onTime(seconds, duration, true)
          break
        case 'timeupdate':
          if (playing === null) playing = true // timeupdate n'arrive qu'en lecture
          if (typeof seconds === 'number') { lastSeconds = seconds; trackRef.current.onTime(seconds, duration, playing) }
          break
        case 'pause':
          trackRef.current.onTime(typeof seconds === 'number' ? seconds : lastSeconds, duration, playing === true)
          playing = false
          trackRef.current.onPause()
          break
        case 'seeked':
          trackRef.current.onSeeked()
          if (typeof seconds === 'number') trackRef.current.onTime(seconds, duration, false)
          break
        case 'ended':
          playing = false
          trackRef.current.onEnded()
          endedRef.current?.()
          break
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [vimeoSrc, start])

  if (failed) {
    return (
      <div style={{ ...FILL, display: 'grid', placeItems: 'center', color: 'var(--text-2)', fontSize: 13, textAlign: 'center', padding: 16 }}>
        Vidéo indisponible : elle est peut-être privée ou supprimée.
      </div>
    )
  }

  if (provider === 'youtube') return <div ref={ytHost} style={FILL} title={title} className="tv-youtube" />

  if (provider === 'vimeo' && vimeoSrc) {
    return (
      <iframe ref={vimeoFrame} src={vimeoSrc} title={title} style={FILL}
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowFullScreen
        onLoad={() => {
          // Filet si le message « ready » est parti avant l'écoute : s'abonner une seconde fois est sans effet de bord
          const win = vimeoFrame.current?.contentWindow
          for (const name of ['play', 'pause', 'ended', 'timeupdate', 'seeked']) win?.postMessage({ method: 'addEventListener', value: name }, VIMEO_ORIGIN)
        }} />
    )
  }

  const video = nativeVideo
  return (
    <video
      ref={video}
      src={url}
      title={title}
      controls
      playsInline
      autoPlay={autoPlay}
      poster={poster ?? undefined}
      style={FILL}
      onLoadedMetadata={() => { if (nativeStart.current > 0 && video.current) video.current.currentTime = nativeStart.current }}
      onPlay={() => { const v = video.current; track.onSeeked(); if (v) track.onTime(v.currentTime, v.duration, true) }}
      onTimeUpdate={() => { const v = video.current; if (v) track.onTime(v.currentTime, v.duration, !v.paused && !v.seeking) }}
      onSeeking={() => track.onSeeked()}
      onPause={() => { const v = video.current; if (v && !v.seeking) track.onTime(v.currentTime, v.duration, true); track.onPause() }}
      onEnded={() => { track.onEnded(); onEnded?.() }}
    />
  )
}
