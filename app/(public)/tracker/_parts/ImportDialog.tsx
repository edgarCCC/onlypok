'use client'
// Import : on dépose des fichiers .txt ou .zip, on lit le compte rendu, puis on enregistre.
// Rien n'est écrit en base avant le bouton « Enregistrer ».
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { extractTxtFromZip } from '@/lib/parsers/unzip'
import { importFiles, type ImportResult, type SourceFile } from '@/lib/tracker/import'
import { splitNewAndKnown } from '@/lib/tracker/stats'
import { cents } from '@/lib/tracker/types'
import { signedEuro, pnlClass } from './format'
import { useTracker } from './TrackerData'

const SKIP_REASON = { unknown_format: 'format non reconnu', empty: 'aucun tournoi à l’intérieur' } as const
const MAX_SHOWN = 6

async function readAll(files: readonly File[]): Promise<{ sources: SourceFile[]; unreadable: string[] }> {
  const sources: SourceFile[] = []
  const unreadable: string[] = []
  for (const file of files) {
    const lower = file.name.toLowerCase()
    try {
      if (lower.endsWith('.zip')) {
        const inside = await extractTxtFromZip(file)
        sources.push(...inside.map((entry) => ({ name: entry.name.split('/').pop() ?? entry.name, text: entry.content })))
      } else if (lower.endsWith('.txt')) {
        sources.push({ name: file.name, text: await file.text() })
      } else {
        unreadable.push(file.name)
      }
    } catch (error) {
      console.error('[tracker] lecture', file.name, error instanceof Error ? error.message : error)
      unreadable.push(file.name)
    }
  }
  return { sources, unreadable }
}

export default function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { tournaments, saveTournaments } = useTracker()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [reading, setReading] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [unreadable, setUnreadable] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<number | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const reset = () => { setResult(null); setUnreadable([]); setError(''); setDone(null); setReading(false) }
  const close = () => { reset(); onClose() }

  const take = async (files: readonly File[]) => {
    if (files.length === 0) return
    reset()
    setReading(true)
    const { sources, unreadable: refused } = await readAll(files)
    // La lecture de milliers de fichiers bloque l'affichage : on laisse d'abord passer le message « Lecture… »
    await new Promise((resolve) => window.setTimeout(resolve, 20))
    setResult(importFiles(sources))
    setUnreadable(refused)
    setReading(false)
  }
  const onDrop = (event: DragEvent) => { event.preventDefault(); setDragging(false); void take([...event.dataTransfer.files]) }

  const split = result ? splitNewAndKnown(result.tournaments, tournaments) : null
  const skipped = [...(result?.report.skipped.map((item) => `${item.name} : ${SKIP_REASON[item.reason]}`) ?? []), ...unreadable.map((name) => `${name} : ni .txt ni .zip lisible`)]
  const profit = result ? cents(result.tournaments.reduce((sum, tournament) => sum + tournament.netProfit, 0)) : 0

  const save = async () => {
    if (!result || result.tournaments.length === 0) return
    setSaving(true)
    setError('')
    const failure = await saveTournaments(result.tournaments)
    setSaving(false)
    if (failure) { setError(failure); return }
    setDone(result.tournaments.length)
    setResult(null)
  }

  return (
    <dialog ref={dialogRef} className="tk-dialog" aria-labelledby="tk-import-title" onClose={close}>
      <h2 id="tk-import-title" className="t-heading">Importer des tournois</h2>

      {done !== null ? (
        <>
          <p role="status">{done} {done > 1 ? 'tournois enregistrés' : 'tournoi enregistré'}. Tes chiffres sont à jour.</p>
          <div className="tk-dialog-actions">
            <button type="button" className="ui-btn ui-btn-secondary" onClick={reset}>Importer d’autres fichiers</button>
            <button type="button" className="ui-btn ui-btn-primary" onClick={close}>Terminé</button>
          </div>
        </>
      ) : (
        <>
          <p className="t-2">Dépose tes historiques Winamax ou Betclic, en fichiers .txt ou dans un .zip. Un tournoi déjà enregistré est mis à jour, jamais compté deux fois.</p>
          <button type="button" className="tk-drop" data-over={dragging || undefined} onClick={() => inputRef.current?.click()}
            onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
            <b>{reading ? 'Lecture des fichiers…' : dragging ? 'Lâche les fichiers ici' : 'Déposer des fichiers, ou cliquer pour les choisir'}</b>
            <span>Winamax : dossier « history » de ton compte. Betclic : l’export de l’historique des mains.</span>
          </button>
          <input ref={inputRef} type="file" multiple accept=".txt,.zip" hidden onChange={(event) => { void take([...(event.target.files ?? [])]); event.target.value = '' }} />

          {result && split && (
            <div className="tk-report" role="status">
              {result.tournaments.length === 0 ? (
                <p>Aucun tournoi trouvé dans ces fichiers.</p>
              ) : (
                <dl className="tk-report-nums">
                  <div><dt>Tournois trouvés</dt><dd>{result.tournaments.length}</dd></div>
                  <div><dt>Nouveaux</dt><dd>{split.fresh.length}</dd></div>
                  <div><dt>Déjà enregistrés</dt><dd>{split.already.length}</dd></div>
                  <div><dt>Résultat</dt><dd className={pnlClass(profit)}>{signedEuro(profit)}</dd></div>
                </dl>
              )}
              {result.report.withoutResult > 0 && (
                <p className="t-2">{result.report.withoutResult} {result.report.withoutResult > 1 ? 'tournois n’ont' : 'tournoi n’a'} pas encore de classement : il manque le fichier de résumé, ou le tournoi est en cours. {result.report.withoutResult > 1 ? 'Ils comptent pour leur buy-in' : 'Il compte pour son buy-in'} en attendant.</p>
              )}
              {skipped.length > 0 && (
                <details className="tk-skipped">
                  <summary>{skipped.length} {skipped.length > 1 ? 'fichiers ignorés' : 'fichier ignoré'}</summary>
                  <ul>
                    {skipped.slice(0, MAX_SHOWN).map((line) => <li key={line}>{line}</li>)}
                    {skipped.length > MAX_SHOWN && <li>et {skipped.length - MAX_SHOWN} autres</li>}
                  </ul>
                </details>
              )}
            </div>
          )}
          {error && <p className="ui-field-error" role="alert">{error}</p>}

          <div className="tk-dialog-actions">
            <button type="button" className="ui-btn ui-btn-secondary" onClick={close}>Annuler</button>
            <button type="button" className="ui-btn ui-btn-primary" disabled={!result || result.tournaments.length === 0 || saving} aria-busy={saving} onClick={save}>
              {saving ? 'Enregistrement…' : result && result.tournaments.length > 0 ? `Enregistrer ${result.tournaments.length} ${result.tournaments.length > 1 ? 'tournois' : 'tournoi'}` : 'Enregistrer'}
            </button>
          </div>
        </>
      )}
    </dialog>
  )
}
