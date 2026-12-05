import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { addDoc, collection, doc, getDocs, query, updateDoc, where } from 'firebase/firestore'
import { Check, FileText, Printer, UserRound } from 'lucide-react'
import { db } from '../lib/firebase'
import type { AccessProfile, LabId, PaperPrintLog } from '../types'
import { Empty } from '../components/ui'

export function PaperPrinterPage({
  activeLab,
  profile,
  canManage,
  formatDate,
}: {
  activeLab: LabId
  profile: AccessProfile
  canManage: boolean
  formatDate: (value?: string | null) => string
}) {
  const [logs, setLogs] = useState<PaperPrintLog[]>([])
  const [pages, setPages] = useState('1')
  const [colorMode, setColorMode] = useState<'pb' | 'color'>('pb')
  const [purpose, setPurpose] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadLogs = useCallback(async () => {
    const firestore = db
    if (!firestore) return
    try {
      const q = canManage
        ? query(collection(firestore, 'paper_print_logs'), where('lab_id', '==', activeLab))
        : query(collection(firestore, 'paper_print_logs'), where('lab_id', '==', activeLab), where('user_id', '==', profile.id))
      const snap = await getDocs(q)
      setLogs(
        snap.docs
          .map((d) => ({ ...d.data(), id: d.id }) as PaperPrintLog)
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
      )
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar os registros da impressora de papel.')
    }
  }, [activeLab, canManage, profile.id])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadLogs() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadLogs])

  const submitUsage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db) return
    const qty = Math.max(1, Number(pages) || 1)
    try {
      await addDoc(collection(db, 'paper_print_logs'), {
        lab_id: activeLab,
        user_id: profile.id,
        user_name: profile.full_name,
        pages: qty,
        color_mode: colorMode,
        purpose: purpose.trim(),
        status: 'scheduled',
        created_at: new Date().toISOString(),
      })
      setPages('1')
      setPurpose('')
      setNotice('Uso da impressora de papel marcado com sucesso.')
      await loadLogs()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível registrar o uso.')
    }
  }

  const markCompleted = async (item: PaperPrintLog) => {
    if (!db || !canManage) return
    try {
      await updateDoc(doc(db, 'paper_print_logs', item.id), { status: 'completed' })
      await loadLogs()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir o registro.')
    }
  }

  const totalPages = logs.reduce((sum, item) => sum + item.pages, 0)

  return (
    <section className="resource-module-page">
      {error && <div className="error-note"><span>{error}</span></div>}
      {notice && <div className="success-note"><span>{notice}</span></div>}

      <form className="settings-card resource-add-form" onSubmit={submitUsage}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <h3><Printer size={16} style={{ verticalAlign: '-2px', marginRight: 6 }} />Marcar uso da Impressora de Papel</h3>
          <span className="pill available">{totalPages} páginas registradas</span>
        </div>
        <div className="resource-form-grid">
          <label>
            Quantidade de páginas
            <input type="number" min="1" max="500" value={pages} onChange={(e) => setPages(e.target.value)} required />
          </label>
          <label>
            Modo de impressão
            <select value={colorMode} onChange={(e) => setColorMode(e.target.value as 'pb' | 'color')}>
              <option value="pb">Preto e Branco (P&B)</option>
              <option value="color">Colorido</option>
            </select>
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            Documento / Finalidade
            <input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Ex.: Apostila do minicurso, etiquetas, artigo..." maxLength={200} required />
          </label>
        </div>
        <button type="submit" className="primary-button compact-btn">
          <FileText size={15} /> Marcar utilização
        </button>
      </form>

      {logs.length === 0 ? (
        <Empty text="Nenhum uso da impressora de papel registrado neste laboratório." />
      ) : (
        <div className="reservation-list">
          {logs.map((item) => (
            <div className="reservation-card" key={item.id}>
              <div className="reservation-info">
                <strong>{item.purpose}</strong>
                <div className="reservation-meta">
                  <span><UserRound size={13} /> {item.user_name} · {formatDate(item.created_at)}</span>
                  <span>{item.pages} {item.pages === 1 ? 'página' : 'páginas'} · {item.color_mode === 'color' ? 'Colorido' : 'P&B'}</span>
                </div>
              </div>
              <span className={`pill ${item.status === 'completed' ? 'available' : 'reservation-pending'}`}>
                {item.status === 'completed' ? 'Impresso' : 'Marcado p/ uso'}
              </span>
              {canManage && item.status === 'scheduled' && (
                <div className="reservation-actions">
                  <button type="button" className="approve-button" onClick={() => { void markCompleted(item) }}>
                    <Check size={15} /> Concluir
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
