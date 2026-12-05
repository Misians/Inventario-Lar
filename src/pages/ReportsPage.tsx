import { useState } from 'react'
import type { Equipment, Loan, Reservation } from '../types'
import { Empty, Pagination, ReportStat } from '../components/ui'
import { getInitials } from '../utils/format'

export function ReportsPage({
  equipment,
  loans,
  reservations,
  formatDate,
}: {
  equipment: Equipment[]
  loans: Loan[]
  reservations: Reservation[]
  formatDate: (value?: string | null) => string
}) {
  const [period, setPeriod] = useState<7 | 15 | 30>(15)
  const [equipmentPage, setEquipmentPage] = useState(1)
  const [personPage, setPersonPage] = useState(1)
  const [printerPage, setPrinterPage] = useState(1)
  const pageSize = 10
  const [now] = useState(() => Date.now())

  const start = new Date(now - period * 86400000)
  const recentLoans = loans.filter((loan) => new Date(loan.taken_at) >= start)
  const printerUses = reservations.filter((item) => item.status === 'approved' && new Date(`${item.reservation_date}T23:59:00`) >= start)
  const equipmentUsage = equipment
    .map((item) => ({
      item,
      count: recentLoans.filter((loan) => loan.equipment_id === item.id).reduce((sum, loan) => sum + loan.quantity, 0),
    }))
    .sort((a, b) => b.count - a.count)

  const people = Object.entries(
    recentLoans.reduce<Record<string, number>>((result, loan) => {
      result[loan.person_name] = (result[loan.person_name] || 0) + loan.quantity
      return result
    }, {}),
  ).sort(([, a], [, b]) => b - a)

  const pages = (count: number) => Math.max(1, Math.ceil(count / pageSize))
  const slice = <T,>(values: T[], page: number) => values.slice((page - 1) * pageSize, page * pageSize)
  const max = Math.max(1, ...equipmentUsage.map((row) => row.count))
  const changePeriod = (value: 7 | 15 | 30) => {
    setPeriod(value)
    setEquipmentPage(1)
    setPersonPage(1)
    setPrinterPage(1)
  }

  return (
    <div className="reports">
      <div className="report-toolbar">
        <div>
          <p className="eyebrow">LEVANTAMENTO PERIÓDICO</p>
          <h2>Indicadores de uso do laboratório</h2>
          <p>Movimentações consolidadas nos últimos {period} dias para acompanhamento da equipe.</p>
        </div>
        <div className="period-picker">
          <span>Período</span>
          {([7, 15, 30] as const).map((value) => (
            <button className={period === value ? 'selected' : ''} onClick={() => changePeriod(value)} key={value}>
              {value} dias
            </button>
          ))}
        </div>
      </div>

      <div className="report-stats">
        <ReportStat label="Retiradas no período" value={recentLoans.length} />
        <ReportStat label="Unidades movimentadas" value={recentLoans.reduce((sum, loan) => sum + loan.quantity, 0)} />
        <ReportStat label="Impressões aprovadas" value={printerUses.length} />
        <ReportStat label="Pessoas ativas" value={people.length} />
      </div>

      <div className="report-grid">
        <section className="report-card">
          <h3>Equipamentos mais utilizados</h3>
          {equipmentUsage.length ? (
            <div className="bar-chart">
              {slice(equipmentUsage, equipmentPage).map(({ item, count }) => (
                <div className="bar-row" key={item.id}>
                  <span title={item.name}>{item.name}</span>
                  <div className="bar-track">
                    <i style={{ width: `${count > 0 ? Math.max(6, (count / max) * 100) : 0}%` }} />
                  </div>
                  <b>{count}</b>
                </div>
              ))}
            </div>
          ) : (
            <Empty text="Nenhum equipamento cadastrado." />
          )}
          <Pagination page={equipmentPage} total={pages(equipmentUsage.length)} onChange={setEquipmentPage} />
        </section>

        <section className="report-card">
          <h3>Quem retirou equipamentos</h3>
          <div className="people-list">
            {slice(people, personPage).map(([person, count]) => (
              <div key={person}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                  <span className="avatar" style={{ width: 28, height: 28, fontSize: 10.5, borderRadius: 8 }}>{getInitials(person)}</span>
                  <strong>{person}</strong>
                </span>
                <b>{count} un.</b>
              </div>
            ))}
            {!people.length && <Empty text="Sem retiradas registradas no período." />}
          </div>
          <Pagination page={personPage} total={pages(people.length)} onChange={setPersonPage} />
        </section>
      </div>

      <section className="report-card full-report">
        <h3>Uso aprovado da impressora 3D</h3>
        <div className="report-table">
          <div className="report-table-head">
            <span>USUÁRIO</span>
            <span>DATA E HORÁRIO</span>
            <span>FINALIDADE</span>
            <span>ORIENTADOR</span>
          </div>
          {slice(printerUses, printerPage).map((item) => (
            <div className="report-table-row" key={item.id}>
              <strong>{item.student_name}</strong>
              <span>{formatDate(item.reservation_date)} · {item.start_time}–{item.end_time}</span>
              <span>{item.purpose}</span>
              <span>{item.teacher_name}</span>
            </div>
          ))}
          {!printerUses.length && <Empty text="Nenhum uso aprovado da impressora neste período." />}
        </div>
        <Pagination page={printerPage} total={pages(printerUses.length)} onChange={setPrinterPage} />
      </section>
    </div>
  )
}
