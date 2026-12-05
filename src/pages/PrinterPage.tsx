import { useState, type FormEvent } from 'react'
import { Check, ChevronDown, Clock3, Layers, Package, Sparkles, UserRound, X } from 'lucide-react'
import type { FilamentStock, Reservation, Role } from '../types'
import { Empty, Stat } from '../components/ui'

type PrinterPageProps = {
  reservations: Reservation[]
  filamentStock: FilamentStock[]
  role: Role
  formatDate: (value?: string | null) => string
  onDecide: (reservation: Reservation, status: 'approved' | 'rejected') => void
  onAddStock: (event: FormEvent<HTMLFormElement>) => void
  onAdjustStock: (stock: FilamentStock, quantity: number) => void
}

function getFilamentSwatchColor(colorName: string): string {
  const c = colorName.toLowerCase()
  if (c.includes('preto') || c.includes('black') || c.includes('carbon')) return '#1e293b'
  if (c.includes('branco') || c.includes('white') || c.includes('polar')) return '#f8fafc'
  if (c.includes('petr') || c.includes('ciano') || c.includes('turquesa')) return '#0e7490'
  if (c.includes('azul') || c.includes('blue')) return '#2563eb'
  if (c.includes('vermelh') || c.includes('red')) return '#dc2626'
  if (c.includes('verde') || c.includes('green')) return '#16a34a'
  if (c.includes('amarel') || c.includes('ouro') || c.includes('yellow')) return '#eab308'
  if (c.includes('laranja') || c.includes('orange')) return '#ea580c'
  if (c.includes('roxo') || c.includes('violet') || c.includes('lil')) return '#7c3aed'
  if (c.includes('rosa') || c.includes('pink')) return '#db2777'
  if (c.includes('cinza') || c.includes('prata') || c.includes('grey')) return '#94a3b8'
  if (c.includes('marrom') || c.includes('madeira')) return '#92400e'
  return '#0e6f91'
}

function parseDayMonth(dateStr: string): { day: string; month: string } {
  const parts = dateStr.split('-')
  if (parts.length === 3) {
    const d = new Date(`${dateStr}T12:00:00`)
    if (!Number.isNaN(d.getTime())) {
      return {
        day: parts[2],
        month: new Intl.DateTimeFormat('pt-BR', { month: 'short' }).format(d).replace('.', ''),
      }
    }
  }
  return { day: '3D', month: 'LAR' }
}

