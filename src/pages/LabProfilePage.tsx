import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { addDoc, collection, deleteDoc, doc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore'
import { ArrowLeft, Building2, Eye, FileText, FolderKanban, Handshake, Image as ImageIcon, Megaphone, Pin, Plus, Settings2, Trash2, UserPlus, Video } from 'lucide-react'
import labThumbImg from '../assets/lab-thumb.webp'
import { db } from '../lib/firebase'
import { LAB_RESOURCES, getLabResources, getLabUniversity } from '../lib/labs'
import { canEditLabContent as checkCanEditLabContent, filterOpenProjectsForLab } from '../lib/permissions'
import type { AccessProfile, LabId, LabPalette, LabPost, LabPostType, LabResource, Laboratory, Project, PublicProfile } from '../types'
import { Empty, Modal } from '../components/ui'
import { getInitials } from '../utils/format'
import { ProjectsPage } from './ProjectsPage'

function getYouTubeEmbedUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (parsed.hostname.includes('youtube.com')) {
      const v = parsed.searchParams.get('v')
      return v ? `https://www.youtube.com/embed/${v}` : null
    }
    if (parsed.hostname === 'youtu.be') {
      const id = parsed.pathname.replace('/', '')
      return id ? `https://www.youtube.com/embed/${id}` : null
    }
    return null
  } catch {
    return null
  }
}

