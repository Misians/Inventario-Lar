import { useEffect, useMemo, useState } from 'react'
import { collection, doc, getDocs, orderBy, query, updateDoc, where } from 'firebase/firestore'
import { FileText, Search, Users } from 'lucide-react'
import { db } from '../lib/firebase'
import { LABORATORIES, getUserLabs } from '../lib/labs'
import type { LabId, ProjectMember, PublicProfile } from '../types'
import { Empty } from '../components/ui'
import { getInitials } from '../utils/format'
import { exportUsersPdf, type UserReportField } from '../utils/reports'

type DirectoryEntry = PublicProfile & { projects: string[] }

const roleName = (role: PublicProfile['account_role']) => role === 'administrador'
  ? 'Administrador'
  : role === 'professor' ? 'Professor' : 'Aluno'

export function UsersPage({ canManage = false }: { canManage?: boolean }) {
  const [users, setUsers] = useState<DirectoryEntry[]>([])
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'todos' | PublicProfile['account_role']>('todos')
  const [reportFields, setReportFields] = useState<UserReportField[]>(['full_name', 'matricula', 'projects'])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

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

  const filteredUsers = useMemo(() => users.filter((user) => {
    const matchesRole = roleFilter === 'todos' || user.account_role === roleFilter
    const terms = `${user.full_name} ${user.matricula} ${user.email ?? ''} ${user.projects.join(' ')}`.toLocaleLowerCase()
    return matchesRole && terms.includes(search.trim().toLocaleLowerCase())
  }), [roleFilter, search, users])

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
          <h2>Comunidade do laboratório</h2>
          <p>Consulte integrantes aprovados, matrículas institucionais e projetos vinculados.</p>
        </div>
        <strong>{filteredUsers.length} {filteredUsers.length === 1 ? 'integrante' : 'integrantes'}</strong>
      </div>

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
                  <span className="avatar">{getInitials(user.full_name)}</span>
                  <div>
                    <strong>{user.full_name}</strong>
                    <div className="directory-labs-row">
                      {canManage ? (
                        LABORATORIES.map((lab) => {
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
                <span><span className={`directory-role ${user.account_role}`}>{roleName(user.account_role)}</span></span>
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
    </section>
  )
}