export function PrinterPage({ reservations, filamentStock, role, formatDate, onDecide, onAddStock, onAdjustStock }: PrinterPageProps) {
  const [expandedStockId, setExpandedStockId] = useState<string | null>(null)
  const canManage = role === 'professor' || role === 'administrador'
  const activeSpools = filamentStock.filter((item) => item.quantity_grams > 0).length
  const totalGrams = filamentStock.reduce((sum, item) => sum + item.quantity_grams, 0)
  const pendingCount = reservations.filter((item) => item.status === 'pending').length

  return (
    <div className="printer-page">
      <div className="printer-summary-strip">
        <Stat icon={<Layers size={19} />} tone="blue" label="Bobinas disponíveis" value={activeSpools} caption={`${filamentStock.length} cadastradas no total`} />
        <Stat icon={<Sparkles size={19} />} tone="green" label="Material disponível (g)" value={totalGrams} caption="Soma das bobinas ativas" />
        <Stat icon={<Clock3 size={19} />} tone={pendingCount > 0 ? 'amber' : 'blue'} label="Reservas pendentes" value={pendingCount} caption={`${reservations.length} solicitações registradas`} />
      </div>

      <section className="settings-card filament-stock">
        <div className="settings-heading">
          <span className="settings-icon"><Package size={19} /></span>
          <div>
            <h2>Estoque de filamentos</h2>
            <p>Saldo por tipo, cor e marca. O consumo estimado é descontado ao aprovar uma reserva.</p>
          </div>
        </div>

        {canManage && (
          <form className="filament-add-form" onSubmit={(event) => onAddStock(event)}>
            <label>Tipo<input name="filament_type" placeholder="PLA, PETG, ABS..." maxLength={60} required /></label>
            <label>Cor<input name="color" placeholder="Ex.: Azul Petróleo" maxLength={60} required /></label>
            <label>Marca<input name="brand" placeholder="Ex.: 3D Lab, Voolt3D" maxLength={100} required /></label>
            <label>Saldo (g)<input name="quantity_grams" type="number" min="0" step="1" defaultValue="1000" required /></label>
            <button className="primary-button" type="submit">Adicionar bobina</button>
          </form>
        )}

        {filamentStock.length ? (
          <div className="filament-stock-list">
            {filamentStock.map((stock) => {
              const pct = Math.min(100, Math.round((stock.quantity_grams / 1000) * 100))
              const meterTone = stock.quantity_grams === 0 ? 'empty' : stock.quantity_grams <= 250 ? 'low' : ''
              const isExpanded = expandedStockId === stock.id
              return (
                <article className={`filament-stock-item ${isExpanded ? 'expanded' : ''}`} key={stock.id}>
                  <button
                    type="button"
                    className="filament-stock-trigger"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedStockId(isExpanded ? null : stock.id)}
                  >
                    <div className="filament-stock-details">
                      <span className="filament-swatch" style={{ backgroundColor: getFilamentSwatchColor(stock.color) }} aria-hidden="true" />
                      <strong>{stock.filament_type} · {stock.color}</strong>
                    </div>
                    <div className="filament-stock-trigger-right">
                      <span className={`pill ${stock.quantity_grams > 0 ? 'available' : 'overdue'}`}>
                        {stock.quantity_grams > 0 ? 'Disponível' : 'Esgotado'}
                      </span>
                      <ChevronDown size={16} className={`filament-chevron ${isExpanded ? 'open' : ''}`} />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="filament-stock-expanded">
                      <div className="filament-stock-meta">
                        <span className="muted-caption">Marca: <strong>{stock.brand}</strong></span>
                        <div className="stock-meter">
                          <span className="stock-meter-label">
                            {stock.quantity_grams} g <span>restantes</span>
                          </span>
                          <div className={`stock-meter-bar ${meterTone}`}>
                            <i style={{ width: `${stock.quantity_grams > 0 ? Math.max(8, pct) : 0}%` }} />
                          </div>
                        </div>
                      </div>

                      {canManage && (
                        <form
                          className="filament-adjust-form"
                          onSubmit={(event) => {
                            event.preventDefault()
                            const quantity = Number(new FormData(event.currentTarget).get('quantity_grams'))
                            onAdjustStock(stock, quantity)
                          }}
                        >
                          <label className="filament-adjust-label">
                            <span>Ajustar peso (g)</span>
                            <input aria-label={`Saldo em gramas de ${stock.filament_type} ${stock.color}`} name="quantity_grams" type="number" min="0" step="1" defaultValue={stock.quantity_grams} required />
                          </label>
                          <button className="secondary-button" type="submit">Atualizar</button>
                        </form>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        ) : (
          <Empty text="Nenhum filamento cadastrado no estoque." />
        )}
      </section>

      <section className="printer-reservations">
        <div className="settings-heading">
          <span className="settings-icon"><Clock3 size={19} /></span>
          <div>
            <h2>Reservas da impressora</h2>
            <p>Acompanhe os pedidos de horário, professor responsável e material estimado.</p>
          </div>
        </div>
        <div className="reservation-list">
          {reservations.length ? (
            reservations.map((item) => {
              const dm = parseDayMonth(item.reservation_date)
              return (
                <div className="reservation-card" key={item.id}>
                  <div className="reservation-date-box">
                    <strong>{dm.day}</strong>
                    <span>{dm.month}</span>
                  </div>
                  <div className="reservation-info">
                    <strong>{item.purpose}</strong>
                    <div className="reservation-meta">
                      <span><UserRound size={13} /> {item.student_name} · {formatDate(item.reservation_date)}</span>
                      <span><Clock3 size={13} /> {item.start_time}–{item.end_time} · orientador: {item.teacher_name}</span>
                      <span>
                        <Package size={13} />{' '}
                        {item.filaments && item.filaments.length > 0 ? (
                          <span className="reservation-filaments-inline">
                            {item.filaments.map((f, idx) => (
                              <span key={`${f.filament_stock_id}-${idx}`} className="reservation-filament-chip">
                                <span className="filament-swatch" style={{ backgroundColor: getFilamentSwatchColor(f.filament_color) }} aria-hidden="true" />
                                {f.filament_type} · {f.filament_color} ({f.finish_spool ? 'restante' : `${f.requested_grams} g`})
                              </span>
                            ))}
                          </span>
                        ) : item.filament_stock_id
                          ? `${item.filament_type} · ${item.filament_color} · ${item.filament_brand} (${item.filament_finish_spool ? 'restante da bobina' : `${item.filament_requested_grams} g estimados`})`
                          : item.filament_out_of_stock
                            ? 'Filamento informado como esgotado'
                            : 'Sem uso de filamento do laboratório'}
                      </span>
                    </div>
                  </div>
                  <span className={`pill reservation-${item.status}`}>
                    {item.status === 'pending' ? 'Pendente' : item.status === 'approved' ? 'Aprovada' : 'Recusada'}
                  </span>
                  {canManage && item.status === 'pending' && (
                    <div className="reservation-actions">
                      <button className="approve-button" onClick={() => onDecide(item, 'approved')}><Check size={15} /> Aprovar</button>
                      <button className="reject-button" onClick={() => onDecide(item, 'rejected')}><X size={15} /> Recusar</button>
                    </div>
                  )}
                </div>
              )
            })
          ) : (
            <div className="settings-card"><Empty text="Nenhuma reserva solicitada ainda." /></div>
          )}
        </div>
      </section>
    </div>
  )
}
