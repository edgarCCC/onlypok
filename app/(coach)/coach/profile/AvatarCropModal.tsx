'use client'
// Recadrage rond de la photo de profil : on déplace, on zoome, on valide. Sort un JPEG carré de 400 px.
import { useEffect, useRef, useState } from 'react'

const SIZE = 280
const EXPORT_SIZE = 400
const MAX_SCALE = 8

interface AvatarCropModalProps { file: File; onConfirm: (blob: Blob) => void; onClose: () => void }

export default function AvatarCropModal({ file, onConfirm, onClose }: AvatarCropModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [fit, setFit] = useState(0.1)
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  useEffect(() => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const fitScale = Math.max(SIZE / img.naturalWidth, SIZE / img.naturalHeight)
      setFit(fitScale)
      setScale(fitScale)
      setOffset({ x: 0, y: 0 })
      setImage(img)
    }
    img.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d')
    if (!context || !image) return
    context.clearRect(0, 0, SIZE, SIZE)
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale
    context.drawImage(image, SIZE / 2 - width / 2 + offset.x, SIZE / 2 - height / 2 + offset.y, width, height)
  }, [image, scale, offset])

  const zoom = (next: number) => setScale(Math.min(MAX_SCALE, Math.max(fit, next)))

  const confirm = () => {
    if (!image) return
    const out = document.createElement('canvas')
    out.width = EXPORT_SIZE
    out.height = EXPORT_SIZE
    const context = out.getContext('2d')
    if (!context) return
    const ratio = EXPORT_SIZE / SIZE
    const width = image.naturalWidth * scale * ratio
    const height = image.naturalHeight * scale * ratio
    context.drawImage(image, EXPORT_SIZE / 2 - width / 2 + offset.x * ratio, EXPORT_SIZE / 2 - height / 2 + offset.y * ratio, width, height)
    out.toBlob((blob) => { if (blob) onConfirm(blob) }, 'image/jpeg', 0.93)
  }

  return (
    <div className="cp-crop-back" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="cp-crop" role="dialog" aria-modal="true" aria-labelledby="cp-crop-title">
        <div>
          <h2 id="cp-crop-title" className="t-heading">Recadrer la photo</h2>
          <p className="t-3" style={{ fontSize: 'var(--text-label)' }}>Glisse la photo pour la placer, puis règle le zoom.</p>
        </div>
        <canvas
          ref={canvasRef} width={SIZE} height={SIZE}
          onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY } }}
          onPointerMove={(event) => {
            const from = drag.current
            if (!from || from.id !== event.pointerId) return
            const dx = event.clientX - from.x
            const dy = event.clientY - from.y
            drag.current = { id: from.id, x: event.clientX, y: event.clientY }
            setOffset((prev) => ({ x: prev.x + dx, y: prev.y + dy }))
          }}
          onPointerUp={() => { drag.current = null }}
          onPointerCancel={() => { drag.current = null }}
          onWheel={(event) => zoom(scale - event.deltaY * 0.003)}
        />
        <label className="cp-crop-zoom">
          Zoom
          <input type="range" min={Math.round(fit * 100)} max={Math.round(Math.max(fit * 4, 1) * 100)} value={Math.round(scale * 100)} onChange={(event) => zoom(Number(event.target.value) / 100)} />
        </label>
        <div className="cp-crop-actions">
          <button type="button" className="ui-btn ui-btn-secondary" onClick={onClose}>Annuler</button>
          <button type="button" className="ui-btn ui-btn-primary" onClick={confirm} disabled={!image}>Valider la photo</button>
        </div>
      </div>
    </div>
  )
}
