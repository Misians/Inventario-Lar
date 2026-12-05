import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { addDoc, collection, doc, getDocs, query, updateDoc, where } from 'firebase/firestore'
import { CalendarDays, Check, Clock3, Scissors, UserRound, X } from 'lucide-react'
import { db } from '../lib/firebase'
import type { AccessProfile, LabId, LaserReservation } from '../types'
import { Empty } from '../components/ui'

export function LaserCncPage({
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
  const [items, setItems] = useState<LaserReservation[]>([])
  const [reservationDate, setReservationDate] = useState('')
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [material, setMaterial] = useState('')
  const [purpose, setPurpose] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadReservations = useCallback(async () => {
    const firestore = db
    if (!firestore) return
    try {
      const q = canManage
        ? query(collection(firestore, 'laser_reservations'), where('lab_id', '==', activeLab))
        : query(collection(firestore, 'laser_reservations'), where('lab_id', '==', activeLab), where('user_id', '==', profile.id))
      const snap = await getDocs(q)
      setItems(
        snap.docs
          .map((d) => ({ ...d.data(), id: d.id }) as LaserReservation)
          .sort((a, b) => `${a.reservation_date} ${a.start_time}`.localeCompare(`${b.reservation_date} ${b.start_time}`)),
      )
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar os agendamentos.')
    }
  }, [activeLab, canManage, profile.id])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadReservations() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadReservations])

  const submitReservation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db) return
    if (!reservationDate || !startTime || !endTime || startTime >= endTime) {
      return setError('Informe uma data válida e um horário de término posterior ao início.')
    }
    try {
      await addDoc(collection(db, 'laser_reservations'), {
        lab_id: activeLab,
        user_id: profile.id,
        user_name: profile.full_name,
        reservation_date: reservationDate,
        start_time: startTime,
        end_time: endTime,
        material: material.trim() || 'MDF / Acrílico',
        purpose: purpose.trim(),
        status: 'pending',
        created_at: new Date().toISOString(),
      })
      setReservationDate('')
      setStartTime('')
      setEndTime('')
      setMaterial('')
      setPurpose('')
      setNotice('Horário para Corte a Laser / CNC programado.')
      await loadReservations()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível programar o horário.')
    }
  }

  const decide = async (item: LaserReservation, status: 'approved' | 'rejected') => {
    if (!db || !canManage) return
    try {
      await updateDoc(doc(db, 'laser_reservations', item.id), { status })
      setNotice(status === 'approved' ? 'Horário aprovado.' : 'Horário recusado.')
      await loadReservations()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar o status.')
    }
  }

  return (
    <section className="resource-module-page">
      {error && <div className="error-note"><span>{error}</span></div>}
      {notice && <div className="success-note"><span>{notice}</span></div>}

      <form className="settings-card resource-add-form" onSubmit={submitReservation}>
        <h3><Scissors size={16} style={{ verticalAlign: '-2px', marginRight: 6 }} />Programar horário de Corte a Laser / CNC</h3>
        <div className="resource-form-grid">
          <label>
            Data
            <input type="date" min={new Date().toISOString().slice(0, 10)} value={reservationDate} onChange={(e) => setReservationDate(e.target.value)} required />
          </label>
          <label>
            Início
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
          </label>
          <label>
            Término
            <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
          </label>
          <label>
            Material
            <input value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="Ex.: MDF 3mm, Acrílico" maxLength={80} required />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>
            Peça / Finalidade
            <input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Descreva o corte ou projeto..." maxLength={240} required />
          </label>
        </div>
        <button type="submit" className="primary-button compact-btn">
          <CalendarDays size={15} /> Programar horário
        </button>
      </form>

      {items.length === 0 ? (
        <Empty text="Nenhum horário programado para Corte a Laser / CNC." />
      ) : (
        <div className="reservation-list">
          {items.map((item) => (
            <div className="reservation-card" key={item.id}>
              <div className="reservation-info">
                <strong>{item.purpose}</strong>
                <div className="reservation-meta">
                  <span><UserRound size={13} /> {item.user_name} · {formatDate(item.reservation_date)}</span>
                  <span><Clock3 size={13} /> {item.start_time}–{item.end_time} · Material: {item.material}</span>
                </div>
              </div>
              <span className={`pill reservation-${item.status}`}>
                {item.status === 'pending' ? 'Pendente' : item.status === 'approved' ? 'Aprovada' : 'Recusada'}
              </span>
              {canManage && item.status === 'pending' && (
                <div className="reservation-actions">
                  <button type="button" className="approve-button" onClick={() => { void decide(item, 'approved') }}><Check size={15} /> Aprovar</button>
                  <button type="button" className="reject-button" onClick={() => { void decide(item, 'rejected') }}><X size={15} /> Recusar</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
