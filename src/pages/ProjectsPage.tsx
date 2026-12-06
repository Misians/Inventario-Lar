import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore'
import { ArrowLeft, ExternalLink, FileText, FolderKanban, Plus, Search, Trash2, Users } from 'lucide-react'
import { db } from '../lib/firebase'
import { LABORATORIES, getLabInfo, getUserLabs } from '../lib/labs'
import type { AccessProfile, ActiveWorkspace, LabId, Laboratory, Project, ProjectDocument, ProjectMember, PublicProfile } from '../types'
import { Empty } from '../components/ui'
import { getInitials } from '../utils/format'

export function ProjectsPage({ profile, canManage, activeLab = 'interlabs', laboratories = LABORATORIES }: { profile: AccessProfile; canManage: boolean; activeLab?: ActiveWorkspace; laboratories?: Laboratory[] }) {
  const [projects, setProjects] = useState<Project[]>([])
  const [professors, setProfessors] = useState<PublicProfile[]>([])
  const [students, setStudents] = useState<PublicProfile[]>([])
  const [membershipStatuses, setMembershipStatuses] = useState<Record<string, ProjectMember['status'] | null>>({})
  const [selectedProject, setSelectedProject] = useState<Project | null>(null)
  const [documents, setDocuments] = useState<ProjectDocument[]>([])
  const [members, setMembers] = useState<ProjectMember[]>([])
  const [pendingMembers, setPendingMembers] = useState<ProjectMember[]>([])
  const [showProjectForm, setShowProjectForm] = useState(false)
  const [projectLabs, setProjectLabs] = useState<LabId[]>(() => [activeLab === 'interlabs' ? 'lar' : activeLab])
  const [showInShowcase, setShowInShowcase] = useState(true)
  const [showEditForm, setShowEditForm] = useState(false)
  const [showDocumentForm, setShowDocumentForm] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')

  const loadProjects = useCallback(async () => {
    const firestore = db
    if (!firestore) return
    try {
      const [snapshot, professorsSnapshot] = await Promise.all([
        getDocs(query(collection(firestore, 'projects'), orderBy('name'))),
        getDocs(query(collection(firestore, 'public_profiles'), where('status', '==', 'approved'))),
      ])
      const loaded = snapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as Project)
      setProfessors(professorsSnapshot.docs
        .map((item) => ({ ...item.data(), id: item.id }) as PublicProfile)
        .filter((item) => item.account_role === 'professor')
        .sort((left, right) => left.full_name.localeCompare(right.full_name, 'pt-BR')))
      setStudents(professorsSnapshot.docs
        .map((item) => ({ ...item.data(), id: item.id }) as PublicProfile)
        .filter((item) => item.account_role === 'aluno')
        .sort((left, right) => left.full_name.localeCompare(right.full_name, 'pt-BR')))
      const memberships = await Promise.all(loaded.map((project) => getDoc(doc(firestore, 'projects', project.id, 'members', profile.id))))
      const statuses: Record<string, ProjectMember['status'] | null> = {}
      memberships.forEach((membership, index) => {
        statuses[loaded[index].id] = membership.exists() ? membership.data().status as ProjectMember['status'] : null
      })
      setProjects(loaded)
      setMembershipStatuses(statuses)
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar os projetos.')
    }
  }, [profile.id])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadProjects() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadProjects])

  const loadProjectDetails = useCallback(async (project: Project) => {
    if (!db) return
    setSelectedProject(project)
    setDocuments([])
    setMembers([])
    setPendingMembers([])
    setError('')
    try {
      const memberStatus = membershipStatuses[project.id]
      if (!canManage && memberStatus !== 'approved') return
      const [documentsSnapshot, membersSnapshot, pendingSnapshot] = await Promise.all([
        getDocs(query(collection(db, 'projects', project.id, 'documents'), orderBy('created_at', 'desc'))),
        getDocs(query(collection(db, 'projects', project.id, 'members'), where('status', '==', 'approved'))),
        canManage
          ? getDocs(query(collection(db, 'projects', project.id, 'members'), where('status', '==', 'pending'), orderBy('requested_at')))
          : Promise.resolve(null),
      ])
      setDocuments(documentsSnapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as ProjectDocument))
      setMembers(membersSnapshot.docs.map((item) => item.data() as ProjectMember))
      setPendingMembers(pendingSnapshot?.docs.map((item) => item.data() as ProjectMember) ?? [])
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar os detalhes do projeto.')
    }
  }, [canManage, membershipStatuses])

  const visibleProjects = useMemo(() => {
    const userLabs = getUserLabs(profile)
    const isAdmin = profile.account_role === 'administrador'
    return projects.filter((project) => {
      const pLabs = project.labs && project.labs.length > 0 ? project.labs : ['lar']
      const matchesLab = activeLab === 'interlabs'
        ? (isAdmin || pLabs.some((lab) => userLabs.includes(lab)))
        : pLabs.includes(activeLab)
      const matchesSearch = `${project.name} ${project.description}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
      return matchesLab && matchesSearch
    })
  }, [projects, search, activeLab, profile])

  const toggleProjectLab = (labId: LabId) => {
    setProjectLabs((prev) => (
      prev.includes(labId)
        ? (prev.length > 1 ? prev.filter((item) => item !== labId) : prev)
        : [...prev, labId]
    ))
  }

  const createProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !canManage) return
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name')).trim()
    const description = String(form.get('description')).trim()
    const leaderId = profile.account_role === 'professor' ? profile.id : String(form.get('leader_id'))
    const leader = professors.find((item) => item.id === leaderId)
    if (!leader) return setError('Selecione um professor aprovado como líder do projeto.')
    try {
      const reference = await addDoc(collection(db, 'projects'), {
        name, description, labs: projectLabs, show_in_showcase: showInShowcase, created_by: profile.id, leader_id: leader.id,
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      })
      setNotice('Projeto criado com sucesso.')
      setShowProjectForm(false)
      await loadProjects()
      const project = { id: reference.id, name, description, labs: projectLabs, show_in_showcase: showInShowcase, created_by: profile.id, leader_id: leader.id, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
      setSelectedProject(project)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível criar o projeto.')
    }
  }

  const toggleShowcase = async (project: Project) => {
    if (!db || !canManage) return
    const next = !project.show_in_showcase
    try {
      await updateDoc(doc(db, 'projects', project.id), {
        show_in_showcase: next,
        updated_at: new Date().toISOString(),
      })
      setProjects((prev) => prev.map((item) => (item.id === project.id ? { ...item, show_in_showcase: next } : item)))
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Não foi possível atualizar a vitrine do projeto.')
    }
  }

  const updateProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !selectedProject || !canManage) return
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name')).trim()
    const description = String(form.get('description')).trim()
    const leaderId = profile.account_role === 'professor' ? profile.id : String(form.get('leader_id'))
    const leader = professors.find((item) => item.id === leaderId)
    if (!leader) return setError('Selecione um professor aprovado como líder do projeto.')
    try {
      await updateDoc(doc(db, 'projects', selectedProject.id), {
        name, description, leader_id: leader.id, updated_at: new Date().toISOString(),
      })
      const updatedProject = { ...selectedProject, name, description, leader_id: leader.id, updated_at: new Date().toISOString() }
      setSelectedProject(updatedProject)
      setShowEditForm(false)
      setNotice('Projeto atualizado.')
      await loadProjects()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível atualizar o projeto.')
    }
  }

  const requestMembership = async (project: Project) => {
    if (!db || profile.account_role !== 'aluno') return
    const memberRef = doc(db, 'projects', project.id, 'members', profile.id)
    const previousStatus = membershipStatuses[project.id]
    try {
      const membership: ProjectMember = {
        uid: profile.id,
        full_name: profile.full_name,
        matricula: profile.matricula,
        status: 'pending',
        requested_at: new Date().toISOString(),
      }
      if (previousStatus === 'rejected') await updateDoc(memberRef, { status: 'pending', requested_at: membership.requested_at })
      else await setDoc(memberRef, membership)
      setNotice('Solicitação de filiação enviada para aprovação.')
      await loadProjects()
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Não foi possível solicitar a filiação.')
    }
  }

  const reviewMembership = async (member: ProjectMember, status: 'approved' | 'rejected') => {
    if (!db || !selectedProject || !canManage) return
    try {
      await updateDoc(doc(db, 'projects', selectedProject.id, 'members', member.uid), {
        status, reviewed_by: profile.id, reviewed_at: new Date().toISOString(),
      })
      setNotice(`Filiação ${status === 'approved' ? 'aprovada' : 'recusada'}.`)
      await loadProjectDetails(selectedProject)
      await loadProjects()
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Não foi possível analisar a solicitação.')
    }
  }

  const addStudentToProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !selectedProject || !canManage) return
    const form = new FormData(event.currentTarget)
    const student = students.find((item) => item.id === String(form.get('student_id')))
    if (!student) return setError('Selecione um aluno aprovado.')
    try {
      const memberRef = doc(db, 'projects', selectedProject.id, 'members', student.id)
      const existingMember = await getDoc(memberRef)
      const reviewedAt = new Date().toISOString()
      if (existingMember.exists()) {
        if (existingMember.data().status === 'approved') return setError('Esse aluno já faz parte do projeto.')
        await updateDoc(memberRef, { status: 'approved', reviewed_by: profile.id, reviewed_at: reviewedAt })
      } else {
        await setDoc(memberRef, {
          uid: student.id,
          full_name: student.full_name,
          matricula: student.matricula,
          status: 'approved',
          requested_at: reviewedAt,
          reviewed_by: profile.id,
          reviewed_at: reviewedAt,
        })
      }
      setNotice(`${student.full_name} foi adicionado ao projeto.`)
      await loadProjectDetails(selectedProject)
      await loadProjects()
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : 'Não foi possível adicionar o aluno.')
    }
  }

  const removeStudentFromProject = async (member: ProjectMember) => {
    if (!db || !selectedProject || !canManage) return
    if (!window.confirm(`Remover ${member.full_name} deste projeto? O aluno poderá solicitar filiação novamente.`)) return
    try {
      await deleteDoc(doc(db, 'projects', selectedProject.id, 'members', member.uid))
      setNotice(`${member.full_name} foi removido do projeto.`)
      await loadProjectDetails(selectedProject)
      await loadProjects()
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'Não foi possível remover o aluno do projeto.')
    }
  }

  const deleteProject = async (project: Project) => {
    if (!db || !canManage) return
    if (!window.confirm(`Excluir o projeto "${project.name}" e todos os documentos e vínculos de alunos? Essa ação não pode ser desfeita.`)) return
    try {
      for (const subcollection of ['members', 'documents']) {
        const snapshot = await getDocs(collection(db, 'projects', project.id, subcollection))
        for (let offset = 0; offset < snapshot.docs.length; offset += 400) {
          const batch = writeBatch(db)
          snapshot.docs.slice(offset, offset + 400).forEach((item) => batch.delete(item.ref))
          await batch.commit()
        }
      }
      await deleteDoc(doc(db, 'projects', project.id))
      setProjects((current) => current.filter((item) => item.id !== project.id))
      setMembershipStatuses((current) => {
        const next = { ...current }
        delete next[project.id]
        return next
      })
      setSelectedProject(null)
      setNotice('Projeto, documentos e vínculos foram excluídos.')
    } catch (deleteError) {
      setError(deleteError instanceof Error
        ? `Não foi possível concluir a exclusão. O projeto permanece disponível; tente novamente. Detalhe: ${deleteError.message}`
        : 'Não foi possível concluir a exclusão. O projeto permanece disponível; tente novamente.')
    }
  }

  const addDocument = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !selectedProject || !canManage) return
    const form = new FormData(event.currentTarget)
    const url = String(form.get('url')).trim()
    if (!URL.canParse(url) || new URL(url).protocol !== 'https:') {
      setError('Informe um link HTTPS válido para o anexo.')
      return
    }
    const kind = String(form.get('kind') || 'document') as 'document' | 'image' | 'video' | 'link'
    try {
      await addDoc(collection(db, 'projects', selectedProject.id, 'documents'), {
        title: String(form.get('title')).trim(),
        url,
        kind,
        description: String(form.get('description')).trim(),
        added_by: profile.id,
        created_at: new Date().toISOString(),
      })
      setShowDocumentForm(false)
      setNotice('Anexo adicionado ao projeto.')
      await loadProjectDetails(selectedProject)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível adicionar o anexo.')
    }
  }

  return (
    <section className="projects-page">
      {error && <div className="error-note">{error}</div>}
      {notice && <div className="success-note">{notice}</div>}
      {selectedProject ? (
        <>
          <button className="text-button project-back" onClick={() => { setSelectedProject(null); setShowDocumentForm(false); setShowEditForm(false) }}>
            <ArrowLeft size={16} /> Voltar para lista de projetos
          </button>
          <div className="project-detail-header">
            <div>
              <p className="eyebrow">PROJETO DO LABORATÓRIO</p>
              <h2>{selectedProject.name}</h2>
              <p>{selectedProject.description}</p>
              <p className="project-leader">
                Orientador líder: {professors.find((item) => item.id === selectedProject.leader_id)?.full_name ?? 'Não definido'}
              </p>
            </div>
            {canManage && (
              <div className="project-header-actions">
                <button className="reject-button" onClick={() => { void deleteProject(selectedProject) }}>
                  <Trash2 size={14} /> Excluir
                </button>
                <button className="secondary-button" onClick={() => setShowEditForm(!showEditForm)}>
                  {showEditForm ? 'Fechar edição' : 'Editar projeto'}
                </button>
                <button className="primary-button" onClick={() => setShowDocumentForm(!showDocumentForm)}>
                  <Plus size={16} /> {showDocumentForm ? 'Cancelar' : 'Adicionar documento'}
                </button>
              </div>
            )}
          </div>

          {showEditForm && (
            <form className="project-form project-inline-form" onSubmit={(event) => { void updateProject(event) }}>
              <label>Nome do projeto<input name="name" defaultValue={selectedProject.name} maxLength={150} required /></label>
              {profile.account_role === 'administrador' && (
                <label>
                  Líder (professor)
                  <select name="leader_id" defaultValue={selectedProject.leader_id ?? ''} required>
                    <option value="" disabled>Selecione um professor</option>
                    {professors.map((professor) => <option key={professor.id} value={professor.id}>{professor.full_name} · {professor.matricula}</option>)}
                  </select>
                </label>
              )}
              <label className="project-description-field">
                Descrição dos trabalhos
                <textarea name="description" defaultValue={selectedProject.description} maxLength={2000} rows={4} required />
              </label>
              <button className="primary-button" type="submit">Salvar alterações</button>
            </form>
          )}

          {showDocumentForm && (
            <form className="project-form project-inline-form" onSubmit={(event) => { void addDocument(event) }}>
              <label>
                Tipo de anexo
                <select name="kind" defaultValue="document">
                  <option value="document">Documento / PDF</option>
                  <option value="image">Imagem</option>
                  <option value="video">Vídeo</option>
                  <option value="link">Link externo</option>
                </select>
              </label>
              <label>Título do material<input name="title" placeholder="Ex.: Esquemático v2.0, Vídeo do protótipo..." maxLength={150} required /></label>
              <label>Link HTTPS<input name="url" type="url" placeholder="https://..." required /></label>
              <label className="project-description-field">
                Descrição do trabalho / anexo
                <textarea name="description" placeholder="Descreva o conteúdo e objetivo deste material..." maxLength={1000} rows={3} required />
              </label>
              <button className="primary-button" type="submit">Salvar anexo</button>
            </form>
          )}

          {profile.account_role === 'aluno' && membershipStatuses[selectedProject.id] !== 'approved' && (
            <div className="membership-callout">
              <p>
                {membershipStatuses[selectedProject.id] === 'pending'
                  ? 'Sua solicitação de filiação está aguardando aprovação do professor orientador.'
                  : membershipStatuses[selectedProject.id] === 'rejected'
                    ? 'Sua solicitação anterior não foi aprovada. Você pode enviar uma nova solicitação.'
                    : 'Filie-se a este projeto para acessar links técnicos, CADs e documentos da equipe.'}
              </p>
              {membershipStatuses[selectedProject.id] !== 'pending' && (
                <button className="primary-button" onClick={() => { void requestMembership(selectedProject) }}>
                  {membershipStatuses[selectedProject.id] === 'rejected' ? 'Solicitar novamente' : 'Solicitar filiação'}
                </button>
              )}
            </div>
          )}

          <div className="project-columns">
            <section className="settings-card project-section">
              <div className="settings-heading">
                <span className="settings-icon"><FileText size={19} /></span>
                <div>
                  <h2>Documentos e trabalhos</h2>
                  <p>Materiais técnicos disponíveis aos membros aprovados.</p>
                </div>
              </div>
              {membershipStatuses[selectedProject.id] === 'approved' || canManage ? (
                documents.length ? (
                  documents.map((item) => (
                    <article className="project-document" key={item.id}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span className="notification-type-tag">
                            {item.kind === 'image' ? 'Imagem' : item.kind === 'video' ? 'Vídeo' : item.kind === 'link' ? 'Link' : 'Documento'}
                          </span>
                          <strong>{item.title}</strong>
                        </div>
                        <p>{item.description}</p>
                        {item.kind === 'image' && (
                          <img src={item.url} alt={item.title} style={{ maxWidth: '100%', maxHeight: 180, borderRadius: 10, marginTop: 8, objectFit: 'cover' }} />
                        )}
                      </div>
                      <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${item.title}`}>
                        <ExternalLink size={17} />
                      </a>
                    </article>
                  ))
                ) : (
                  <Empty text="Ainda não há anexos vinculados a este projeto." />
                )
              ) : (
                <p className="muted" style={{ paddingTop: 8 }}>Os documentos serão liberados após a aprovação da sua filiação.</p>
              )}
            </section>

            <section className="settings-card project-section">
              <div className="settings-heading">
                <span className="settings-icon"><Users size={19} /></span>
                <div>
                  <h2>Membros do projeto</h2>
                  <p>{members.length} {members.length === 1 ? 'filiação aprovada' : 'filiações aprovadas'}</p>
                </div>
              </div>

              {canManage && (
                <form className="project-add-student" onSubmit={(event) => { void addStudentToProject(event) }}>
                  <label>
                    Adicionar aluno aprovado
                    <select name="student_id" defaultValue="" required>
                      <option value="" disabled>Selecione um aluno</option>
                      {students.filter((student) => !members.some((member) => member.uid === student.id)).map((student) => (
                        <option key={student.id} value={student.id}>{student.full_name} · {student.matricula}</option>
                      ))}
                    </select>
                  </label>
                  <button className="secondary-button" type="submit" disabled={!students.some((student) => !members.some((member) => member.uid === student.id))}>
                    Adicionar
                  </button>
                </form>
              )}

              {pendingMembers.length > 0 && (
                <div className="project-requests">
                  <h3>Solicitações pendentes ({pendingMembers.length})</h3>
                  {pendingMembers.map((member) => (
                    <div className="project-member" key={member.uid}>
                      <span className="avatar" style={{ width: 30, height: 30, fontSize: 11 }}>{getInitials(member.full_name)}</span>
                      <div>
                        <strong>{member.full_name}</strong>
                        <small>Matrícula {member.matricula}</small>
                      </div>
                      <button className="approve-button" onClick={() => { void reviewMembership(member, 'approved') }}>Aprovar</button>
                      <button className="reject-button" onClick={() => { void reviewMembership(member, 'rejected') }}>Recusar</button>
                    </div>
                  ))}
                </div>
              )}

              {members.length ? (
                members.map((member) => (
                  <div className="project-member" key={member.uid}>
                    <span className="avatar" style={{ width: 32, height: 32, fontSize: 11 }}>{getInitials(member.full_name)}</span>
                    <div>
                      <strong>{member.full_name}</strong>
                      <small>Matrícula {member.matricula}</small>
                    </div>
                    <span className="directory-role aluno">Aluno</span>
                    {canManage && <button className="reject-button" onClick={() => { void removeStudentFromProject(member) }}>Remover</button>}
                  </div>
                ))
              ) : (
                <Empty text="Nenhum membro aprovado neste projeto ainda." />
              )}
            </section>
          </div>
        </>
      ) : (
        <>
          <div className="directory-intro">
            <span className="directory-icon"><FolderKanban size={20} /></span>
            <div>
              <h2>Projetos de pesquisa e desenvolvimento</h2>
              <p>Explore frentes ativas do laboratório, solicite filiação e acompanhe entregáveis.</p>
            </div>
            {canManage && (
              <button className="primary-button" onClick={() => setShowProjectForm(!showProjectForm)}>
                <Plus size={16} /> {showProjectForm ? 'Fechar formulário' : 'Novo projeto'}
              </button>
            )}
          </div>

          {showProjectForm && (
            <form className="project-form" onSubmit={(event) => { void createProject(event) }}>
              <label>Nome do projeto<input name="name" placeholder="Ex.: Robótica Educacional Autônoma" maxLength={150} required /></label>
              {profile.account_role === 'administrador' ? (
                <label>
                  Líder (professor)
                  <select name="leader_id" defaultValue="" required>
                    <option value="" disabled>Selecione um professor</option>
                    {professors.map((professor) => <option key={professor.id} value={professor.id}>{professor.full_name} · {professor.matricula}</option>)}
                  </select>
                </label>
              ) : (
                <p className="project-leader" style={{ margin: 0, color: 'var(--accent)', fontSize: 12.5, fontWeight: 700 }}>
                  Orientador líder: {profile.full_name}
                </p>
              )}
              <div className="login-labs-picker">
                <span>Laboratórios do projeto</span>
                <div className="lab-toggle-pills">
                  {laboratories.map((lab) => (
                    <button
                      key={lab.id}
                      type="button"
                      className={`lab-toggle-pill ${projectLabs.includes(lab.id) ? 'active' : ''}`}
                      onClick={() => toggleProjectLab(lab.id)}
                    >
                      {lab.code}
                    </button>
                  ))}
                </div>
              </div>
              <label className="reservation-finish-spool">
                <input type="checkbox" checked={showInShowcase} onChange={(event) => setShowInShowcase(event.target.checked)} />
                Deixar projeto aberto para colaboração na Rede de Laboratórios
              </label>
              <label>
                Descrição dos trabalhos
                <textarea name="description" placeholder="Objetivos, tecnologias utilizadas e atividades previstas..." maxLength={2000} rows={4} required />
              </label>
              <button className="primary-button" type="submit">Criar projeto</button>
            </form>
          )}

          <label className="search projects-search">
            <Search size={17} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar projetos por título ou descrição..." />
          </label>

          <div className="project-cards">
            {visibleProjects.length ? (
              visibleProjects.map((project) => {
                const status = membershipStatuses[project.id]
                const leaderName = professors.find((item) => item.id === project.leader_id)?.full_name ?? 'Não definido'
                const primaryLab = getLabInfo((project.labs && project.labs.length > 0 ? project.labs : ['lar'])[0], laboratories)
                return (
                  <article className="project-card project-card-vivid" data-palette={primaryLab.palette || 'ocean'} key={project.id}>
                    <div className="project-card-top">
                      <span className="project-vivid-icon"><FolderKanban size={18} /></span>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {(project.labs && project.labs.length > 0 ? project.labs : ['lar']).map((labId) => {
                          const lab = getLabInfo(labId, laboratories)
                          return <span key={labId} className="vivid-tag">{lab.code}</span>
                        })}
                        {project.show_in_showcase && (
                          <span className="vivid-status-pill">Aberto p/ colaboração</span>
                        )}
                        <span className="vivid-tag">
                          {status === 'approved' ? 'Filiado' : status === 'pending' ? 'Aguardando' : status === 'rejected' ? 'Recusado' : 'Aberto'}
                        </span>
                      </div>
                    </div>
                    <h3>{project.name}</h3>
                    <p>{project.description}</p>
                    <span className="project-card-leader">Líder: {leaderName}</span>
                    <div className="project-card-actions">
                      {profile.account_role === 'aluno' ? (
                        <>
                          <button className="project-vivid-btn-primary" onClick={() => { void loadProjectDetails(project) }}>Detalhes →</button>
                          {status === 'approved' ? (
                            <span className="vivid-status-pill">Membro</span>
                          ) : (
                            <button className="project-vivid-btn" disabled={status === 'pending'} onClick={() => { void requestMembership(project) }}>
                              {status === 'pending' ? 'Pendente' : status === 'rejected' ? 'Solicitar novamente' : 'Ingressar'}
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button className="project-vivid-btn-primary" onClick={() => { void loadProjectDetails(project) }}>Gerenciar →</button>
                          <button className="project-vivid-btn" onClick={() => { void toggleShowcase(project) }}>
                            {project.show_in_showcase ? 'Fechar colab.' : 'Abrir colab.'}
                          </button>
                          <button className="project-vivid-btn-danger" onClick={() => { void deleteProject(project) }}>Excluir</button>
                        </>
                      )}
                    </div>
                  </article>
                )
              })
            ) : (
              <div className="settings-card" style={{ gridColumn: '1 / -1' }}>
                <Empty text="Nenhum projeto encontrado." />
              </div>
            )}
          </div>
        </>
      )}
    </section>
  )
}
