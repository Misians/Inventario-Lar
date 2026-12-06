import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { addDoc, collection, doc, getDocs, query, setDoc, where } from 'firebase/firestore'
import { ArrowRight, Building2, Check, Clock3, Eye, FolderKanban, Globe, Handshake, Plus, Search, UserPlus } from 'lucide-react'
import { db } from '../lib/firebase'
import { DEFAULT_LAB_RESOURCES, LAB_RESOURCES, getAffiliationLabel, getLabResources } from '../lib/labs'
import type { AccessProfile, LabId, LabJoinRequest, LabPalette, LabResource, Laboratory, Project } from '../types'
import { Empty, Modal } from '../components/ui'
import { LabProfilePage } from './LabProfilePage'

export function NetworkPage({
  profile,
  laboratories,
  userLabs,
  activeLab,
  myJoinRequests,
  onEnterLab,
  onRefresh,
}: {
  profile: AccessProfile
  laboratories: Laboratory[]
  userLabs: LabId[]
  activeLab: LabId
  myJoinRequests: LabJoinRequest[]
  onEnterLab: (labId: LabId) => void
  onRefresh: () => void
}) {
  const [search, setSearch] = useState('')
  const [scope, setScope] = useState<'all' | 'mine' | 'partners'>('all')
  const [facultyFilter, setFacultyFilter] = useState<string>('all')
  const [featuredProjects, setFeaturedProjects] = useState<Project[]>([])
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [newLabCode, setNewLabCode] = useState('')
  const [newLabName, setNewLabName] = useState('')
  const [newLabFaculty, setNewLabFaculty] = useState('')
  const [newLabDescription, setNewLabDescription] = useState('')
  const [newLabPalette, setNewLabPalette] = useState<LabPalette>('ocean')
  const [newLabPartnerships, setNewLabPartnerships] = useState(true)
  const [newLabResources, setNewLabResources] = useState<LabResource[]>(DEFAULT_LAB_RESOURCES)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [inspectingLabId, setInspectingLabId] = useState<LabId | null>(null)
  const [joinTargetLab, setJoinTargetLab] = useState<Laboratory | null>(null)
  const [joinMessage, setJoinMessage] = useState('')

  useEffect(() => {
    const firestore = db
    if (!firestore) return
    let active = true
    void getDocs(query(collection(firestore, 'projects'), where('show_in_showcase', '==', true)))
      .then((snap) => {
        if (!active) return
        setFeaturedProjects(snap.docs.map((item) => ({ ...item.data(), id: item.id }) as Project))
      })
      .catch(() => {
        // Fallback if showcase index/query is unavailable
      })
    return () => { active = false }
  }, [])

  const approvedLabs = useMemo(
    () => laboratories.filter((lab) => lab.status !== 'pending'),
    [laboratories],
  )

  const faculties = useMemo(
    () => Array.from(new Set(approvedLabs.map((lab) => lab.faculty || 'UERN').filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [approvedLabs],
  )

  const filteredLabs = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    return approvedLabs.filter((lab) => {
      const isMine = userLabs.includes(lab.id)
      const accepts = lab.accepts_partnerships !== false
      if (scope === 'mine' && !isMine) return false
      if (scope === 'partners' && !accepts) return false
      const labFaculty = lab.faculty || 'UERN'
      if (facultyFilter !== 'all' && labFaculty !== facultyFilter) return false
      if (!term) return true
      return `${lab.code} ${lab.name} ${labFaculty} ${lab.short_description} ${lab.partnership_notes ?? ''}`
        .toLocaleLowerCase()
        .includes(term)
    })
  }, [approvedLabs, scope, facultyFilter, search, userLabs])

  const resourceLabelMap = useMemo(
    () => new Map(LAB_RESOURCES.map((item) => [item.id, item.label])),
    [],
  )

  const toggleNewLabResource = (resId: LabResource) => {
    setNewLabResources((prev) => (
      prev.includes(resId)
        ? (prev.length > 1 ? prev.filter((item) => item !== resId) : prev)
        : [...prev, resId]
    ))
  }

  const requestJoinLab = async (lab: Laboratory, message = '') => {
    if (!db) return
    setError('')
    setFeedback('')
    const requestId = `${profile.id}_${lab.id}`
    const requestedAffiliation = profile.requested_affiliation ?? profile.affiliation ?? 'bolsista'
    const cleanMessage = message.trim()
    try {
      await setDoc(doc(db, 'lab_join_requests', requestId), {
        id: requestId,
        uid: profile.id,
        full_name: profile.full_name,
        email: profile.email,
        matricula: profile.matricula,
        lab_id: lab.id,
        affiliation: requestedAffiliation,
        requested_role: requestedAffiliation === 'professor' ? 'professor' : 'aluno',
        creates_lab: false,
        message: cleanMessage,
        status: 'pending',
        created_at: new Date().toISOString(),
      })
      try {
        await addDoc(collection(db, 'notifications'), {
          type: 'access_request',
          lab_id: lab.id,
          title: `Pedido de vínculo ao ${lab.code}`,
          message: `${profile.full_name} (${getAffiliationLabel(requestedAffiliation, profile.account_role)}) solicitou entrada no laboratório ${lab.code}.${cleanMessage ? ` Mensagem: "${cleanMessage}"` : ''}`,
          actor_uid: profile.id,
          actor_name: profile.full_name,
          actor_email: profile.email,
          target_uid: null,
          target_tab: 'access',
          read_by: [],
          created_at: new Date().toISOString(),
        })
      } catch {
        // Notification is best-effort
      }
      setFeedback(`Solicitação enviada para o ${lab.code}. Aguarde a aprovação de um professor ou gestor do laboratório.`)
      onRefresh()
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : 'Não foi possível enviar a solicitação de vínculo.')
      throw joinError
    }
  }

  const inspectingLab = inspectingLabId
    ? approvedLabs.find((lab) => lab.id === inspectingLabId) ?? null
    : null

  if (inspectingLab) {
    const isMember = userLabs.includes(inspectingLab.id)
    const joinPending = myJoinRequests.some((r) => r.lab_id === inspectingLab.id && r.status === 'pending')
    return (
      <LabProfilePage
        activeLab={inspectingLab.id}
        labInfo={inspectingLab}
        laboratories={laboratories}
        profile={profile}
        canManage={false}
        isSpectator
        isMember={isMember}
        joinPending={joinPending}
        onBack={() => setInspectingLabId(null)}
        onRequestJoin={requestJoinLab}
        onLabUpdated={onRefresh}
      />
    )
  }

  const createNewLab = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db) return
    setError('')
    setFeedback('')
    const slug = newLabCode.trim().toLowerCase().replace(/[^a-z0-9-]/g, '')
    if (!slug || !newLabName.trim() || !newLabFaculty.trim()) {
      return setError('Preencha sigla, nome e faculdade do laboratório.')
    }
    if (laboratories.some((l) => l.id === slug)) {
      return setError('Já existe um laboratório com essa sigla.')
    }
    setSubmitting(true)
    const isAdmin = profile.account_role === 'administrador'
    const requestedAffiliation = profile.requested_affiliation ?? profile.affiliation ?? 'professor'
    try {
      await setDoc(doc(db, 'laboratories', slug), {
        id: slug,
        code: newLabCode.trim().toUpperCase(),
        name: newLabName.trim(),
        faculty: newLabFaculty.trim(),
        short_description: newLabDescription.trim() || 'Laboratório de pesquisa e inovação',
        accepts_partnerships: newLabPartnerships,
        resources: newLabResources,
        palette: newLabPalette,
        owner_uid: profile.id,
        status: isAdmin ? 'approved' : 'pending',
        created_at: new Date().toISOString(),
        created_by: profile.id,
      })
      if (!isAdmin) {
        const requestId = `${profile.id}_${slug}`
        await setDoc(doc(db, 'lab_join_requests', requestId), {
          id: requestId,
          uid: profile.id,
          full_name: profile.full_name,
          email: profile.email,
          matricula: profile.matricula,
          lab_id: slug,
          affiliation: requestedAffiliation,
          requested_role: requestedAffiliation === 'professor' ? 'professor' : 'aluno',
          creates_lab: true,
          status: 'pending',
          created_at: new Date().toISOString(),
        })
      }
      setCreateModalOpen(false)
      setNewLabCode('')
      setNewLabName('')
      setNewLabFaculty('')
      setNewLabDescription('')
      setFeedback(
        isAdmin
          ? `Laboratório ${newLabCode.trim().toUpperCase()} criado e ativado.`
          : `Solicitação para criar o laboratório ${newLabCode.trim().toUpperCase()} enviada para aprovação.`,
      )
      onRefresh()
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Não foi possível criar o laboratório.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="network-page">
      <div className="network-banner">
        <div>
          <span className="network-kicker"><Globe size={14} /> Ecossistema Interinstitucional</span>
          <h2>Rede de Laboratórios</h2>
          <p>
            Explore os laboratórios da sua instituição e de outras faculdades, solicite vínculo para participar ou monte seu próprio laboratório.
          </p>
        </div>
        <div className="network-banner-right">
          <div className="network-stats-pills">
            <span><strong>{approvedLabs.length}</strong> laboratórios ativos</span>
            <span><strong>{userLabs.length}</strong> {userLabs.length === 1 ? 'vínculo seu' : 'vínculos seus'}</span>
          </div>
          <button type="button" className="hero-chip-btn" onClick={() => setCreateModalOpen(true)}>
            <Plus size={15} /> Montar novo laboratório
          </button>
        </div>
      </div>

      {userLabs.length === 0 && (
        <div className="setup-note" style={{ marginBottom: 0 }}>
          <Clock3 size={18} />
          <span>
            Você ainda não está vinculado a nenhum laboratório. Escolha um laboratório abaixo e clique em <strong>Solicitar vínculo</strong> ou clique em <strong>Montar novo laboratório</strong>.
          </span>
        </div>
      )}

      {feedback && <div className="success-note" style={{ marginBottom: 0 }}><Check size={17} /><span>{feedback}</span></div>}
      {error && <div className="error-note" style={{ marginBottom: 0 }}><span>{error}</span></div>}

      <div className="toolbar" style={{ marginBottom: 16 }}>
        <label className="search">
          <Search size={17} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar por laboratório, sigla, faculdade ou área..."
          />
        </label>

        <div className="filter-pills">
          <button type="button" className={`filter-pill ${scope === 'all' ? 'active' : ''}`} onClick={() => setScope('all')}>
            Todos ({approvedLabs.length})
          </button>
          <button type="button" className={`filter-pill ${scope === 'mine' ? 'active' : ''}`} onClick={() => setScope('mine')}>
            Meus labs ({userLabs.length})
          </button>
          <button type="button" className={`filter-pill ${scope === 'partners' ? 'active' : ''}`} onClick={() => setScope('partners')}>
            Aceitam parcerias
          </button>
          {faculties.length > 1 && faculties.map((fac) => (
            <button
              key={fac}
              type="button"
              className={`filter-pill ${facultyFilter === fac ? 'active' : ''}`}
              onClick={() => setFacultyFilter(facultyFilter === fac ? 'all' : fac)}
            >
              {fac}
            </button>
          ))}
        </div>
      </div>

      {filteredLabs.length === 0 ? (
        <Empty text="Nenhum laboratório encontrado para os filtros selecionados." />
      ) : (
        <div className="network-grid">
          {filteredLabs.map((lab) => {
            const isMine = userLabs.includes(lab.id)
            const isCurrent = activeLab === lab.id && userLabs.includes(lab.id)
            const acceptsPartners = lab.accepts_partnerships !== false
            const resources = getLabResources(lab)
            const pendingReq = myJoinRequests.find((r) => r.lab_id === lab.id && r.status === 'pending')
            const labShowcase = featuredProjects.filter((proj) => {
              const pLabs = proj.labs && proj.labs.length > 0 ? proj.labs : ['lar']
              return pLabs.includes(lab.id)
            })

            return (
              <article key={lab.id} className={`network-card ${isCurrent ? 'current' : ''}`} data-palette={lab.palette || 'ocean'}>
                <div className="network-card-top">
                  <div className="network-card-identity">
                    <span className="lab-badge" data-lab={lab.id}>{lab.code}</span>
                    <span className="network-faculty">
                      <Building2 size={13} /> {lab.faculty || 'UERN'}
                    </span>
                  </div>
                  <div className="network-card-flags">
                    {isMine && <span className="project-status approved">Seu lab</span>}
                    <span className={`network-partner-badge ${acceptsPartners ? 'open' : 'closed'}`}>
                      <Handshake size={12} /> {acceptsPartners ? 'Aceita parcerias' : 'Parcerias fechadas'}
                    </span>
                  </div>
                </div>

                <h3>{lab.name}</h3>
                <p className="network-desc">{lab.short_description}</p>
                {acceptsPartners && lab.partnership_notes && (
                  <p className="network-partner-notes">{lab.partnership_notes}</p>
                )}

                <div className="network-resources">
                  {resources.map((resId) => (
                    <span key={resId} className="network-resource-tag">
                      {resourceLabelMap.get(resId) ?? resId}
                    </span>
                  ))}
                </div>

                {labShowcase.length > 0 && (
                  <div className="network-showcase">
                    <span className="network-showcase-title">
                      <FolderKanban size={13} /> Projetos abertos para colaboração
                    </span>
                    <ul>
                      {labShowcase.slice(0, 3).map((proj) => (
                        <li key={proj.id}>
                          <strong>{proj.name}</strong>
                          {proj.description && <span>{proj.description}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="network-card-footer">
                  <button
                    type="button"
                    className="secondary-button compact-btn"
                    onClick={() => setInspectingLabId(lab.id)}
                  >
                    <Eye size={14} /> Ver perfil
                  </button>
                  {isMine ? (
                    <button
                      type="button"
                      className={isCurrent ? 'secondary-button compact-btn' : 'primary-button compact-btn'}
                      onClick={() => onEnterLab(lab.id)}
                    >
                      {isCurrent ? 'Abrir Visão geral' : `Entrar no ${lab.code}`} <ArrowRight size={14} />
                    </button>
                  ) : pendingReq ? (
                    <span className="pill reservation-pending">Solicitação pendente</span>
                  ) : (
                    <button
                      type="button"
                      className="primary-button compact-btn"
                      onClick={() => {
                        setJoinTargetLab(lab)
                        setJoinMessage('')
                      }}
                    >
                      <UserPlus size={14} /> Solicitar vínculo
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {joinTargetLab && (
        <Modal title={`Solicitar participação no ${joinTargetLab.code}`} onClose={() => setJoinTargetLab(null)}>
          <form
            onSubmit={async (event) => {
              event.preventDefault()
              setSubmitting(true)
              try {
                await requestJoinLab(joinTargetLab, joinMessage)
                setJoinTargetLab(null)
                setJoinMessage('')
              } finally {
                setSubmitting(false)
              }
            }}
          >
            <label>
              Mensagem para a coordenação do laboratório
              <textarea
                value={joinMessage}
                onChange={(event) => setJoinMessage(event.target.value)}
                rows={4}
                maxLength={500}
                placeholder="Conte brevemente seu interesse, curso/área ou em qual projeto aberto gostaria de colaborar..."
                required
              />
            </label>
            <button type="submit" className="primary-button full" disabled={submitting}>
              {submitting ? 'Enviando solicitação...' : 'Enviar solicitação com mensagem'}
            </button>
          </form>
        </Modal>
      )}

      {createModalOpen && (
        <Modal title="Montar novo laboratório" onClose={() => setCreateModalOpen(false)}>
          <form onSubmit={createNewLab}>
            <div className="modal-row-2">
              <label>
                Sigla do lab
                <input value={newLabCode} onChange={(event) => setNewLabCode(event.target.value)} placeholder="Ex.: LABIOT" maxLength={16} required />
              </label>
              <label>
                Faculdade / Unidade
                <input value={newLabFaculty} onChange={(event) => setNewLabFaculty(event.target.value)} placeholder="Ex.: FANAT · UERN" maxLength={100} required />
              </label>
            </div>
            <label>
              Nome completo do laboratório
              <input value={newLabName} onChange={(event) => setNewLabName(event.target.value)} placeholder="Ex.: Laboratório de IoT Aplicada" maxLength={120} required />
            </label>
            <label>
              Descrição e foco de pesquisa
              <input value={newLabDescription} onChange={(event) => setNewLabDescription(event.target.value)} placeholder="Linhas de pesquisa, equipamentos e objetivos..." maxLength={240} />
            </label>
            <div className="modal-row-2">
              <label>
                Cor do laboratório
                <select value={newLabPalette} onChange={(event) => setNewLabPalette(event.target.value as LabPalette)}>
                  <option value="ocean">Azul Oceano</option>
                  <option value="cyan">Ciano Elétrico</option>
                  <option value="emerald">Verde Esmeralda</option>
                  <option value="violet">Roxo Criativo</option>
                  <option value="amber">Âmbar Solar</option>
                  <option value="rose">Rosa Coral</option>
                </select>
              </label>
              <label className="reservation-finish-spool" style={{ alignSelf: 'end', paddingBottom: 10 }}>
                <input type="checkbox" checked={newLabPartnerships} onChange={(event) => setNewLabPartnerships(event.target.checked)} />
                Aceita parcerias
              </label>
            </div>
            <div className="login-labs-picker">
              <span>Recursos disponíveis no laboratório</span>
              <div className="lab-resources-grid">
                {LAB_RESOURCES.map((res) => (
                  <label key={res.id} className="lab-resource-check">
                    <input
                      type="checkbox"
                      checked={newLabResources.includes(res.id)}
                      onChange={() => toggleNewLabResource(res.id)}
                    />
                    <div>
                      <strong>{res.label}</strong>
                      <small>{res.description}</small>
                    </div>
                  </label>
                ))}
              </div>
            </div>
            <button type="submit" className="primary-button full" disabled={submitting}>
              {submitting ? 'Enviando...' : 'Criar laboratório'}
            </button>
          </form>
        </Modal>
      )}
    </section>
  )
}

