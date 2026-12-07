import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { addDoc, arrayRemove, arrayUnion, collection, deleteDoc, doc, getDocs, increment, orderBy, query, updateDoc } from 'firebase/firestore'
import { ArrowLeft, Heart, MessageSquare, MessagesSquare, Pin, Plus, Search, Send, Trash2 } from 'lucide-react'
import { db } from '../lib/firebase'
import { LABORATORIES, getAffiliationLabel, getUserLabs } from '../lib/labs'
import type { AccessProfile, ForumCategory, ForumPost, ForumReply, LabId, Laboratory } from '../types'
import { Empty, Modal, UserAvatar } from '../components/ui'

const FORUM_CATEGORIES: { id: ForumCategory; label: string; description: string }[] = [
  { id: 'geral', label: 'Geral da Plataforma', description: 'Avisos, sugestões e conversas gerais' },
  { id: 'interlabs', label: 'Interlabs & Parcerias', description: 'Colaborações e trocas entre laboratórios' },
  { id: 'duvidas', label: 'Dúvidas Técnicas', description: 'Ajuda com código, eletrônica, CAD e pesquisa' },
  { id: 'projetos', label: 'Ideias & Projetos', description: 'Propostas de projetos e busca por parceiros' },
  { id: 'equipamentos', label: 'Equipamentos & Impressão', description: 'Dicas de uso, filamentos e bancadas' },
]

function getCategoryLabel(category: ForumCategory): string {
  return FORUM_CATEGORIES.find((item) => item.id === category)?.label ?? 'Geral'
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso))
  } catch {
    return iso
  }
}

