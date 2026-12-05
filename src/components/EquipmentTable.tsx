import { ArrowDownToLine, ArrowUpFromLine, Lock, MapPin, Package } from 'lucide-react'
import type { Equipment } from '../types'
import { getLabInfo } from '../lib/labs'
import { Empty } from './ui'

export function EquipmentTable({
  items,
  canMove,
  canBorrowItem,
  hasActiveLoan,
  onReturn,
  onLoan,
}: {
  items: Equipment[]
  canMove: boolean
  canBorrowItem?: (item: Equipment) => boolean
  hasActiveLoan: (item: Equipment) => boolean
  onReturn: (item: Equipment) => void
  onLoan: (item: Equipment) => void
}) {
  return (
    <div className="table-card">
      <div className="table-head">
        <span>EQUIPAMENTO</span>
        <span>CATEGORIA</span>
        <span>DISPONIBILIDADE</span>
        <span>STATUS</span>
        <span style={{ textAlign: 'right' }}>AÇÃO</span>
      </div>
      {items.length ? (
        items.map((item) => {
          const ratio = item.quantity_total > 0 ? Math.round((item.quantity_available / item.quantity_total) * 100) : 0
          const meterTone = item.quantity_available === 0 ? 'empty' : ratio <= 35 ? 'low' : ''
          const lab = getLabInfo(item.lab_id)
          const allowedToBorrow = canBorrowItem ? canBorrowItem(item) : true
          return (
            <div className="table-row" key={item.id}>
              <div className="equipment-name">
                <span className="equipment-icon"><Package size={18} /></span>
                <div>
                  <strong>{item.name}</strong>
                  <small>
                    <span className="lab-badge" data-lab={lab.id}>{lab.code}</span>
                    <span className="code-tag">{item.code}</span>
                    <span><MapPin size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} />{item.location}</span>
                  </small>
                </div>
              </div>
              <div>
                <span className="category-badge">{item.category}</span>
              </div>
              <div className="stock-meter">
                <span className="stock-meter-label">
                  {item.quantity_available} <span>de {item.quantity_total} un.</span>
                </span>
                <div className={`stock-meter-bar ${meterTone}`}>
                  <i style={{ width: `${Math.max(item.quantity_available > 0 ? 8 : 0, ratio)}%` }} />
                </div>
              </div>
              <div>
                <span className={`pill ${item.quantity_available ? 'available' : 'borrowed'}`}>
                  {item.quantity_available ? 'Disponível' : 'Esgotado'}
                </span>
              </div>
              <div className="table-row-action">
                {canMove && hasActiveLoan(item) ? (
                  <button className="action-button return" onClick={() => onReturn(item)}>
                    <ArrowUpFromLine size={13} /> Devolver
                  </button>
                ) : canMove && item.quantity_available ? (
                  allowedToBorrow ? (
                    <button className="action-button" onClick={() => onLoan(item)}>
                      <ArrowDownToLine size={13} /> Retirar
                    </button>
                  ) : (
                    <span className="lab-locked-hint" title={`Exclusivo para membros do ${lab.code}`}>
                      <Lock size={12} /> Só {lab.code}
                    </span>
                  )
                ) : null}
              </div>
            </div>
          )
        })
      ) : (
        <Empty text="Nenhum equipamento encontrado para a busca ou filtro selecionado." />
      )}
    </div>
  )
}
