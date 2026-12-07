import { useEffect, useMemo, useState } from 'react'
import { collection, doc, getDocs, orderBy, query, updateDoc, where } from 'firebase/firestore'
import { ExternalLink, FileText, Search, Users } from 'lucide-react'
import { db } from '../lib/firebase'
import { LABORATORIES, getAffiliationLabel, getLabInfo, getUserLabs } from '../lib/labs'
import type { LabId, Laboratory, ProjectMember, PublicProfile } from '../types'
import { Empty, Modal, PROFILE_PALETTE_GRADIENTS, UserAvatar } from '../components/ui'
import { exportUsersPdf, type UserReportField } from '../utils/reports'

type DirectoryEntry = PublicProfile & { projects: string[] }

export function UsersPage({ canManage = false, activeLab = 'lar', laboratories = LABORATORIES }: { canManage?: boolean; activeLab?: LabId; laboratories?: Laboratory[] }) {
  const [users, setUsers] = useState<DirectoryEntry[]>([])
  const [userToAddId, setUserToAddId] = useState('')
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'todos' | PublicProfile['account_role']>('todos')
  const [reportFields, setReportFields] = useState<UserReportField[]>(['full_name', 'matricula', 'projects'])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [selectedUser, setSelectedUser] = useState<DirectoryEntry | null>(null)

  useEffect(() => {
    let active = true
    const loadDirectory = async () => {
      const firestore = db
      if (!firestore) return
      setLoading(true)
      try {
        const [profilesSnapshot, projectsSnapshot] = await Promise.all([
          getDocs(query(collection(firestore, 'public_profiles'), where('status', '==', 'approved'), orderBy('full_name'))),
          getDocs(collection(firestore, 'projects')),
        ])
        const projectNames = new Map(projectsSnapshot.docs.map((item) => [item.id, String(item.data().name)]))
        const projectsByUser = new Map<string, string[]>()
        const membershipSnapshots = await Promise.all(projectsSnapshot.docs.map((project) =>
          getDocs(query(
            collection(firestore, 'projects', project.id, 'members'),
            where('status', '==', 'approved'),
          )),
        ))
        membershipSnapshots.forEach((snapshot, index) => {
          const project = projectsSnapshot.docs[index]
          const projectName = projectNames.get(project.id)
          if (!projectName) return
          const projectLeaderId = project.data().leader_id
          if (typeof projectLeaderId === 'string') {
            projectsByUser.set(projectLeaderId, [...(projectsByUser.get(projectLeaderId) ?? []), `${projectName} (líder)`])
          }
          snapshot.docs.forEach((item) => {
            const member = item.data() as ProjectMember
            projectsByUser.set(member.uid, [...(projectsByUser.get(member.uid) ?? []), projectName])
          })
        })
        if (active) {
          setUsers(profilesSnapshot.docs.map((item) => ({
            ...item.data(),
            id: item.id,
            projects: projectsByUser.get(item.id) ?? [],
          }) as DirectoryEntry))
          setError('')
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar a lista de usuários.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadDirectory()
    return () => { active = false }
  }, [])

  const activeLabInfo = getLabInfo(activeLab, laboratories)

  const filteredUsers = useMemo(() => users.filter((user) => {
    const inActiveLab = getUserLabs(user).includes(activeLab)
    const matchesRole = roleFilter === 'todos' || user.account_role === roleFilter
    const terms = `${user.full_name} ${user.matricula} ${user.email ?? ''} ${user.projects.join(' ')} ${(user.interest_tags ?? []).join(' ')}`.toLocaleLowerCase()
    return inActiveLab && matchesRole && terms.includes(search.trim().toLocaleLowerCase())
  }), [activeLab, roleFilter, search, users])

  const outsideLabUsers = useMemo(
    () => users.filter((user) => !getUserLabs(user).includes(activeLab)),
    [activeLab, users],
  )

  const addUserToActiveLab = async () => {
    if (!db || !canManage || !userToAddId) return
    const target = users.find((entry) => entry.id === userToAddId)
    if (!target) return
    const next = Array.from(new Set([...getUserLabs(target), activeLab]))
    try {
      await Promise.all([
        updateDoc(doc(db, 'profiles', target.id), { labs: next }),
        updateDoc(doc(db, 'public_profiles', target.id), { labs: next }),
      ])
      setUsers((prev) => prev.map((entry) => (entry.id === target.id ? { ...entry, labs: next } : entry)))
      setUserToAddId('')
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Não foi possível vincular o integrante ao laboratório.')
    }
  }

  const toggleReportField = (field: UserReportField) => {
    setReportFields((current) => current.includes(field)
      ? current.filter((value) => value !== field)
      : [...current, field])
  }

  const generatePdf = () => {
    if (!reportFields.length) {
      setError('Selecione pelo menos um campo para o PDF.')
      return
    }
    if (!exportUsersPdf(filteredUsers, reportFields)) {
      setError('O navegador bloqueou a janela do PDF. Permita pop-ups para este site e tente novamente.')
    }
  }

  const toggleUserLab = async (user: DirectoryEntry, labId: LabId) => {
    if (!db || !canManage) return
    const current = getUserLabs(user)
    const next = current.includes(labId)
      ? (current.length > 1 ? current.filter((item) => item !== labId) : current)
      : [...current, labId]
    if (next.length === current.length && next.every((item, idx) => item === current[idx])) return
    try {
      await Promise.all([
        updateDoc(doc(db, 'profiles', user.id), { labs: next }),
        updateDoc(doc(db, 'public_profiles', user.id), { labs: next }),
      ])
      setUsers((prev) => prev.map((entry) => (entry.id === user.id ? { ...entry, labs: next } : entry)))
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Não foi possível atualizar os laboratórios do integrante.')
    }
  }

  return (
    <section className="directory-page">
      <div className="directory-intro">
        <span className="directory-icon"><Users size={20} /></span>
        <div>
          <h2>Comunidade {activeLabInfo.code}</h2>
          <p>Integrantes vinculados ao {activeLabInfo.name}, matrículas e projetos.</p>
        </div>
        <strong>{filteredUsers.length} {filteredUsers.length === 1 ? 'integrante' : 'integrantes'}</strong>
      </div>

      {canManage && outsideLabUsers.length > 0 && (
        <div className="directory-link-bar">
          <select value={userToAddId} onChange={(event) => setUserToAddId(event.target.value)}>
            <option value="">Vincular integrante de outro lab ao {activeLabInfo.code}...</option>
            {outsideLabUsers.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.full_name} ({entry.matricula}) — {getAffiliationLabel(entry.affiliation, entry.account_role)}
              </option>
            ))}
          </select>
          <button type="button" className="secondary-button compact-btn" disabled={!userToAddId} onClick={() => { void addUserToActiveLab() }}>
            Adicionar ao {activeLabInfo.code}
          </button>
        </div>
      )}

      <section className="directory-export settings-card">
        <div>
          <h3>Exportar diretório em PDF</h3>
          <p>Escolha as colunas desejadas. O relatório respeita os filtros aplicados abaixo.</p>
        </div>
        <div className="directory-export-fields">
          {([
            ['full_name', 'Nome completo'],
            ['email', 'E-mail'],
            ['matricula', 'Matrícula'],
            ['projects', 'Projetos filiados'],
          ] as const).map(([field, label]) => (
            <label key={field}>
              <input type="checkbox" checked={reportFields.includes(field)} onChange={() => toggleReportField(field)} />
              {label}
            </label>
          ))}
        </div>
        <button className="primary-button" disabled={!reportFields.length || loading} onClick={generatePdf}>
          <FileText size={16} /> Gerar PDF
        </button>
      </section>

      <div className="toolbar directory-toolbar">
        <label className="search">
          <Search size={17} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nome, matrícula ou projeto..." />
        </label>
        <div className="filter-pills">
          {([
            ['todos', 'Todos'],
            ['professor', 'Professores'],
            ['aluno', 'Alunos'],
            ['administrador', 'Administradores'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`filter-pill ${roleFilter === value ? 'active' : ''}`}
              onClick={() => setRoleFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="error-note">{error}</div>}

      {loading ? (
        <div className="table-card"><div className="empty-state">Carregando comunidade...</div></div>
      ) : (
        <div className="table-card directory-table">
          <div className="directory-head">
            <span>INTEGRANTE</span>
            <span>MATRÍCULA</span>
            <span>PERFIL</span>
            <span>PROJETOS FILIADOS</span>
          </div>
          {filteredUsers.length ? (
            filteredUsers.map((user) => (
              <div className="directory-row" key={user.id}>
                <div className="directory-user-cell">
                  <UserAvatar name={user.full_name} photoUrl={user.photo_url} />
                  <div>
                    <button
                      type="button"
                      className="directory-user-link"
                      onClick={() => setSelectedUser(user)}
                    >
                      <strong>{user.full_name}</strong>
                    </button>
                    {user.headline && <small className="muted" style={{ display: 'block' }}>{user.headline}</small>}
                    {user.interest_tags && user.interest_tags.length > 0 && (
                      <div className="user-interest-tags">
                        {user.interest_tags.slice(0, 5).map((tag) => (
                          <span key={tag} className="interest-tag-chip">{tag}</span>
                        ))}
                        {user.interest_tags.length > 5 && (
                          <span className="interest-tag-chip muted">+{user.interest_tags.length - 5}</span>
                        )}
                      </div>
                    )}
                    <div className="directory-labs-row">
                      {canManage ? (
                        laboratories.map((lab) => {
                          const active = getUserLabs(user).includes(lab.id)
                          return (
                            <button
                              key={lab.id}
                              type="button"
                              className={`lab-toggle-pill mini ${active ? 'active' : ''}`}
                              onClick={() => { void toggleUserLab(user, lab.id) }}
                              title={`Alternar acesso ao ${lab.code}`}
                            >
                              {lab.code}
                            </button>
                          )
                        })
                      ) : (
                        getUserLabs(user).map((labId) => (
                          <span key={labId} className="lab-badge" data-lab={labId}>{labId.toUpperCase()}</span>
                        ))
                      )}
                    </div>
                  </div>
                </div>
                <span><code className="code-tag">{user.matricula}</code></span>
                <span><span className={`directory-role ${user.account_role}`}>{getAffiliationLabel(user.affiliation, user.account_role)}</span></span>
                <span className="directory-projects">
                  {user.projects.length
                    ? user.projects.map((project) => <span className="project-chip" key={project}>{project}</span>)
                    : <span className="muted">Sem projeto vinculado</span>}
                </span>
              </div>
            ))
          ) : (
            <Empty text="Nenhum integrante encontrado para os filtros selecionados." />
          )}
        </div>
      )}

      {selectedUser && (
        <Modal title="Perfil do integrante" onClose={() => setSelectedUser(null)}>
          <div className="profile-preview-card" style={{ marginBottom: 0 }}>
            <div
              className="profile-preview-banner"
              style={{
                background: `linear-gradient(135deg, ${(PROFILE_PALETTE_GRADIENTS[selectedUser.banner_palette ?? 'ocean'] ?? PROFILE_PALETTE_GRADIENTS.ocean).from}, ${(PROFILE_PALETTE_GRADIENTS[selectedUser.banner_palette ?? 'ocean'] ?? PROFILE_PALETTE_GRADIENTS.ocean).to})`,
              }}
            />
            <div className="profile-preview-body">
              <div className="profile-preview-top">
                <UserAvatar name={selectedUser.full_name} photoUrl={selectedUser.photo_url} size={76} className="profile-preview-avatar" />
                <div className="profile-preview-identity">
                  <strong>{selectedUser.full_name}</strong>
                  <span>{selectedUser.headline || getAffiliationLabel(selectedUser.affiliation, selectedUser.account_role)}</span>
                  <div className="profile-preview-labs">
                    {getUserLabs(selectedUser).map((labId) => (
                      <span key={labId} className="lab-badge" data-lab={labId}>{labId.toUpperCase()}</span>
                    ))}
                  </div>
                </div>
              </div>

              {selectedUser.bio && <p className="profile-preview-bio">{selectedUser.bio}</p>}

              {selectedUser.interest_tags && selectedUser.interest_tags.length > 0 && (
                <div className="user-interest-tags" style={{ marginTop: 12 }}>
                  {selectedUser.interest_tags.map((tag) => (
                    <span key={tag} className="interest-tag-chip">{tag}</span>
                  ))}
                </div>
              )}

              {selectedUser.projects.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <small className="muted" style={{ display: 'block', marginBottom: 4 }}>Projetos</small>
                  <div className="user-interest-tags">
                    {selectedUser.projects.map((proj) => (
                      <span key={proj} className="interest-tag-chip muted">{proj}</span>
                    ))}
                  </div>
                </div>
              )}

              {selectedUser.links && (selectedUser.links.github || selectedUser.links.linkedin || selectedUser.links.lattes) && (
                <div className="profile-preview-links">
                  {selectedUser.links.github && (
                    <a href={selectedUser.links.github} target="_blank" rel="noopener noreferrer" className="profile-link-pill">
                      <ExternalLink size={12} /> GitHub
                    </a>
                  )}
                  {selectedUser.links.linkedin && (
                    <a href={selectedUser.links.linkedin} target="_blank" rel="noopener noreferrer" className="profile-link-pill">
                      <ExternalLink size={12} /> LinkedIn
                    </a>
                  )}
                  {selectedUser.links.lattes && (
                    <a href={selectedUser.links.lattes} target="_blank" rel="noopener noreferrer" className="profile-link-pill">
                      <ExternalLink size={12} /> Lattes
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}
