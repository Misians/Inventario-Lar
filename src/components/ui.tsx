import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AlertCircle, BarChart3, Check, Clock3, Cpu, Eye, EyeOff, FolderKanban, Mail, Package, Printer, ShieldAlert, Sparkles, X } from 'lucide-react'
import { createUserWithEmailAndPassword, deleteUser, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, updatePassword } from 'firebase/auth'
import { addDoc, collection, doc, getDocs, query, runTransaction, setDoc, where } from 'firebase/firestore'
import logoWordmark from '../assets/logo-nome-transparent.png'
import logoMascotLight from '../assets/logo-completa-light.png'
import labPhoto from '../assets/lab-thumb.webp'
import { auth, db, isFirebaseConfigured } from '../lib/firebase'
import { DEFAULT_LAB_RESOURCES, LABORATORIES, LAB_RESOURCES, getAffiliationLabel, getUserLabs } from '../lib/labs'
import type { AccessProfile, AffiliationType, LabId, LabPalette, LabResource, Laboratory } from '../types'
import { getInitials } from '../utils/format'

export function Login() {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [matricula, setMatricula] = useState('')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [affiliation, setAffiliation] = useState<AffiliationType>('bolsista')
  const [signupLabMode, setSignupLabMode] = useState<'existing' | 'new'>('existing')
  const [availableLabs, setAvailableLabs] = useState<Laboratory[]>(LABORATORIES)
  const [requestedLabs, setRequestedLabs] = useState<LabId[]>(['lar'])
  const [newLabCode, setNewLabCode] = useState('')
  const [newLabName, setNewLabName] = useState('')
  const [newLabFaculty, setNewLabFaculty] = useState('')
  const [newLabDescription, setNewLabDescription] = useState('')
  const [newLabPalette, setNewLabPalette] = useState<LabPalette>('ocean')
  const [newLabPartnerships, setNewLabPartnerships] = useState(true)
  const [newLabResources, setNewLabResources] = useState<LabResource[]>(DEFAULT_LAB_RESOURCES)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [message, setMessage] = useState('')
  const [messageKind, setMessageKind] = useState<'error' | 'info'>('error')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!db || mode !== 'signup') return
    let active = true
    void getDocs(query(collection(db, 'laboratories'), where('status', '==', 'approved')))
      .then((snap) => {
        if (!active || snap.empty) return
        const loaded = snap.docs.map((item) => ({ ...item.data(), id: item.id }) as Laboratory)
        const merged = [...LABORATORIES]
        loaded.forEach((lab) => {
          const idx = merged.findIndex((m) => m.id === lab.id)
          if (idx >= 0) merged[idx] = lab
          else merged.push(lab)
        })
        setAvailableLabs(merged)
      })
      .catch(() => {
        // Fallback to default laboratories
      })
    return () => { active = false }
  }, [mode])

  const toggleRequestedLab = (labId: LabId) => {
    setRequestedLabs((prev) => (
      prev.includes(labId)
        ? (prev.length > 1 ? prev.filter((item) => item !== labId) : prev)
        : [...prev, labId]
    ))
  }

  const toggleNewLabResource = (resId: LabResource) => {
    setNewLabResources((prev) => (
      prev.includes(resId)
        ? (prev.length > 1 ? prev.filter((item) => item !== resId) : prev)
        : [...prev, resId]
    ))
  }

  const requestedRole = affiliation === 'professor' ? 'professor' : 'aluno'

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setMessage('')
    setMessageKind('error')
    if (!auth || !db || !isFirebaseConfigured) {
      setMessage('Configure o Firebase. Veja FIREBASE_SETUP.md.')
      return
    }
    if (password.length < 12 || password.length > 72) {
      setMessage('A senha deve ter entre 12 e 72 caracteres.')
      return
    }

    setSubmitting(true)
    if (mode === 'signup') {
      const cleanMatricula = matricula.trim().toLowerCase()
      if (!/^[a-z0-9._-]{1,100}$/.test(cleanMatricula)) {
        setSubmitting(false)
        setMessage('A matrícula deve conter apenas letras, números, ponto, hífen ou sublinhado.')
        return
      }

      const newLabSlug = newLabCode.trim().toLowerCase().replace(/[^a-z0-9-]/g, '')
      if (signupLabMode === 'new') {
        if (!newLabSlug || !newLabName.trim() || !newLabFaculty.trim()) {
          setSubmitting(false)
          setMessage('Preencha a sigla, nome e faculdade do novo laboratório.')
          return
        }
      }
      const targetLabs = signupLabMode === 'new' ? [newLabSlug] : requestedLabs

      let user: Awaited<ReturnType<typeof createUserWithEmailAndPassword>>['user'] | null = null
      let requestCreated = false
      try {
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password)
        const newUser = credential.user
        if (!newUser.email) throw new Error('A conta Firebase não contém um endereço de e-mail.')
        user = newUser
        if (signupLabMode === 'new') {
          await setDoc(doc(db, 'laboratories', newLabSlug), {
            id: newLabSlug,
            code: newLabCode.trim().toUpperCase(),
            name: newLabName.trim(),
            faculty: newLabFaculty.trim(),
            short_description: newLabDescription.trim() || 'Laboratório de pesquisa e inovação',
            accepts_partnerships: newLabPartnerships,
            resources: newLabResources,
            palette: newLabPalette,
            owner_uid: newUser.uid,
            status: 'pending',
            created_at: new Date().toISOString(),
            created_by: newUser.uid,
          })
        }
        const requestRef = doc(collection(db, 'access_requests'), newUser.uid)
        await runTransaction(db, async (transaction) => {
          transaction.set(requestRef, {
            id: newUser.uid,
            matricula: cleanMatricula,
            full_name: fullName.trim(),
            email: newUser.email,
            account_role: requestedRole,
            affiliation,
            labs: targetLabs,
            status: 'pending',
            created_at: new Date().toISOString(),
          })
        })
        requestCreated = true
        try {
          await addDoc(collection(db, 'notifications'), {
            type: 'access_request',
            lab_id: targetLabs[0] ?? 'lar',
            title: `Novo pedido de cadastro (${getAffiliationLabel(affiliation, requestedRole)})`,
            message: signupLabMode === 'new'
              ? `${fullName.trim()} solicitou criação do lab ${newLabCode.trim().toUpperCase()} (${newLabFaculty.trim()}).`
              : `${fullName.trim()} (${newUser.email}) solicitou acesso aos laboratórios: ${targetLabs.map((id) => id.toUpperCase()).join(', ')}.`,
            actor_uid: newUser.uid,
            actor_name: fullName.trim(),
            actor_email: newUser.email,
            target_uid: null,
            target_tab: 'access',
            read_by: [],
            created_at: new Date().toISOString(),
          })
        } catch {
          // Notification write is best-effort during signup
        }
        await sendEmailVerification(newUser)
        setMessageKind('info')
        setMessage('Solicitação criada. Confirme seu e-mail e aguarde a aprovação do acesso.')
      } catch (signupError) {
        if (user && !requestCreated && auth.currentUser?.uid === user.uid && !user.emailVerified) {
          try {
            await deleteUser(user)
          } catch (cleanupError) {
            console.error('Unable to clean up incomplete Firebase signup.', cleanupError)
          }
        }
        const detail = signupError instanceof Error ? signupError.message : 'Erro inesperado.'
        setMessage(requestCreated
          ? `Sua solicitação foi salva, mas não foi possível enviar o e-mail de confirmação: ${detail} Entre na conta e use “Reenviar confirmação”.`
          : `Não foi possível solicitar acesso: ${detail}`)
      } finally {
        setSubmitting(false)
      }
      return
    }

    try {
      await signInWithEmailAndPassword(auth, email.trim(), password)
    } catch {
      setMessage('E-mail ou senha inválidos.')
    } finally {
      setSubmitting(false)
    }
  }

  const resetPassword = async () => {
    setMessage('')
    setMessageKind('error')
    if (!auth) {
      setMessage('Configure o Firebase antes de solicitar a redefinição de senha.')
      return
    }
    if (!email.trim()) {
      setMessage('Informe seu e-mail no campo acima para receber o link de redefinição.')
      return
    }
    try {
      await sendPasswordResetEmail(auth, email.trim())
      setMessageKind('info')
      setMessage('Se esse e-mail estiver cadastrado, você receberá as instruções para redefinir a senha.')
    } catch (resetError) {
      setMessage(resetError instanceof Error ? `Não foi possível enviar o link: ${resetError.message}` : 'Não foi possível enviar o link de redefinição.')
    }
  }

  return (
    <div className="login-page">
      <div className="auth-shell">
        <aside className="auth-showcase">
          <div className="auth-showcase-top">
            <span className="auth-badge"><Sparkles size={13} /> UERN · Gestão Laboratorial</span>
            <div className="auth-mascot-row">
              <img className="auth-mascot-logo" src={logoMascotLight} alt="Mascote LAR" />
              <div>
                <h2> Tecnologia e pesquisa em um só lugar.</h2>
                <p>Plataforma integrada do Laboratório de Aprendizagem Robótica para gestão de bancadas, manufatura aditiva e projetos.</p>
              </div>
            </div>
            <div className="auth-features">
              <div className="auth-feature">
                <span className="auth-feature-icon"><Cpu size={18} /></span>
                <div>
                  <strong>Inventário e Empréstimos</strong>
                  <span>Controle de kits robóticos, sensores, motores e devoluções em tempo real.</span>
                </div>
              </div>
              <div className="auth-feature">
                <span className="auth-feature-icon"><Printer size={18} /></span>
                <div>
                  <strong>Impressora 3D e Filamentos</strong>
                  <span>Agendamento supervisionado com saldo automático por bobina em gramas.</span>
                </div>
              </div>
              <div className="auth-feature">
                <span className="auth-feature-icon"><FolderKanban size={18} /></span>
                <div>
                  <strong>Projetos e Comunidade</strong>
                  <span>Equipes, orientadores, documentação técnica e relatórios periódicos.</span>
                </div>
              </div>
            </div>
          </div>
          <div className="auth-showcase-bottom">
            <div className="auth-lab-card">
              <img src={labPhoto} alt="Equipe e robôs do LAR" />
              <div>
                <strong>Laboratório de Aprendizagem Robótica</strong>
                <span>Acesso exclusivo para estudantes, professores e gestores aprovados.</span>
              </div>
            </div>
          </div>
        </aside>

        <div className="login-panel">
          <div className="login-brand">
            <img src={logoWordmark} alt="Inventário LAR" />
          </div>

          <div className="auth-mode-tabs" role="tablist" aria-label="Modo de autenticação">
            <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setMessage('') }}>Entrar na conta</button>
            <button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => { setMode('signup'); setMessage('') }}>Solicitar cadastro</button>
          </div>

          <div className="login-copy">
            <span>CONTROLE DE ATIVOS</span>
            <h1>{mode === 'signup' ? 'Solicite seu acesso ao LAR' : 'Bem-vindo de volta'}</h1>
            <p>{mode === 'signup' ? 'Preencha seus dados institucionais. Seu cadastro será revisado antes da liberação.' : 'Entre com seu e-mail institucional para acompanhar equipamentos, reservas e projetos.'}</p>
          </div>

          <form className="login-form" onSubmit={submit}>
            {mode === 'signup' && (
              <>
                <label>
                  Nome completo
                  <input value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Ex.: Camila Medeiros" autoComplete="name" maxLength={150} required />
                </label>
                <div className="login-form-row">
                  <label>
                    Matrícula
                    <input value={matricula} onChange={(event) => setMatricula(event.target.value)} placeholder="Ex.: 20251042" autoComplete="username" maxLength={100} required />
                  </label>
                  <label>
                    Atribuição
                    <select value={affiliation} onChange={(event) => setAffiliation(event.target.value as AffiliationType)}>
                      <option value="bolsista">Bolsista</option>
                      <option value="voluntario">Voluntário</option>
                      <option value="professor">Professor / Orientador</option>
                    </select>
                  </label>
                </div>
                <div className="login-labs-picker">
                  <span>Vínculo com laboratório</span>
                  <div className="lab-toggle-pills">
                    <button
                      type="button"
                      className={`lab-toggle-pill ${signupLabMode === 'existing' ? 'active' : ''}`}
                      onClick={() => setSignupLabMode('existing')}
                    >
                      Entrar em lab existente
                    </button>
                    <button
                      type="button"
                      className={`lab-toggle-pill ${signupLabMode === 'new' ? 'active' : ''}`}
                      onClick={() => setSignupLabMode('new')}
                    >
                      Montar novo laboratório
                    </button>
                  </div>
                </div>
                {signupLabMode === 'existing' ? (
                  <div className="login-labs-picker">
                    <span>Laboratórios disponíveis</span>
                    <div className="lab-toggle-pills">
                      {availableLabs.map((lab) => {
                        const active = requestedLabs.includes(lab.id)
                        return (
                          <button
                            key={lab.id}
                            type="button"
                            className={`lab-toggle-pill ${active ? 'active' : ''}`}
                            onClick={() => toggleRequestedLab(lab.id)}
                            title={lab.faculty ? `${lab.name} (${lab.faculty})` : lab.name}
                          >
                            {lab.code}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="signup-new-lab-box">
                    <div className="login-form-row">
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
                      Nome do laboratório
                      <input value={newLabName} onChange={(event) => setNewLabName(event.target.value)} placeholder="Ex.: Laboratório de IoT Aplicada" maxLength={120} required />
                    </label>
                    <label>
                      Detalhes e foco de pesquisa
                      <input value={newLabDescription} onChange={(event) => setNewLabDescription(event.target.value)} placeholder="Linhas de pesquisa, equipamentos e objetivos..." maxLength={240} />
                    </label>
                    <div className="login-form-row">
                      <label>
                        Cor do laboratório
                        <select value={newLabPalette} onChange={(event) => setNewLabPalette(event.target.value as LabPalette)}>
                          <option value="ocean">Azul</option>
                          <option value="emerald">Verde</option>
                          <option value="violet">Roxo</option>
                        </select>
                      </label>
                      <label className="reservation-finish-spool" style={{ alignSelf: 'end', paddingBottom: 8 }}>
                        <input type="checkbox" checked={newLabPartnerships} onChange={(event) => setNewLabPartnerships(event.target.checked)} />
                        Aceita parcerias
                      </label>
                    </div>
                    <div className="login-labs-picker">
                      <span>Recursos disponíveis no laboratório</span>
                      <div className="lab-toggle-pills">
                        {LAB_RESOURCES.map((res) => {
                          const active = newLabResources.includes(res.id)
                          return (
                            <button
                              key={res.id}
                              type="button"
                              className={`lab-toggle-pill ${active ? 'active' : ''}`}
                              onClick={() => toggleNewLabResource(res.id)}
                              title={res.description}
                            >
                              {res.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            <label>
              E-mail
              <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" placeholder="seu.email@uern.br" autoComplete="email" required />
            </label>

            <label>
              <span className="label-row">
                <span>Senha</span>
                {mode === 'login' && (
                  <button type="button" className="inline-link-btn" onClick={() => { void resetPassword() }}>
                    Esqueci minha senha
                  </button>
                )}
              </span>
              <span className="input-with-action">
                <input
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  type={showPassword ? 'text' : 'password'}
                  placeholder={mode === 'signup' ? 'Mínimo de 12 caracteres' : 'Digite sua senha'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  minLength={12}
                  maxLength={72}
                  required
                />
                <button
                  type="button"
                  className="password-eye-btn"
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </span>
            </label>

            {message && <div className={messageKind === 'info' ? 'login-info' : 'login-error'}>{message}</div>}

            <button className="primary-button login-button" disabled={submitting}>
              {submitting ? 'Processando...' : mode === 'signup' ? 'Enviar solicitação de acesso' : 'Entrar na plataforma'}
            </button>
          </form>

          <small className="login-hint">
            Alunos são aprovados por professores · Professores são aprovados pela administração.
          </small>
        </div>
      </div>
    </div>
  )
}

export function PasswordChangeForm({ onClose }: { onClose: () => void }) {
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setMessage('')
    if (!auth?.currentUser) {
      setMessage('Entre novamente para alterar sua senha.')
      return
    }
    if (newPassword.length < 12 || newPassword.length > 72) {
      setMessage('A nova senha deve ter entre 12 e 72 caracteres.')
      return
    }
    if (newPassword !== confirmPassword) {
      setMessage('As senhas não conferem.')
      return
    }

    setSubmitting(true)
    try {
      await updatePassword(auth.currentUser, newPassword)
      onClose()
    } catch (updateError) {
      setMessage(updateError instanceof Error ? `Não foi possível alterar a senha: ${updateError.message}` : 'Não foi possível alterar a senha.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="settings-password-form" onSubmit={submit}>
      <label>
        Nova senha
        <input value={newPassword} onChange={(event) => setNewPassword(event.target.value)} type="password" placeholder="Mínimo de 12 caracteres" autoComplete="new-password" minLength={12} maxLength={72} required />
      </label>
      <label>
        Confirme a nova senha
        <input value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} type="password" placeholder="Repita a nova senha" autoComplete="new-password" minLength={12} maxLength={72} required />
      </label>
      <small>Use entre 12 e 72 caracteres.</small>
      {message && <div className="login-error">{message}</div>}
      <button className="primary-button full" disabled={submitting}>{submitting ? 'Salvando...' : 'Salvar nova senha'}</button>
    </form>
  )
}

export function AccessRequests({
  requests,
  laboratories = LABORATORIES,
  onReview,
}: {
  requests: AccessProfile[]
  laboratories?: Laboratory[]
  onReview: (request: AccessProfile, approve: boolean, labs: LabId[]) => void
}) {
  const [selectedLabsByReq, setSelectedLabsByReq] = useState<Record<string, LabId[]>>({})

  const getLabsForRequest = (request: AccessProfile): LabId[] => (
    selectedLabsByReq[request.id] ?? getUserLabs(request)
  )

  const toggleLab = (request: AccessProfile, labId: LabId) => {
    const current = getLabsForRequest(request)
    const next = current.includes(labId)
      ? (current.length > 1 ? current.filter((item) => item !== labId) : current)
      : [...current, labId]
    setSelectedLabsByReq((prev) => ({ ...prev, [request.id]: next }))
  }

  return (
    <div className="reservation-list">
      {requests.length ? requests.map((request) => {
        const chosenLabs = getLabsForRequest(request)
        return (
          <div className="reservation-card" key={request.id}>
            <div className="avatar">{getInitials(request.full_name)}</div>
            <div className="reservation-info">
              <strong>{request.full_name}</strong>
              <div className="reservation-meta">
                <span>{getAffiliationLabel(request.affiliation, request.account_role)} · matrícula <code className="code-tag">{request.matricula}</code></span>
                <span>{request.email} · {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(new Date(request.created_at))}</span>
              </div>
              <div className="access-labs-assign">
                <small>Definir laboratórios:</small>
                <div className="lab-toggle-pills">
                  {laboratories.map((lab) => {
                    const active = chosenLabs.includes(lab.id)
                    return (
                      <button
                        key={lab.id}
                        type="button"
                        className={`lab-toggle-pill ${active ? 'active' : ''}`}
                        onClick={() => toggleLab(request, lab.id)}
                      >
                        {lab.code}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
            <span className="pill reservation-pending">Pendente</span>
            <div className="reservation-actions">
              <button className="approve-button" onClick={() => onReview(request, true, chosenLabs)}><Check size={15} /> Aprovar</button>
              <button className="reject-button" onClick={() => onReview(request, false, chosenLabs)}><X size={15} /> Recusar</button>
            </div>
          </div>
        )
      }) : <Empty text="Nenhuma solicitação de acesso pendente no momento." />}
    </div>
  )
}

export function AccessStatus({ status, message, userUid, onSignOut, onResend, onRefresh }: { status: 'unverified' | 'pending' | 'rejected' | 'missing' | 'error'; message?: string; userUid?: string; onSignOut: () => void; onResend?: () => void; onRefresh: () => void }) {
  const copy = {
    unverified: ['Confirme seu e-mail.', 'Sua conta foi criada no Firebase Authentication e a solicitação de acesso foi registrada. Use o link enviado por e-mail e depois atualize esta página. O perfil do laboratório só será criado após a aprovação.'],
    pending: ['Acesso aguardando aprovação.', 'Seu cadastro foi recebido. O professor ou administrador responsável precisa aprovar sua solicitação.'],
    rejected: ['Solicitação não aprovada.', 'Entre em contato com a administração do laboratório caso precise de ajuda.'],
    missing: ['Perfil não encontrado no Firestore.', 'Para uma conta criada manualmente, confira se existe profiles/{UID} e se status está definido como approved. O UID deve ser o mesmo da conta em Authentication.'],
    error: ['Não foi possível verificar seu cadastro.', 'O login foi aceito, mas a leitura do perfil no Firestore falhou. Confira se as regras foram publicadas no projeto Firebase correto e se o documento profiles/{UID} existe.'],
  }[status]

  const badgeTone = status === 'rejected' || status === 'error' ? 'danger' : status === 'pending' || status === 'missing' ? 'warning' : ''
  const StatusIcon = status === 'unverified' ? Mail : status === 'pending' ? Clock3 : status === 'rejected' ? ShieldAlert : AlertCircle

  return (
    <div className="login-page">
      <div className="login-panel login-panel-standalone">
        <div className="login-brand"><img src={logoWordmark} alt="Inventário LAR" /></div>
        <div className={`status-icon-badge ${badgeTone}`}><StatusIcon size={22} /></div>
        <div className="login-copy">
          <span>STATUS DO ACESSO</span>
          <h1>{copy[0]}</h1>
          <p>{copy[1]}</p>
        </div>
        {message && <div className="login-error" style={{ marginTop: 16 }}>{message}</div>}
        {userUid && (status === 'missing' || status === 'error') && (
          <div className="login-diagnostic">
            <strong>UID da conta autenticada</strong>
            <code>{userUid}</code>
            <span>Compare este valor com o ID do documento em Firestore → profiles.</span>
          </div>
        )}
        {status === 'unverified' && (
          <>
            {onResend && <button className="secondary-button login-toggle" onClick={onResend}>Reenviar confirmação</button>}
            <button className="text-button login-toggle" onClick={onRefresh}>Já confirmei meu e-mail · Atualizar</button>
          </>
        )}
        {(status === 'pending' || status === 'missing' || status === 'error') && (
          <button className="secondary-button login-toggle" onClick={onRefresh}>Verificar novamente</button>
        )}
        <button className="primary-button login-button" style={{ marginTop: 14 }} onClick={onSignOut}>Sair da conta</button>
      </div>
    </div>
  )
}

export function UernLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`uern-brand ${compact ? 'compact' : ''}`}>
      <svg viewBox="0 0 40 40" className="uern-crest" aria-hidden="true">
        <defs>
          <linearGradient id="uernGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="100%" stopColor="color-mix(in srgb, var(--accent) 70%, #06283d)" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="36" height="36" rx="10" fill="url(#uernGrad)" />
        <path
          d="M12 12v10c0 4.4 3.6 7.5 8 7.5s8-3.1 8-7.5V12h-3.6v9.8c0 2.4-1.9 4.1-4.4 4.1s-4.4-1.7-4.4-4.1V12H12z"
          fill="#ffffff"
        />
        <circle cx="20" cy="11" r="2.2" fill="#ffffff" opacity="0.88" />
      </svg>
      {!compact && (
        <div className="uern-wordmark">
          <strong>UERN</strong>
          <span>Gestão de Labs</span>
        </div>
      )}
    </div>
  )
}

export function Nav({ active, click, icon, badge, badgeTone = 'default', title, children }: { active: boolean; click: () => void; icon: ReactNode; badge?: number; badgeTone?: 'default' | 'warning' | 'danger'; title?: string; children: ReactNode }) {
  return (
    <button type="button" className={active ? 'active' : ''} onClick={click} title={title}>
      <span className="nav-icon-wrap">{icon}</span>
      <span className="nav-label">{children}</span>
      {typeof badge === 'number' && badge > 0 && (
        <span className={`nav-badge ${badgeTone === 'default' ? '' : badgeTone}`}>{badge}</span>
      )}
    </button>
  )
}

export function Stat({ icon, label, value, tone = 'blue', caption, onClick, progress }: { icon: ReactNode; label: string; value: number; tone?: 'blue' | 'green' | 'amber' | 'red'; caption?: string; onClick?: () => void; progress?: number }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      className={`stat-card ${onClick ? 'stat-card-interactive' : ''}`}
      onClick={onClick}
    >
      <div className="stat-top">
        <span className={`stat-icon ${tone}`}>{icon}</span>
        <div className="stat-body">
          <small>{label}</small>
          <strong>{value}</strong>
          {caption && <em>{caption}</em>}
        </div>
      </div>
      {typeof progress === 'number' && (
        <div className="stat-progress" aria-hidden="true">
          <span className={`stat-progress-fill ${tone}`} style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
        </div>
      )}
    </Tag>
  )
}

export function SectionHeading({ text, subtitle = 'Acompanhe o status e a disponibilidade dos itens do laboratório', onClick }: { text: string; subtitle?: string; onClick: () => void }) {
  return (
    <div className="section-heading">
      <div>
        <h2>{text}</h2>
        <p>{subtitle}</p>
      </div>
      <button className="text-button" onClick={onClick}>Ver todos →</button>
    </div>
  )
}

export function Empty({ text }: { text: string }) {
  return (
    <div className="empty-state">
      <Package size={30} />
      <p>{text}</p>
    </div>
  )
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">INVENTÁRIO LAR</p>
            <h2>{title}</h2>
          </div>
          <button type="button" className="close-button" aria-label="Fechar janela" onClick={onClose}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function ReportStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="report-stat">
      <span><BarChart3 size={18} /></span>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
      </div>
    </div>
  )
}

export function Pagination({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  if (total < 2) return null
  return (
    <div className="pagination">
      <button disabled={page === 1} onClick={() => onChange(page - 1)}>Anterior</button>
      <span>Página {page} de {total}</span>
      <button disabled={page === total} onClick={() => onChange(page + 1)}>Próxima</button>
    </div>
  )
}
