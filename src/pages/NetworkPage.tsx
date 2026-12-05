import { useEffect, useMemo, useState } from 'react'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { ArrowRight, Building2, FolderKanban, Globe, Handshake, Search } from 'lucide-react'
import { db } from '../lib/firebase'
import { LAB_RESOURCES, getLabResources } from '../lib/labs'
import type { LabId, Laboratory, Project } from '../types'
import { Empty } from '../components/ui'

export function NetworkPage({
  laboratories,
  userLabs,
  activeLab,
  onEnterLab,
}: {
  laboratories: Laboratory[]
  userLabs: LabId[]
  activeLab: LabId
  onEnterLab: (labId: LabId) => void
}) {
  const [search, setSearch] = useState('')
  const [scope, setScope] = useState<'all' | 'mine' | 'partners'>('all')
  const [facultyFilter, setFacultyFilter] = useState<string>('all')
  const [featuredProjects, setFeaturedProjects] = useState<Project[]>([])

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

  return (
    <section className="network-page">
      <div className="network-banner">
        <div>
          <span className="network-kicker"><Globe size={14} /> Ecossistema Interinstitucional</span>
          <h2>Rede de Laboratórios</h2>
          <p>
            Explore os laboratórios da sua instituição e de outras faculdades, veja projetos em destaque e encontre parceiros de pesquisa.
          </p>
        </div>
        <div className="network-stats-pills">
          <span><strong>{approvedLabs.length}</strong> laboratórios ativos</span>
          <span><strong>{userLabs.length}</strong> {userLabs.length === 1 ? 'vínculo seu' : 'vínculos seus'}</span>
          <span><strong>{approvedLabs.filter((l) => l.accepts_partnerships !== false).length}</strong> abertos a parcerias</span>
        </div>
      </div>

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
            const isCurrent = activeLab === lab.id
            const acceptsPartners = lab.accepts_partnerships !== false
            const resources = getLabResources(lab)
            const labShowcase = featuredProjects.filter((proj) => {
              const pLabs = proj.labs && proj.labs.length > 0 ? proj.labs : ['lar']
              return pLabs.includes(lab.id)
            })

            return (
              <article key={lab.id} className={`network-card ${isCurrent ? 'current' : ''}`}>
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
                      <FolderKanban size={13} /> Projetos relevantes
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
                  {isMine ? (
                    <button
                      type="button"
                      className={isCurrent ? 'secondary-button compact-btn' : 'primary-button compact-btn'}
                      onClick={() => onEnterLab(lab.id)}
                    >
                      {isCurrent ? 'Abrir Visão geral' : `Entrar no ${lab.code}`} <ArrowRight size={14} />
                    </button>
                  ) : (
                    <span className="network-external-hint">
                      {acceptsPartners
                        ? 'Laboratório externo · disponível para parcerias'
                        : 'Laboratório externo'}
                    </span>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
