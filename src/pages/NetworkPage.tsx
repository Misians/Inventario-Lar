import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { addDoc, collection, doc, getDocs, query, setDoc, where } from 'firebase/firestore'
import { Check, Clock3, Globe, GraduationCap, Image as ImageIcon, Plus, Search } from 'lucide-react'
import labThumbImg from '../assets/lab-thumb.webp'
import { db } from '../lib/firebase'
import { DEFAULT_LAB_RESOURCES, LAB_RESOURCES, getAffiliationLabel, getLabResources, getLabUniversity } from '../lib/labs'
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
  const [discoverMode, setDiscoverMode] = useState<'labs' | 'universities'>('labs')
  const [scope, setScope] = useState<'all' | 'mine' | 'partners'>('all')
  const [universityFilter, setUniversityFilter] = useState<string>('all')
  const [featuredProjects, setFeaturedProjects] = useState<Project[]>([])
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [newLabCode, setNewLabCode] = useState('')
  const [newLabName, setNewLabName] = useState('')
  const [newLabUniversity, setNewLabUniversity] = useState('UERN')
  const [newLabFaculty, setNewLabFaculty] = useState('')
  const [newLabDescription, setNewLabDescription] = useState('')
  const [newLabPalette, setNewLabPalette] = useState<LabPalette>('ocean')
  const [newLabPartnerships, setNewLabPartnerships] = useState(true)
  const [newLabResources, setNewLabResources] = useState<LabResource[]>(DEFAULT_LAB_RESOURCES)
  const [newLabBgImage, setNewLabBgImage] = useState('')
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [inspectingLabId, setInspectingLabId] = useState<LabId | null>(null)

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

  const universities = useMemo(() => {
    const map = new Map<string, { name: string; count: number; palette: LabPalette }>()
    for (const lab of approvedLabs) {
      const uni = getLabUniversity(lab)
      const existing = map.get(uni)
      if (existing) {
        existing.count += 1
      } else {
        map.set(uni, { name: uni, count: 1, palette: lab.palette || 'ocean' })
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  }, [approvedLabs])

  const filteredUniversities = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    if (!term) return universities
    return universities.filter((uni) => uni.name.toLocaleLowerCase().includes(term))
  }, [universities, search])

  const filteredLabs = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    return approvedLabs.filter((lab) => {
      const isMine = userLabs.includes(lab.id)
      const accepts = lab.accepts_partnerships !== false
      if (scope === 'mine' && !isMine) return false
      if (scope === 'partners' && !accepts) return false
      const labUni = getLabUniversity(lab)
      if (universityFilter !== 'all' && labUni !== universityFilter) return false
      if (!term) return true
      return `${lab.code} ${lab.name} ${labUni} ${lab.faculty ?? ''} ${lab.short_description} ${lab.partnership_notes ?? ''}`
        .toLocaleLowerCase()
        .includes(term)
    })
  }, [approvedLabs, scope, universityFilter, search, userLabs])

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
        canManage={profile.account_role === 'professor' && isMember}
        isSpectator={!isMember}
        isMember={isMember}
        joinPending={joinPending}
        onBack={() => setInspectingLabId(null)}
        onEnterWorkspace={isMember ? () => onEnterLab(inspectingLab.id) : undefined}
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
    if (!slug || !newLabName.trim() || !newLabUniversity.trim()) {
      return setError('Preencha sigla, nome e universidade do laboratório.')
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
        university: newLabUniversity.trim().toUpperCase(),
        faculty: newLabFaculty.trim(),
        short_description: newLabDescription.trim() || 'Laboratório de pesquisa e inovação',
        accepts_partnerships: newLabPartnerships,
        resources: newLabResources,
        palette: newLabPalette,
        background_image_url: newLabBgImage.trim(),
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
      setNewLabUniversity('UERN')
      setNewLabFaculty('')
      setNewLabDescription('')
      setNewLabBgImage('')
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

      <div className="discover-tabs-bar">
        <div className="filter-pills">
          <button
            type="button"
            className={`filter-pill ${discoverMode === 'labs' ? 'active' : ''}`}
            onClick={() => setDiscoverMode('labs')}
          >
            Laboratórios ({approvedLabs.length})
          </button>
          <button
            type="button"
            className={`filter-pill ${discoverMode === 'universities' ? 'active' : ''}`}
            onClick={() => setDiscoverMode('universities')}
          >
            <GraduationCap size={14} /> Universidades ({universities.length})
          </button>
        </div>

        {discoverMode === 'labs' && universityFilter !== 'all' && (
          <button
            type="button"
            className="secondary-button compact-btn"
            onClick={() => setUniversityFilter('all')}
          >
            Universidade: <strong>{universityFilter}</strong> ×
          </button>
        )}
      </div>

      <div className="toolbar" style={{ marginBottom: 16 }}>
        <label className="search">
          <Search size={17} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={
              discoverMode === 'universities'
                ? 'Buscar universidade (ex.: UERN, UFRN, UFERSA)...'
                : 'Buscar por laboratório, sigla, universidade ou área...'
            }
          />
        </label>

        {discoverMode === 'labs' && (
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
            {universities.map((uni) => (
              <button
                key={uni.name}
                type="button"
                className={`filter-pill ${universityFilter === uni.name ? 'active' : ''}`}
                onClick={() => setUniversityFilter(universityFilter === uni.name ? 'all' : uni.name)}
              >
                {uni.name} ({uni.count})
              </button>
            ))}
          </div>
        )}
      </div>

      {discoverMode === 'universities' ? (
        filteredUniversities.length === 0 ? (
          <Empty text="Nenhuma universidade encontrada para a busca informada." />
        ) : (
          <div className="universities-grid">
            {filteredUniversities.map((uni) => (
              <article
                key={uni.name}
                role="button"
                tabIndex={0}
                className="university-card-vivid"
                data-palette={uni.palette}
                onClick={() => {
                  setUniversityFilter(uni.name)
                  setDiscoverMode('labs')
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setUniversityFilter(uni.name)
                    setDiscoverMode('labs')
                  }
                }}
              >
                <div className="university-card-icon">
                  <GraduationCap size={26} />
                </div>
                <div className="university-card-info">
                  <h3>{uni.name}</h3>
                  <span>{uni.count} {uni.count === 1 ? 'laboratório ativo' : 'laboratórios ativos'}</span>
                </div>
              </article>
            ))}
          </div>
        )
      ) : filteredLabs.length === 0 ? (
        <Empty text="Nenhum laboratório encontrado para os filtros selecionados." />
      ) : (
        <div className="network-grid">
          {filteredLabs.map((lab) => {
            const isMine = userLabs.includes(lab.id)
            const isCurrent = activeLab === lab.id && userLabs.includes(lab.id)
            const acceptsPartners = lab.accepts_partnerships !== false
            const resources = getLabResources(lab)
            const pendingReq = myJoinRequests.find((r) => r.lab_id === lab.id && r.status === 'pending')
            const labShowcaseCount = featuredProjects.filter((proj) => {
              const pLabs = proj.labs && proj.labs.length > 0 ? proj.labs : ['lar']
              return pLabs.includes(lab.id)
            }).length

            return (
              <article
                key={lab.id}
                role="button"
                tabIndex={0}
                className={`network-card-vivid ${isCurrent ? 'current' : ''}`}
                data-palette={lab.palette || 'ocean'}
                onClick={() => setInspectingLabId(lab.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setInspectingLabId(lab.id)
                  }
                }}
                aria-label={`Abrir perfil de ${lab.name}`}
              >
                <img
                  src={lab.background_image_url || labThumbImg}
                  alt=""
                  aria-hidden="true"
                  className="network-card-bg"
                />
                <div className="network-card-scrim" aria-hidden="true" />

                <div className="network-card-vivid-inner">
                  <div className="network-card-top">
                    <span className="network-card-uni">
                      <GraduationCap size={15} />
                      <span>{getLabUniversity(lab)}</span>
                    </span>
                    <div className="network-card-flags">
                      {isMine && <span className="vivid-status-pill">Seu lab</span>}
                      {!isMine && pendingReq && <span className="vivid-status-pill pending">Pendente</span>}
                    </div>
                  </div>

                  <div className="network-card-identity-block">
                    <span className="network-card-code">{lab.code}</span>
                    <h3>{lab.name}</h3>
                  </div>

                  <div className="network-card-tags">
                    {resources.slice(0, 3).map((resId) => (
                      <span key={resId} className="vivid-tag">
                        {resourceLabelMap.get(resId) ?? resId}
                      </span>
                    ))}
                    {acceptsPartners && <span className="vivid-tag">Parcerias</span>}
                    {labShowcaseCount > 0 && (
                      <span className="vivid-tag">{labShowcaseCount} {labShowcaseCount === 1 ? 'projeto' : 'projetos'}</span>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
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
                Universidade / Instituição
                <input
                  value={newLabUniversity}
                  onChange={(event) => setNewLabUniversity(event.target.value)}
                  list="create-lab-university-options"
                  placeholder="Ex.: UERN, UFRN, UFERSA..."
                  maxLength={80}
                  required
                />
                <datalist id="create-lab-university-options">
                  <option value="UERN" />
                  <option value="UFRN" />
                  <option value="UFERSA" />
                  <option value="IFRN" />
                  <option value="UFC" />
                  <option value="USP" />
                </datalist>
              </label>
            </div>
            <label>
              Faculdade / Departamento (opcional)
              <input value={newLabFaculty} onChange={(event) => setNewLabFaculty(event.target.value)} placeholder="Ex.: FANAT, DCA, CAMEAM" maxLength={100} />
            </label>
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
            <label>
              <ImageIcon size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />Foto de fundo do laboratório (opcional — aparece com transparência no card)
              <input
                value={newLabBgImage}
                onChange={(event) => setNewLabBgImage(event.target.value)}
                placeholder="Cole uma URL HTTPS ou envie uma foto abaixo"
              />
              <input
                type="file"
                accept="image/*"
                style={{ marginTop: 4 }}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  if (file.size > 400 * 1024) {
                    setError('Use uma imagem até 400 KB ou informe um link HTTPS.')
                    return
                  }
                  const reader = new FileReader()
                  reader.onload = () => {
                    if (typeof reader.result === 'string') setNewLabBgImage(reader.result)
                  }
                  reader.readAsDataURL(file)
                }}
              />
            </label>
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