export function ForumPage({
  profile,
  canManage,
  laboratories = LABORATORIES,
}: {
  profile: AccessProfile
  canManage: boolean
  laboratories?: Laboratory[]
}) {
  const [posts, setPosts] = useState<ForumPost[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [categoryFilter, setCategoryFilter] = useState<'all' | ForumCategory>('all')
  const [labFilter, setLabFilter] = useState<'all' | LabId>('all')
  const [search, setSearch] = useState('')

  const [selectedPost, setSelectedPost] = useState<ForumPost | null>(null)
  const [replies, setReplies] = useState<ForumReply[]>([])
  const [loadingReplies, setLoadingReplies] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [sendingReply, setSendingReply] = useState(false)

  const [createOpen, setCreateOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newCategory, setNewCategory] = useState<ForumCategory>('interlabs')
  const [newLabId, setNewLabId] = useState<LabId | 'all'>('all')
  const [newTags, setNewTags] = useState('')
  const [newContent, setNewContent] = useState('')
  const [creating, setCreating] = useState(false)

  const loadPosts = useCallback(async () => {
    if (!db) return
    setLoading(true)
    try {
      const snapshot = await getDocs(query(collection(db, 'forum_posts'), orderBy('created_at', 'desc')))
      const items = snapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as ForumPost)
      setPosts(items)
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar o fórum.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadPosts()
  }, [loadPosts])

  const loadReplies = useCallback(async (postId: string) => {
    if (!db) return
    setLoadingReplies(true)
    try {
      const snapshot = await getDocs(query(collection(db, 'forum_posts', postId, 'replies'), orderBy('created_at', 'asc')))
      setReplies(snapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as ForumReply))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar as respostas.')
    } finally {
      setLoadingReplies(false)
    }
  }, [])

  const openPost = (post: ForumPost) => {
    setSelectedPost(post)
    setReplyText('')
    void loadReplies(post.id)
  }

  const filteredPosts = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    return [...posts]
      .filter((post) => {
        if (categoryFilter !== 'all' && post.category !== categoryFilter) return false
        if (labFilter !== 'all' && (post.lab_id ?? 'all') !== labFilter) return false
        if (!term) return true
        const haystack = `${post.title} ${post.content} ${post.author_name} ${(post.tags ?? []).join(' ')}`.toLocaleLowerCase()
        return haystack.includes(term)
      })
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
        const aDate = a.last_reply_at || a.created_at
        const bDate = b.last_reply_at || b.created_at
        return bDate.localeCompare(aDate)
      })
  }, [categoryFilter, labFilter, posts, search])

  const handleCreatePost = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db) return
    const title = newTitle.trim()
    const content = newContent.trim()
    if (title.length < 3 || content.length < 3) {
      setError('Informe título e conteúdo com pelo menos 3 caracteres.')
      return
    }
    setCreating(true)
    setError('')
    try {
      const parsedTags = newTags
        .split(',')
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0 && tag.length <= 32)
        .slice(0, 6)
      const now = new Date().toISOString()
      const payload: Omit<ForumPost, 'id'> = {
        title,
        content,
        category: newCategory,
        lab_id: newLabId,
        tags: parsedTags,
        author_uid: profile.id,
        author_name: profile.full_name,
        author_role: profile.account_role,
        ...(profile.photo_url ? { author_photo_url: profile.photo_url } : {}),
        author_labs: getUserLabs(profile),
        likes: [],
        reply_count: 0,
        pinned: false,
        created_at: now,
        last_reply_at: now,
      }
      const created = await addDoc(collection(db, 'forum_posts'), payload)
      const createdPost: ForumPost = { ...payload, id: created.id }
      setPosts((prev) => [createdPost, ...prev])
      setCreateOpen(false)
      setNewTitle('')
      setNewContent('')
      setNewTags('')
      setNotice('Tópico publicado no fórum!')
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Não foi possível publicar o tópico.')
    } finally {
      setCreating(false)
    }
  }

  const handleToggleLike = async (post: ForumPost) => {
    if (!db) return
    const liked = (post.likes ?? []).includes(profile.id)
    try {
      await updateDoc(doc(db, 'forum_posts', post.id), {
        likes: liked ? arrayRemove(profile.id) : arrayUnion(profile.id),
      })
      const updateLikes = (item: ForumPost): ForumPost => {
        const current = item.likes ?? []
        const nextLikes = liked
          ? current.filter((uid) => uid !== profile.id)
          : Array.from(new Set([...current, profile.id]))
        return { ...item, likes: nextLikes }
      }
      setPosts((prev) => prev.map((item) => (item.id === post.id ? updateLikes(item) : item)))
      if (selectedPost?.id === post.id) setSelectedPost((prev) => (prev ? updateLikes(prev) : prev))
    } catch (likeError) {
      setError(likeError instanceof Error ? likeError.message : 'Não foi possível registrar curtida.')
    }
  }

  const handleTogglePin = async (post: ForumPost) => {
    if (!db || !canManage) return
    try {
      const nextPinned = !post.pinned
      await updateDoc(doc(db, 'forum_posts', post.id), { pinned: nextPinned })
      setPosts((prev) => prev.map((item) => (item.id === post.id ? { ...item, pinned: nextPinned } : item)))
      if (selectedPost?.id === post.id) setSelectedPost((prev) => (prev ? { ...prev, pinned: nextPinned } : prev))
    } catch (pinError) {
      setError(pinError instanceof Error ? pinError.message : 'Não foi possível fixar o tópico.')
    }
  }

  const handleDeletePost = async (post: ForumPost) => {
    if (!db) return
    if (post.author_uid !== profile.id && !canManage) return
    try {
      await deleteDoc(doc(db, 'forum_posts', post.id))
      setPosts((prev) => prev.filter((item) => item.id !== post.id))
      if (selectedPost?.id === post.id) setSelectedPost(null)
      setNotice('Tópico removido.')
    } catch (delError) {
      setError(delError instanceof Error ? delError.message : 'Não foi possível remover o tópico.')
    }
  }

  const handleSendReply = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !selectedPost) return
    const content = replyText.trim()
    if (!content) return
    setSendingReply(true)
    setError('')
    try {
      const now = new Date().toISOString()
      const payload: Omit<ForumReply, 'id'> = {
        post_id: selectedPost.id,
        content,
        author_uid: profile.id,
        author_name: profile.full_name,
        author_role: profile.account_role,
        ...(profile.photo_url ? { author_photo_url: profile.photo_url } : {}),
        author_labs: getUserLabs(profile),
        created_at: now,
      }
      const created = await addDoc(collection(db, 'forum_posts', selectedPost.id, 'replies'), payload)
      await updateDoc(doc(db, 'forum_posts', selectedPost.id), {
        reply_count: increment(1),
        last_reply_at: now,
      }).catch(() => null)

      const newReply: ForumReply = { ...payload, id: created.id }
      setReplies((prev) => [...prev, newReply])
      setReplyText('')
      setPosts((prev) => prev.map((item) => (
        item.id === selectedPost.id
          ? { ...item, reply_count: (item.reply_count ?? 0) + 1, last_reply_at: now }
          : item
      )))
      setSelectedPost((prev) => (
        prev ? { ...prev, reply_count: (prev.reply_count ?? 0) + 1, last_reply_at: now } : prev
      ))
    } catch (replyError) {
      setError(replyError instanceof Error ? replyError.message : 'Não foi possível enviar a resposta.')
    } finally {
      setSendingReply(false)
    }
  }

  const handleDeleteReply = async (reply: ForumReply) => {
    if (!db || !selectedPost) return
    if (reply.author_uid !== profile.id && !canManage) return
    try {
      await deleteDoc(doc(db, 'forum_posts', selectedPost.id, 'replies', reply.id))
      await updateDoc(doc(db, 'forum_posts', selectedPost.id), {
        reply_count: increment(-1),
      }).catch(() => null)
      setReplies((prev) => prev.filter((item) => item.id !== reply.id))
      setPosts((prev) => prev.map((item) => (
        item.id === selectedPost.id
          ? { ...item, reply_count: Math.max(0, (item.reply_count ?? 1) - 1) }
          : item
      )))
      setSelectedPost((prev) => (
        prev ? { ...prev, reply_count: Math.max(0, (prev.reply_count ?? 1) - 1) } : prev
      ))
    } catch (delError) {
      setError(delError instanceof Error ? delError.message : 'Não foi possível excluir a resposta.')
    }
  }

  if (selectedPost) {
    const liked = (selectedPost.likes ?? []).includes(profile.id)
    const canDeleteSelected = selectedPost.author_uid === profile.id || canManage
    return (
      <section className="forum-page">
        <div className="forum-detail-topbar">
          <button type="button" className="secondary-button" onClick={() => setSelectedPost(null)}>
            <ArrowLeft size={16} /> Voltar ao fórum
          </button>
          <div className="forum-detail-actions">
            {canManage && (
              <button type="button" className="secondary-button" onClick={() => { void handleTogglePin(selectedPost) }}>
                <Pin size={15} /> {selectedPost.pinned ? 'Desafixar' : 'Fixar tópico'}
              </button>
            )}
            {canDeleteSelected && (
              <button type="button" className="reject-button" onClick={() => { void handleDeletePost(selectedPost) }}>
                <Trash2 size={15} /> Excluir
              </button>
            )}
          </div>
        </div>

        {error && <div className="error-note">{error}</div>}

        <article className="forum-thread-card">
          <div className="forum-badges-row">
            {selectedPost.pinned && <span className="pill reservation-approved"><Pin size={12} /> Fixado</span>}
            <span className="forum-category-badge">{getCategoryLabel(selectedPost.category)}</span>
            {selectedPost.lab_id && selectedPost.lab_id !== 'all' ? (
              <span className="lab-badge" data-lab={selectedPost.lab_id}>{selectedPost.lab_id.toUpperCase()}</span>
            ) : (
              <span className="lab-badge">INTERLABS</span>
            )}
          </div>

          <h2 className="forum-thread-title">{selectedPost.title}</h2>

          <div className="forum-author-row">
            <UserAvatar name={selectedPost.author_name} photoUrl={selectedPost.author_photo_url} size={38} />
            <div>
              <strong>{selectedPost.author_name}</strong>
              <small className="muted" style={{ display: 'block' }}>
                {getAffiliationLabel(undefined, selectedPost.author_role)} · {formatDateTime(selectedPost.created_at)}
              </small>
            </div>
          </div>

          <div className="forum-thread-content">{selectedPost.content}</div>

          {selectedPost.tags && selectedPost.tags.length > 0 && (
            <div className="user-interest-tags" style={{ marginTop: 12 }}>
              {selectedPost.tags.map((tag) => (
                <span key={tag} className="interest-tag-chip">#{tag}</span>
              ))}
            </div>
          )}

          <div className="forum-thread-footer">
            <button
              type="button"
              className={`forum-like-btn ${liked ? 'liked' : ''}`}
              onClick={() => { void handleToggleLike(selectedPost) }}
            >
              <Heart size={15} /> {(selectedPost.likes ?? []).length}
            </button>
            <span className="forum-reply-count">
              <MessageSquare size={15} /> {replies.length} {replies.length === 1 ? 'resposta' : 'respostas'}
            </span>
          </div>
        </article>

        <section className="forum-replies-section">
          <h3>Respostas</h3>
          {loadingReplies ? (
            <div className="table-card"><div className="empty-state">Carregando respostas...</div></div>
          ) : replies.length === 0 ? (
            <Empty text="Nenhuma resposta ainda. Seja o primeiro a contribuir!" />
          ) : (
            <div className="forum-replies-list">
              {replies.map((reply) => {
                const canDeleteReply = reply.author_uid === profile.id || canManage
                return (
                  <div className="forum-reply-card" key={reply.id}>
                    <div className="forum-reply-header">
                      <div className="forum-author-row">
                        <UserAvatar name={reply.author_name} photoUrl={reply.author_photo_url} size={32} />
                        <div>
                          <strong>{reply.author_name}</strong>
                          <small className="muted" style={{ display: 'block' }}>
                            {getAffiliationLabel(undefined, reply.author_role)} · {formatDateTime(reply.created_at)}
                          </small>
                        </div>
                      </div>
                      {canDeleteReply && (
                        <button
                          type="button"
                          className="ghost-button"
                          title="Excluir resposta"
                          onClick={() => { void handleDeleteReply(reply) }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    <p className="forum-reply-body">{reply.content}</p>
                  </div>
                )
              })}
            </div>
          )}

          <form className="forum-reply-form" onSubmit={(e) => { void handleSendReply(e) }}>
            <UserAvatar name={profile.full_name} photoUrl={profile.photo_url} size={34} />
            <textarea
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              rows={2}
              maxLength={3000}
              placeholder="Escreva uma resposta para este tópico..."
              required
            />
            <button type="submit" className="primary-button" disabled={sendingReply || !replyText.trim()}>
              <Send size={15} /> {sendingReply ? 'Enviando...' : 'Responder'}
            </button>
          </form>
        </section>
      </section>
    )
  }

  return (
    <section className="forum-page">
      <div className="directory-intro">
        <span className="directory-icon"><MessagesSquare size={20} /></span>
        <div style={{ flex: 1 }}>
          <h2>Fórum Interlabs & Comunidade</h2>
          <p>Espaço aberto para discussões gerais da plataforma, dúvidas técnicas, ideias de projetos e parcerias entre laboratórios.</p>
        </div>
        <button type="button" className="primary-button" onClick={() => setCreateOpen(true)}>
          <Plus size={16} /> Novo tópico
        </button>
      </div>

      {error && <div className="error-note">{error}</div>}
      {notice && <div className="notice-banner">{notice}</div>}

      <div className="toolbar directory-toolbar">
        <label className="search">
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar tópicos, tags ou autores..."
          />
        </label>
        <select
          className="forum-lab-select"
          value={labFilter}
          onChange={(e) => setLabFilter(e.target.value)}
          aria-label="Filtrar por laboratório"
        >
          <option value="all">Todos os laboratórios (Interlabs)</option>
          {laboratories.map((lab) => (
            <option key={lab.id} value={lab.id}>{lab.code} — {lab.name}</option>
          ))}
        </select>
      </div>

      <div className="filter-pills" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className={`filter-pill ${categoryFilter === 'all' ? 'active' : ''}`}
          onClick={() => setCategoryFilter('all')}
        >
          Todos
        </button>
        {FORUM_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={`filter-pill ${categoryFilter === cat.id ? 'active' : ''}`}
            onClick={() => setCategoryFilter(cat.id)}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="table-card"><div className="empty-state">Carregando discussões do fórum...</div></div>
      ) : filteredPosts.length === 0 ? (
        <Empty text="Nenhum tópico encontrado. Crie o primeiro tópico para iniciar uma conversa!" />
      ) : (
        <div className="forum-list">
          {filteredPosts.map((post) => {
            const liked = (post.likes ?? []).includes(profile.id)
            return (
              <article className="forum-post-card" key={post.id} onClick={() => openPost(post)}>
                <div className="forum-post-main">
                  <div className="forum-badges-row">
                    {post.pinned && <span className="pill reservation-approved"><Pin size={12} /> Fixado</span>}
                    <span className="forum-category-badge">{getCategoryLabel(post.category)}</span>
                    {post.lab_id && post.lab_id !== 'all' ? (
                      <span className="lab-badge" data-lab={post.lab_id}>{post.lab_id.toUpperCase()}</span>
                    ) : (
                      <span className="lab-badge">INTERLABS</span>
                    )}
                  </div>
                  <h3>{post.title}</h3>
                  <p className="forum-post-excerpt">{post.content}</p>
                  {post.tags && post.tags.length > 0 && (
                    <div className="user-interest-tags" style={{ marginTop: 8 }}>
                      {post.tags.map((tag) => (
                        <span key={tag} className="interest-tag-chip">#{tag}</span>
                      ))}
                    </div>
                  )}
                  <div className="forum-post-meta">
                    <span className="forum-author-inline">
                      <UserAvatar name={post.author_name} photoUrl={post.author_photo_url} size={24} />
                      <strong>{post.author_name}</strong>
                    </span>
                    <span>· {formatDateTime(post.created_at)}</span>
                  </div>
                </div>
                <div className="forum-post-stats" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`forum-like-btn ${liked ? 'liked' : ''}`}
                    onClick={() => { void handleToggleLike(post) }}
                    title="Curtir tópico"
                  >
                    <Heart size={14} /> {(post.likes ?? []).length}
                  </button>
                  <button type="button" className="forum-reply-count" onClick={() => openPost(post)}>
                    <MessageSquare size={14} /> {post.reply_count ?? 0}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {createOpen && (
        <Modal title="Novo tópico no fórum" onClose={() => setCreateOpen(false)}>
          <form className="modal-form" onSubmit={(e) => { void handleCreatePost(e) }}>
            <label className="field">
              <span>Título do tópico</span>
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                minLength={3}
                maxLength={180}
                required
                placeholder="Ex.: Parceria para projeto com visão computacional"
              />
            </label>

            <div className="form-grid-2">
              <label className="field">
                <span>Categoria</span>
                <select value={newCategory} onChange={(e) => setNewCategory(e.target.value as ForumCategory)}>
                  {FORUM_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>{cat.label}</option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Escopo / Laboratório</span>
                <select value={newLabId} onChange={(e) => setNewLabId(e.target.value)}>
                  <option value="all">Interlabs / Geral da plataforma</option>
                  {laboratories.map((lab) => (
                    <option key={lab.id} value={lab.id}>{lab.code} — {lab.name}</option>
                  ))}
                </select>
              </label>
            </div>

            <label className="field">
              <span>Tags (separadas por vírgula, opcional)</span>
              <input
                value={newTags}
                onChange={(e) => setNewTags(e.target.value)}
                placeholder="Ex.: ROS2, OpenCV, Impressão 3D"
              />
            </label>

            <label className="field">
              <span>Mensagem</span>
              <textarea
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                rows={5}
                minLength={3}
                maxLength={5000}
                required
                placeholder="Descreva sua dúvida, ideia, proposta de colaboração ou assunto geral..."
              />
            </label>

            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setCreateOpen(false)}>Cancelar</button>
              <button type="submit" className="primary-button" disabled={creating}>
                {creating ? 'Publicando...' : 'Publicar tópico'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  )
}
