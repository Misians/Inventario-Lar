import { useMemo, useState } from 'react'
import { AlertCircle, ArrowDownToLine, Check, Search } from 'lucide-react'
import type { Equipment, Loan } from '../types'
import { Empty } from '../components/ui'

export function HistoryPage({
  loans,
  equipment,
  formatDate,
}: {
  loans: Loan[]
  equipment: Equipment[]
  formatDate: (value?: string | null) => string
}) {
  const [filter, setFilter] = useState<'all' | 'active' | 'overdue' | 'returned'>('all')
  const [search, setSearch] = useState('')
  const [now] = useState(() => Date.now())

  const enriched = useMemo(() => loans.map((loan) => {
    const item = equipment.find((entry) => entry.id === loan.equipment_id)
    const isOverdue = !loan.returned_at && new Date(loan.expected_return_at).getTime() < now
    return { loan, item, isOverdue }
  }), [equipment, loans, now])

  const filtered = useMemo(() => enriched.filter(({ loan, item, isOverdue }) => {
    if (filter === 'active' && loan.returned_at) return false
    if (filter === 'overdue' && !isOverdue) return false
    if (filter === 'returned' && !loan.returned_at) return false
    if (!search.trim()) return true
    const text = `${item?.name ?? ''} ${item?.code ?? ''} ${loan.person_name}`.toLowerCase()
    return text.includes(search.trim().toLowerCase())
  }), [enriched, filter, search])

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <label className="search">
          <Search size={17} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por equipamento, código ou pessoa..." />
        </label>
        <div className="filter-pills">
          <button type="button" className={`filter-pill ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>Todos ({enriched.length})</button>
          <button type="button" className={`filter-pill ${filter === 'active' ? 'active' : ''}`} onClick={() => setFilter('active')}>Em uso ({enriched.filter((e) => !e.loan.returned_at).length})</button>
          <button type="button" className={`filter-pill ${filter === 'overdue' ? 'active' : ''}`} onClick={() => setFilter('overdue')}>Atrasados ({enriched.filter((e) => e.isOverdue).length})</button>
          <button type="button" className={`filter-pill ${filter === 'returned' ? 'active' : ''}`} onClick={() => setFilter('returned')}>Devolvidos ({enriched.filter((e) => Boolean(e.loan.returned_at)).length})</button>
        </div>
      </div>

      <div className="history-list">
        {filtered.length ? (
          filtered.map(({ loan, item, isOverdue }) => {
            const statusClass = loan.returned_at ? 'returned' : isOverdue ? 'overdue' : 'borrowed'
            const statusLabel = loan.returned_at ? 'Devolvido' : isOverdue ? 'Atrasado' : 'Em uso'
            return (
              <div className="history-row" key={loan.id}>
                <div className={`history-icon ${loan.returned_at ? 'returned' : isOverdue ? 'overdue' : ''}`}>
                  {loan.returned_at ? <Check size={17} /> : isOverdue ? <AlertCircle size={17} /> : <ArrowDownToLine size={17} />}
                </div>
                <div className="history-body">
                  <strong>
                    {item?.name || 'Equipamento removido'} · {loan.quantity} {loan.quantity === 1 ? 'unidade' : 'unidades'}
                  </strong>
                  <div className="history-meta">
                    {item?.code && <span className="code-tag">{item.code}</span>}
                    {loan.unit_codes && loan.unit_codes.length > 0 && (
                      <span>Unidades: <code className="code-tag">{loan.unit_codes.join(', ')}</code></span>
                    )}
                    <span>Responsável: <strong>{loan.person_name}</strong></span>
                    <span>Retirado em {formatDate(loan.taken_at)}</span>
                    <span>
                      {loan.returned_at
                        ? `Devolvido em ${formatDate(loan.returned_at)}`
                        : `Previsão: ${formatDate(loan.expected_return_at)}`}
                    </span>
                  </div>
                </div>
                <span className={`pill ${statusClass}`}>{statusLabel}</span>
              </div>
            )
          })
        ) : (
          <Empty text="Nenhuma movimentação encontrada para o filtro selecionado." />
        )}
      </div>
    </div>
  )
}