export function LabProfilePage({
  activeLab,
  labInfo,
  laboratories,
  profile,
  canManage,
  isSpectator = false,
  isMember = true,
  joinPending = false,
  onBack,
  onEnterWorkspace,
  onRequestJoin,
  onLabUpdated,
}: {
  activeLab: LabId
  labInfo: Laboratory
  laboratories: Laboratory[]
  profile: AccessProfile
  canManage: boolean
  isSpectator?: boolean
  isMember?: boolean
  joinPending?: boolean
  onBack?: () => void
  onEnterWorkspace?: () => void
  onRequestJoin?: (lab: Laboratory, message: string) => Promise<void>
  onLabUpdated: () => void
}) {
  const canEditContent = canManage && checkCanEditLabContent(labInfo, profile, { isSpectator })
  const [subTab, setSubTab] = useState<'feed' | 'projects' | 'customize'>('feed')
  const [posts, setPosts] = useState<LabPost[]>([])
  const [professors, setProfessors] = useState<PublicProfile[]>([])
  const [openProjects, setOpenProjects] = useState<Project[]>([])
  const [joinModalOpen, setJoinModalOpen] = useState(false)
  const [joinMessage, setJoinMessage] = useState('')
  const [sendingJoin, setSendingJoin] = useState(false)
  const [profileBgUrl, setProfileBgUrl] = useState(labInfo.background_image_url ?? '')
  const [postFilter, setPostFilter] = useState<'all' | LabPostType>('all')
  const [composerOpen, setComposerOpen] = useState(false)
  const [postType, setPostType] = useState<LabPostType>('noticia')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const [documentUrl, setDocumentUrl] = useState('')
  const [documentLabel, setDocumentLabel] = useState('')
  const [pinned, setPinned] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const activeResources = useMemo(() => getLabResources(labInfo), [labInfo])

  const loadPosts = useCallback(async () => {
    const firestore = db
    if (!firestore) return
    try {
      const snap = await getDocs(query(collection(firestore, 'lab_posts'), where('lab_id', '==', activeLab)))
      const loaded = snap.docs
        .map((item) => ({ ...item.data(), id: item.id }) as LabPost)
        .sort((a, b) => {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        })
      setPosts(loaded)
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar as publicações do laboratório.')
    }
  }, [activeLab])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadPosts() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadPosts])

  useEffect(() => {
    if (!db) return
    let active = true
    void getDocs(query(collection(db, 'public_profiles'), where('status', '==', 'approved')))
      .then((snap) => {
        if (!active) return
        setProfessors(
          snap.docs
            .map((item) => ({ ...item.data(), id: item.id }) as PublicProfile)
            .filter((item) => item.account_role === 'professor')
            .sort((a, b) => a.full_name.localeCompare(b.full_name, 'pt-BR')),
        )
      })
      .catch(() => {
        if (active) setProfessors([])
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!isSpectator || !db) return
    let active = true
    void getDocs(query(collection(db, 'projects'), where('show_in_showcase', '==', true)))
      .then((snap) => {
        if (!active) return
        const filtered = filterOpenProjectsForLab(
          snap.docs.map((item) => ({ ...item.data(), id: item.id }) as Project),
          activeLab,
        )
        setOpenProjects(filtered)
      })
      .catch(() => {
        if (active) setOpenProjects([])
      })
    return () => { active = false }
  }, [activeLab, isSpectator])

  const filteredPosts = useMemo(
    () => (postFilter === 'all' ? posts : posts.filter((item) => item.type === postFilter)),
    [posts, postFilter],
  )

  const handleImageUpload = (file?: File | null) => {
    if (!file) return
    if (file.size > 400 * 1024) {
      setError('Para anexar imagem direta, use arquivo até 400 KB ou cole um link HTTPS.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setImageUrl(reader.result)
    }
    reader.readAsDataURL(file)
  }

  const createPost = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !canEditContent) return
    if (!title.trim() || !content.trim()) return setError('Informe título e texto da publicação.')
    try {
      await addDoc(collection(db, 'lab_posts'), {
        lab_id: activeLab,
        type: postType,
        title: title.trim(),
        content: content.trim(),
        image_url: imageUrl.trim(),
        video_url: videoUrl.trim(),
        document_url: documentUrl.trim(),
        document_label: documentLabel.trim() || 'Abrir documento / edital',
        pinned,
        author_uid: profile.id,
        author_name: profile.full_name,
        created_at: new Date().toISOString(),
      })
      setTitle('')
      setContent('')
      setImageUrl('')
      setVideoUrl('')
      setDocumentUrl('')
      setDocumentLabel('')
      setPinned(false)
      setComposerOpen(false)
      setNotice('Publicação adicionada ao mural do laboratório.')
      await loadPosts()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível publicar.')
    }
  }

  const togglePin = async (post: LabPost) => {
    if (!db || !canEditContent) return
    try {
      await updateDoc(doc(db, 'lab_posts', post.id), { pinned: !post.pinned })
      await loadPosts()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível fixar a publicação.')
    }
  }

  const deletePost = async (post: LabPost) => {
    if (!db || !canEditContent) return
    try {
      await deleteDoc(doc(db, 'lab_posts', post.id))
      await loadPosts()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível excluir a publicação.')
    }
  }

  const saveProfileSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !canEditContent) return
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') ?? '').trim() || labInfo.name
    const university = String(form.get('university') ?? '').trim().toUpperCase() || getLabUniversity(labInfo)
    const faculty = String(form.get('faculty') ?? '').trim()
    const shortDescription = String(form.get('short_description') ?? '').trim() || labInfo.short_description
    const acceptsPartnerships = form.get('accepts_partnerships') === 'on'
    const partnershipNotes = String(form.get('partnership_notes') ?? '').trim()
    const palette = String(form.get('palette') || labInfo.palette) as LabPalette
    const nextOwnerUid = String(form.get('owner_uid') ?? '').trim() || labInfo.owner_uid || profile.id
    const backgroundImageUrl = String(form.get('background_image_url') ?? profileBgUrl).trim()
    const selectedResources = form.getAll('resources').map((item) => String(item)) as LabResource[]
    const resources: LabResource[] = selectedResources.length > 0 ? selectedResources : activeResources

    try {
      await setDoc(
        doc(db, 'laboratories', labInfo.id),
        {
          ...labInfo,
          name,
          university,
          faculty,
          short_description: shortDescription,
          accepts_partnerships: acceptsPartnerships,
          partnership_notes: partnershipNotes,
          palette,
          background_image_url: backgroundImageUrl,
          owner_uid: nextOwnerUid,
          resources,
          status: labInfo.status ?? 'approved',
        },
        { merge: true },
      )
      setNotice(
        nextOwnerUid !== (labInfo.owner_uid || profile.id)
          ? `Responsabilidade de ${labInfo.code} transferida com sucesso.`
          : `Perfil social de ${labInfo.code} atualizado.`,
      )
      onLabUpdated()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível salvar o perfil do laboratório.')
    }
  }

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso))
    } catch {
      return iso
    }
  }

  const typeLabel: Record<LabPostType, string> = {
    noticia: 'Notícia',
    edital: 'Edital',
    convocacao: 'Convocação',
  }

  const submitJoinRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!onRequestJoin) return
    setSendingJoin(true)
    try {
      await onRequestJoin(labInfo, joinMessage.trim())
      setJoinModalOpen(false)
      setJoinMessage('')
      setNotice(`Solicitação enviada para o ${labInfo.code}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar a solicitação.')
    } finally {
      setSendingJoin(false)
    }
  }

  return (
    <section className="social-lab-page">
      {(isSpectator || onBack || onEnterWorkspace) && (
        <div className="spectator-bar">
          <div className="spectator-bar-left">
            {onBack && (
              <button type="button" className="secondary-button compact-btn" onClick={onBack}>
                <ArrowLeft size={14} /> Voltar à rede
              </button>
            )}
            {isSpectator && <span className="spectator-badge"><Eye size={13} /> Modo espectador</span>}
          </div>
          <div className="spectator-bar-right">
            {onEnterWorkspace ? (
              <button type="button" className="primary-button compact-btn" onClick={onEnterWorkspace}>
                Acessar painel do {labInfo.code}
              </button>
            ) : isMember ? (
              <span className="project-status approved">Você já participa deste lab</span>
            ) : joinPending ? (
              <span className="pill reservation-pending">Solicitação pendente</span>
            ) : onRequestJoin ? (
              <button type="button" className="primary-button compact-btn" onClick={() => setJoinModalOpen(true)}>
                <UserPlus size={14} /> Solicitar participação
              </button>
            ) : null}
          </div>
        </div>
      )}

      <header className="lab-profile-card" data-palette={labInfo.palette || 'ocean'}>
        <div className="lab-profile-banner" aria-hidden="true">
          <img
            src={labInfo.background_image_url || labThumbImg}
            alt=""
            className="lab-profile-banner-bg"
          />
          <div className="lab-profile-banner-pattern" />
          <span className="lab-profile-banner-code">{labInfo.code}</span>
        </div>

        <div className="lab-profile-body">
          <div className="lab-profile-monogram" aria-hidden="true">
            {labInfo.code.slice(0, 4)}
          </div>

          <div className="lab-profile-main">
            <div className="lab-profile-topline">
              <span className="lab-profile-faculty">
                <Building2 size={13} /> {getLabUniversity(labInfo)}{labInfo.faculty ? ` · ${labInfo.faculty}` : ''}
              </span>
              <span className={`lab-profile-partner ${labInfo.accepts_partnerships !== false ? 'open' : 'closed'}`}>
                <Handshake size={12} />
                {labInfo.accepts_partnerships !== false ? 'Aceita parcerias' : 'Parcerias fechadas'}
              </span>
            </div>

            <h2>{labInfo.name}</h2>
            <p className="lab-profile-desc">{labInfo.short_description}</p>
          </div>

          <div className="lab-profile-stats">
            <div className="lab-profile-stat">
              <strong>{posts.length}</strong>
              <span>publicações</span>
            </div>
            <div className="lab-profile-stat">
              <strong>{activeResources.length}</strong>
              <span>recursos</span>
            </div>
          </div>
        </div>
      </header>

      <div className="social-subnav">
        <div className="filter-pills">
          <button type="button" className={`filter-pill ${subTab === 'feed' ? 'active' : ''}`} onClick={() => setSubTab('feed')}>
            <Megaphone size={14} /> Mural: Notícias, Editais & Convocações
          </button>
          <button type="button" className={`filter-pill ${subTab === 'projects' ? 'active' : ''}`} onClick={() => setSubTab('projects')}>
            <FolderKanban size={14} /> {isSpectator ? `Projetos abertos (${openProjects.length})` : 'Projetos & Anexos'}
          </button>
          {canEditContent && (
            <button type="button" className={`filter-pill ${subTab === 'customize' ? 'active' : ''}`} onClick={() => setSubTab('customize')}>
              <Settings2 size={14} /> Personalizar Perfil & Recursos
            </button>
          )}
        </div>

        {canEditContent && subTab === 'feed' && (
          <button type="button" className="primary-button compact-btn" onClick={() => setComposerOpen((v) => !v)}>
            <Plus size={15} /> {composerOpen ? 'Fechar editor' : 'Nova publicação'}
          </button>
        )}
      </div>

      {error && <div className="error-note" style={{ marginBottom: 0 }}><span>{error}</span></div>}
      {notice && <div className="success-note" style={{ marginBottom: 0 }}><span>{notice}</span></div>}

      {subTab === 'feed' && (
        <>
          {composerOpen && canEditContent && (
            <form className="settings-card social-composer" onSubmit={createPost}>
              <h3>Publicar no mural do {labInfo.code}</h3>
              <div className="resource-form-grid">
                <label>
                  Tipo de publicação
                  <select value={postType} onChange={(e) => setPostType(e.target.value as LabPostType)}>
                    <option value="noticia">Notícia</option>
                    <option value="edital">Edital</option>
                    <option value="convocacao">Convocação</option>
                  </select>
                </label>
                <label>
                  Título
                  <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Edital de Seleção de Bolsistas 2026.2" maxLength={160} required />
                </label>
              </div>
              <label className="social-textarea-label">
                Conteúdo / Comunicado
                <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={4} placeholder="Escreva os detalhes da notícia, edital ou convocação..." maxLength={4000} required />
              </label>
              <div className="resource-form-grid">
                <label>
                  <ImageIcon size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />Imagem (URL HTTPS ou enviar arquivo)
                  <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." />
                  <input type="file" accept="image/*" onChange={(e) => handleImageUpload(e.target.files?.[0])} style={{ marginTop: 4 }} />
                </label>
                <label>
                  <Video size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />Vídeo (YouTube ou URL)
                  <input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://youtube.com/watch?v=..." />
                </label>
                <label>
                  <FileText size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />Documento / Edital PDF (URL)
                  <input value={documentUrl} onChange={(e) => setDocumentUrl(e.target.value)} placeholder="https://..." />
                </label>
                <label>
                  Nome do documento (opcional)
                  <input value={documentLabel} onChange={(e) => setDocumentLabel(e.target.value)} placeholder="Ex.: Baixar Edital PDF" maxLength={80} />
                </label>
              </div>
              <label className="reservation-finish-spool">
                <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
                Fixar publicação no topo do mural
              </label>
              <button type="submit" className="primary-button compact-btn">Publicar no mural</button>
            </form>
          )}

          <div className="filter-pills">
            <button type="button" className={`filter-pill ${postFilter === 'all' ? 'active' : ''}`} onClick={() => setPostFilter('all')}>
              Tudo ({posts.length})
            </button>
            <button type="button" className={`filter-pill ${postFilter === 'noticia' ? 'active' : ''}`} onClick={() => setPostFilter('noticia')}>
              Notícias
            </button>
            <button type="button" className={`filter-pill ${postFilter === 'edital' ? 'active' : ''}`} onClick={() => setPostFilter('edital')}>
              Editais
            </button>
            <button type="button" className={`filter-pill ${postFilter === 'convocacao' ? 'active' : ''}`} onClick={() => setPostFilter('convocacao')}>
              Convocações
            </button>
          </div>

          <div className="lab-profile-grid" data-palette={labInfo.palette || 'ocean'}>
            <div className="lab-profile-feed-col">
              {filteredPosts.length === 0 ? (
                <Empty text="Nenhuma notícia, edital ou convocação publicada neste laboratório ainda." />
              ) : (
                <div className="social-feed-list">
                  {filteredPosts.map((post) => {
                    const ytEmbed = post.video_url ? getYouTubeEmbedUrl(post.video_url) : null
                    return (
                      <article key={post.id} className={`social-post-card ${post.pinned ? 'pinned' : ''}`} data-type={post.type}>
                        <div className="social-post-head">
                          <div className="social-post-author">
                            <span className="social-post-avatar">{getInitials(post.author_name)}</span>
                            <div>
                              <strong>{post.author_name}</strong>
                              <small>{formatDate(post.created_at)}</small>
                            </div>
                          </div>
                          <div className="social-post-badges">
                            <span className={`post-type-badge ${post.type}`}>{typeLabel[post.type]}</span>
                            {post.pinned && <span className="post-pin-badge"><Pin size={11} /> Fixado</span>}
                            {canEditContent && (
                              <div style={{ display: 'inline-flex', gap: 6 }}>
                                <button type="button" className="icon-toggle-btn" title={post.pinned ? 'Desafixar' : 'Fixar no topo'} onClick={() => { void togglePin(post) }}>
                                  <Pin size={14} />
                                </button>
                                <button type="button" className="icon-toggle-btn" title="Excluir publicação" onClick={() => { void deletePost(post) }}>
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        <h3>{post.title}</h3>
                        <p className="social-post-content">{post.content}</p>

                        {post.image_url && (
                          <div className="social-post-media">
                            <img src={post.image_url} alt={post.title} />
                          </div>
                        )}

                        {post.video_url && (
                          <div className="social-post-media">
                            {ytEmbed ? (
                              <iframe
                                src={ytEmbed}
                                title={post.title}
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                allowFullScreen
                              />
                            ) : (
                              <a href={post.video_url} target="_blank" rel="noopener noreferrer" className="secondary-button compact-btn">
                                <Video size={14} /> Assistir vídeo
                              </a>
                            )}
                          </div>
                        )}

                        {post.document_url && (
                          <div className="social-post-doc">
                            <a href={post.document_url} target="_blank" rel="noopener noreferrer" className="secondary-button compact-btn">
                              <FileText size={14} /> {post.document_label || 'Abrir documento / edital'}
                            </a>
                          </div>
                        )}
                      </article>
                    )
                  })}
                </div>
              )}
            </div>

            <aside className="lab-profile-aside">
              <div className="lab-aside-card">
                <h4>Sobre o laboratório</h4>
                <p>{labInfo.short_description}</p>
                {labInfo.accepts_partnerships !== false && labInfo.partnership_notes && (
                  <div className="lab-aside-note">
                    <strong>Parcerias &amp; Editais</strong>
                    <span>{labInfo.partnership_notes}</span>
                  </div>
                )}
                {labInfo.owner_uid && (
                  <div className="lab-aside-owner">
                    <span>Coordenação</span>
                    <strong>{professors.find((p) => p.id === labInfo.owner_uid)?.full_name ?? 'Professor responsável'}</strong>
                  </div>
                )}
              </div>

              <div className="lab-aside-card">
                <h4>Infraestrutura ativa</h4>
                <div className="lab-aside-resources">
                  {activeResources.map((resId) => {
                    const info = LAB_RESOURCES.find((item) => item.id === resId)
                    return (
                      <span key={resId} className="lab-resource-chip">
                        {info?.label ?? resId}
                      </span>
                    )
                  })}
                </div>
              </div>
            </aside>
          </div>
        </>
      )}

      {subTab === 'projects' && (
        isSpectator ? (
          openProjects.length === 0 ? (
            <Empty text="Este laboratório não possui projetos abertos para colaboração no momento." />
          ) : (
            <div className="spectator-projects-grid">
              {openProjects.map((project) => (
                <article key={project.id} className="project-card">
                  <div className="project-card-head">
                    <strong>{project.name}</strong>
                    <span className="project-status approved">Aberto para colaboração</span>
                  </div>
                  <p className="project-desc">{project.description || 'Sem descrição detalhada.'}</p>
                  {!isMember && !joinPending && onRequestJoin && (
                    <button type="button" className="secondary-button compact-btn" onClick={() => setJoinModalOpen(true)}>
                      <UserPlus size={14} /> Quero participar deste lab
                    </button>
                  )}
                </article>
              ))}
            </div>
          )
        ) : (
          <ProjectsPage profile={profile} canManage={canEditContent} activeLab={activeLab} laboratories={laboratories} />
        )
      )}

      {subTab === 'customize' && canEditContent && (
        <section className="settings-card">
          <div className="settings-heading">
            <span className="settings-icon"><Settings2 size={19} /></span>
            <div>
              <h2>Personalizar perfil do {labInfo.code}</h2>
              <p>Atualize identidade, faculdade, parcerias e os recursos ativos no menu deste laboratório.</p>
            </div>
          </div>
          <form key={labInfo.id} className="lab-settings-form" onSubmit={saveProfileSettings}>
            <div className="modal-row-2">
              <label>
                Nome do laboratório
                <input name="name" defaultValue={labInfo.name} maxLength={120} required />
              </label>
              <label>
                Universidade / Instituição
                <input name="university" defaultValue={getLabUniversity(labInfo)} list="profile-university-options" placeholder="Ex.: UERN, UFRN, UFERSA..." maxLength={80} required />
                <datalist id="profile-university-options">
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
              Faculdade / Departamento
              <input name="faculty" defaultValue={labInfo.faculty ?? ''} placeholder="Ex.: FANAT, DCA, CAMEAM" maxLength={120} />
            </label>
            <div className="modal-row-2">
              <label>
                Cor do laboratório
                <select name="palette" defaultValue={labInfo.palette ?? 'ocean'}>
                  <option value="ocean">Azul Oceano</option>
                  <option value="cyan">Ciano Elétrico</option>
                  <option value="emerald">Verde Esmeralda</option>
                  <option value="violet">Roxo Criativo</option>
                  <option value="amber">Âmbar Solar</option>
                  <option value="rose">Rosa Coral</option>
                </select>
              </label>
              <label className="reservation-finish-spool" style={{ alignSelf: 'end', paddingBottom: 10 }}>
                <input name="accepts_partnerships" type="checkbox" defaultChecked={labInfo.accepts_partnerships !== false} />
                Aceita parcerias externas e interinstitucionais
              </label>
            </div>
            <label>
              Descrição e foco de pesquisa
              <input name="short_description" defaultValue={labInfo.short_description} maxLength={240} required />
            </label>
            <label>
              Detalhes sobre parcerias (opcional)
              <input name="partnership_notes" defaultValue={labInfo.partnership_notes ?? ''} placeholder="Áreas de interesse, editais, contato..." maxLength={240} />
            </label>
            <label>
              <ImageIcon size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />Foto de fundo do laboratório (aparece com transparência no card)
              <input
                name="background_image_url"
                value={profileBgUrl}
                onChange={(event) => setProfileBgUrl(event.target.value)}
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
                    if (typeof reader.result === 'string') setProfileBgUrl(reader.result)
                  }
                  reader.readAsDataURL(file)
                }}
              />
            </label>
            <label>
              Professor responsável pelo laboratório (pode transferir a responsabilidade)
              <select name="owner_uid" defaultValue={labInfo.owner_uid || profile.id}>
                {professors.length === 0 ? (
                  <option value={labInfo.owner_uid || profile.id}>{profile.full_name}</option>
                ) : (
                  professors.map((prof) => (
                    <option key={prof.id} value={prof.id}>
                      {prof.full_name} ({prof.email})
                    </option>
                  ))
                )}
              </select>
            </label>
            <div className="login-labs-picker">
              <span>Recursos habilitados neste laboratório (ajustam o menu lateral)</span>
              <div className="lab-resources-grid">
                {LAB_RESOURCES.map((res) => (
                  <label key={res.id} className="lab-resource-check">
                    <input type="checkbox" name="resources" value={res.id} defaultChecked={activeResources.includes(res.id)} />
                    <div>
                      <strong>{res.label}</strong>
                      <small>{res.description}</small>
                    </div>
                  </label>
                ))}
              </div>
            </div>
            <button type="submit" className="primary-button">Salvar perfil do {labInfo.code}</button>
          </form>
        </section>
      )}

      {joinModalOpen && (
        <Modal title={`Solicitar participação no ${labInfo.code}`} onClose={() => setJoinModalOpen(false)}>
          <form onSubmit={submitJoinRequest}>
            <label>
              Mensagem para a coordenação do laboratório
              <textarea
                value={joinMessage}
                onChange={(e) => setJoinMessage(e.target.value)}
                rows={4}
                maxLength={500}
                placeholder="Conte brevemente seu interesse, curso/área ou em qual projeto aberto gostaria de colaborar..."
                required
              />
            </label>
            <button type="submit" className="primary-button full" disabled={sendingJoin}>
              {sendingJoin ? 'Enviando solicitação...' : 'Enviar solicitação com mensagem'}
            </button>
          </form>
        </Modal>
      )}
    </section>
  )
}
