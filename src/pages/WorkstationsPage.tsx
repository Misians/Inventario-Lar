import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { addDoc, collection, deleteDoc, doc, getDocs, query, updateDoc, where } from 'firebase/firestore'
import { Monitor, Plus, Trash2, UserCheck, UserX } from 'lucide-react'
import { db } from '../lib/firebase'
import { getUserLabs } from '../lib/labs'
import type { LabId, LabWorkstation, PublicProfile } from '../types'
import { Empty } from '../components/ui'

export function WorkstationsPage({
  activeLab,
  canManage,
}: {
  activeLab: LabId
  canManage: boolean
}) {
  const [stations, setStations] = useState<LabWorkstation[]>([])
  const [students, setStudents] = useState<PublicProfile[]>([])
  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [specs, setSpecs] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadWorkstations = useCallback(async () => {
    const firestore = db
    if (!firestore) return
    try {
      const [stationsSnap, usersSnap] = await Promise.all([
        getDocs(query(collection(firestore, 'lab_workstations'), where('lab_id', '==', activeLab))),
        canManage
          ? getDocs(query(collection(firestore, 'public_profiles'), where('status', '==', 'approved')))
          : Promise.resolve(null),
      ])
      setStations(
        stationsSnap.docs
          .map((item) => ({ ...item.data(), id: item.id }) as LabWorkstation)
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      )
      if (usersSnap) {
        const labUsers = usersSnap.docs
          .map((item) => ({ ...item.data(), id: item.id }) as PublicProfile)
          .filter((u) => getUserLabs(u).includes(activeLab))
          .sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR'))
        setStudents(labUsers)
      }
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar os computadores e bancadas.')
    }
  }, [activeLab, canManage])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadWorkstations() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadWorkstations])

  const addStation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !canManage || !name.trim()) return
    try {
      await addDoc(collection(db, 'lab_workstations'), {
        lab_id: activeLab,
        name: name.trim(),
        location: location.trim() || 'Bancada principal',
        specs: specs.trim(),
        assigned_uid: null,
        assigned_name: null,
        assigned_matricula: null,
        updated_at: new Date().toISOString(),
      })
      setName('')
      setLocation('')
      setSpecs('')
      setNotice('Computador / bancada cadastrado.')
      await loadWorkstations()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível cadastrar.')
    }
  }

  const assignStudent = async (station: LabWorkstation, uid: string) => {
    if (!db || !canManage) return
    const student = students.find((entry) => entry.id === uid)
    try {
      await updateDoc(doc(db, 'lab_workstations', station.id), {
        assigned_uid: student?.id ?? null,
        assigned_name: student?.full_name ?? null,
        assigned_matricula: student?.matricula ?? null,
        updated_at: new Date().toISOString(),
      })
      setNotice(student ? `${station.name} fixado para ${student.full_name}.` : `${station.name} liberado.`)
      await loadWorkstations()
    } catch (assignError) {
      setError(assignError instanceof Error ? assignError.message : 'Não foi possível atualizar a atribuição.')
    }
  }

  const removeStation = async (station: LabWorkstation) => {
    if (!db || !canManage) return
    try {
      await deleteDoc(doc(db, 'lab_workstations', station.id))
      await loadWorkstations()
    } catch (delError) {
      setError(delError instanceof Error ? delError.message : 'Não foi possível remover.')
    }
  }

  return (
    <section className="resource-module-page">
      {error && <div className="error-note"><span>{error}</span></div>}
      {notice && <div className="success-note"><span>{notice}</span></div>}

      {canManage && (
        <form className="settings-card resource-add-form" onSubmit={addStation}>
          <h3>Cadastrar computador ou bancada</h3>
          <div className="resource-form-grid">
            <label>
              Identificação
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: PC-01 · Estação CAD" maxLength={100} required />
            </label>
            <label>
              Localização
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Ex.: Bancada Norte" maxLength={100} />
            </label>
            <label>
              Configuração / Notas
              <input value={specs} onChange={(e) => setSpecs(e.target.value)} placeholder="Ex.: i7, 16GB RAM, SolidWorks" maxLength={140} />
            </label>
          </div>
          <button type="submit" className="primary-button compact-btn">
            <Plus size={15} /> Adicionar estação
          </button>
        </form>
      )}

      {stations.length === 0 ? (
        <Empty text="Nenhum computador ou bancada cadastrado neste laboratório." />
      ) : (
        <div className="workstations-grid">
          {stations.map((station) => (
            <article key={station.id} className={`workstation-card ${station.assigned_uid ? 'assigned' : ''}`}>
              <div className="workstation-head">
                <span className="equipment-icon"><Monitor size={18} /></span>
                <div className="workstation-title">
                  <strong>{station.name}</strong>
                  <small>{station.location}{station.specs ? ` · ${station.specs}` : ''}</small>
                </div>
                <span className={`pill ${station.assigned_uid ? 'borrowed' : 'available'}`}>
                  {station.assigned_uid ? 'Fixo' : 'Livre'}
                </span>
              </div>

              <div className="workstation-assignee">
                {station.assigned_uid ? (
                  <span className="assignee-badge">
                    <UserCheck size={14} />
                    <strong>{station.assigned_name}</strong>
                    {station.assigned_matricula && <code className="code-tag">{station.assigned_matricula}</code>}
                  </span>
                ) : (
                  <span className="muted" style={{ fontSize: 12.5 }}>Sem estudante fixo atribuído</span>
                )}
              </div>

              {canManage && (
                <div className="workstation-controls">
                  <select
                    value={station.assigned_uid ?? ''}
                    onChange={(e) => { void assignStudent(station, e.target.value) }}
                    aria-label={`Fixar integrante em ${station.name}`}
                  >
                    <option value="">Livre (sem integrante fixo)</option>
                    {students.map((student) => (
                      <option key={student.id} value={student.id}>
                        {student.full_name} ({student.matricula})
                      </option>
                    ))}
                  </select>
                  {station.assigned_uid && (
                    <button type="button" className="icon-toggle-btn" title="Liberar estação" onClick={() => { void assignStudent(station, '') }}>
                      <UserX size={15} />
                    </button>
                  )}
                  <button type="button" className="icon-toggle-btn" title="Remover estação" onClick={() => { void removeStation(station) }}>
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
