import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Camera, Check, ExternalLink, Palette, Plus, Tag, Trash2, User } from 'lucide-react'
import { doc, updateDoc } from 'firebase/firestore'
import { updateProfile } from 'firebase/auth'
import { auth, db } from '../lib/firebase'
import { getAffiliationLabel, getUserLabs } from '../lib/labs'
import type { AccessProfile, LabPalette, ProfileLinks } from '../types'
import { INTEREST_TAG_OPTIONS, PROFILE_PALETTE_GRADIENTS, UserAvatar, compressAvatarImage } from './ui'

const PROFILE_PALETTES = (Object.keys(PROFILE_PALETTE_GRADIENTS) as LabPalette[]).map((id) => ({
  id,
  ...PROFILE_PALETTE_GRADIENTS[id],
}))

function sanitizeProfileUrl(raw: string): string | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const parsed = new URL(withScheme)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString()
  } catch {
    return undefined
  }
  return undefined
}

export function ProfileSettingsCard({
  profile,
  onProfileUpdated,
}: {
  profile: AccessProfile
  onProfileUpdated: (next: AccessProfile) => void
}) {
  const [fullName, setFullName] = useState(profile.full_name)
  const [photoUrl, setPhotoUrl] = useState<string>(profile.photo_url ?? '')
  const [headline, setHeadline] = useState(profile.headline ?? '')
  const [bio, setBio] = useState(profile.bio ?? '')
  const [bannerPalette, setBannerPalette] = useState<LabPalette>(profile.banner_palette ?? 'ocean')
  const [github, setGithub] = useState(profile.links?.github ?? '')
  const [linkedin, setLinkedin] = useState(profile.links?.linkedin ?? '')
  const [lattes, setLattes] = useState(profile.links?.lattes ?? '')
  const [tags, setTags] = useState<string[]>(profile.interest_tags ?? [])
  const [customTag, setCustomTag] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const toggleTag = (tag: string) => {
    setNotice('')
    setError('')
    setTags((current) => {
      if (current.includes(tag)) return current.filter((item) => item !== tag)
      if (current.length >= 12) {
        setError('Você pode escolher até 12 áreas de interesse.')
        return current
      }
      return [...current, tag]
    })
  }

  const addCustomTag = () => {
    const cleaned = customTag.trim()
    if (!cleaned) return
    if (cleaned.length > 40) {
      setError('A tag deve ter no máximo 40 caracteres.')
      return
    }
    if (tags.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
      setCustomTag('')
      return
    }
    if (tags.length >= 12) {
      setError('Você pode escolher até 12 áreas de interesse.')
      return
    }
    setError('')
    setNotice('')
    setTags((current) => [...current, cleaned])
    setCustomTag('')
  }

  const handlePhotoChange = async (file: File | undefined) => {
    if (!file) return
    setUploadingPhoto(true)
    setError('')
    setNotice('')
    try {
      const compressed = await compressAvatarImage(file)
      setPhotoUrl(compressed)
    } catch (imgError) {
      setError(imgError instanceof Error ? imgError.message : 'Não foi possível carregar a foto.')
    } finally {
      setUploadingPhoto(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db) return
    const trimmedName = fullName.trim()
    if (trimmedName.length < 2 || trimmedName.length > 150) {
      setError('Informe um nome completo entre 2 e 150 caracteres.')
      return
    }
    const cleanLinks: ProfileLinks = {}
    const gh = sanitizeProfileUrl(github)
    const li = sanitizeProfileUrl(linkedin)
    const lt = sanitizeProfileUrl(lattes)
    if (github.trim() && !gh) return setError('URL do GitHub inválida.')
    if (linkedin.trim() && !li) return setError('URL do LinkedIn inválida.')
    if (lattes.trim() && !lt) return setError('URL do Lattes inválida.')
    if (gh) cleanLinks.github = gh
    if (li) cleanLinks.linkedin = li
    if (lt) cleanLinks.lattes = lt

    setSaving(true)
    setError('')
    setNotice('')
    try {
      const trimmedHeadline = headline.trim()
      const trimmedBio = bio.trim()
      const payload = {
        full_name: trimmedName,
        photo_url: photoUrl || null,
        headline: trimmedHeadline || null,
        bio: trimmedBio || null,
        banner_palette: bannerPalette,
        links: Object.keys(cleanLinks).length > 0 ? cleanLinks : null,
        interest_tags: tags,
      }
      await Promise.all([
        updateDoc(doc(db, 'profiles', profile.id), payload),
        updateDoc(doc(db, 'public_profiles', profile.id), payload),
      ])
      if (auth?.currentUser) {
        await updateProfile(auth.currentUser, { displayName: trimmedName }).catch(() => null)
      }
      onProfileUpdated({
        ...profile,
        full_name: trimmedName,
        photo_url: photoUrl || undefined,
        headline: trimmedHeadline || undefined,
        bio: trimmedBio || undefined,
        banner_palette: bannerPalette,
        links: Object.keys(cleanLinks).length > 0 ? cleanLinks : undefined,
        interest_tags: tags,
      })
      setNotice('Perfil pessoal atualizado com sucesso!')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível salvar o perfil.')
    } finally {
      setSaving(false)
    }
  }

  const accent = PROFILE_PALETTE_GRADIENTS[bannerPalette] ?? PROFILE_PALETTE_GRADIENTS.ocean
  const previewLinks: [string, string][] = [
    ['GitHub', sanitizeProfileUrl(github) ?? ''],
    ['LinkedIn', sanitizeProfileUrl(linkedin) ?? ''],
    ['Lattes', sanitizeProfileUrl(lattes) ?? ''],
  ].filter(([, url]) => Boolean(url)) as [string, string][]

  return (
    <section className="settings-card" style={{ gridColumn: '1 / -1' }}>
      <div className="settings-heading">
        <span className="settings-icon"><User size={19} /></span>
        <div>
          <h2>Meu perfil pessoal</h2>
          <p>Personalize sua capa, foto, nome, bio, áreas de interesse e links visíveis para toda a comunidade.</p>
        </div>
      </div>

      {/* Live preview card */}
      <div className="profile-preview-card">
        <div
          className="profile-preview-banner"
          style={{ background: `linear-gradient(135deg, ${accent.from}, ${accent.to})` }}
        />
        <div className="profile-preview-body">
          <div className="profile-preview-top">
            <UserAvatar name={fullName || profile.full_name} photoUrl={photoUrl || null} size={76} className="profile-preview-avatar" />
            <div className="profile-preview-identity">
              <strong>{fullName.trim() || profile.full_name}</strong>
              <span>{headline.trim() || getAffiliationLabel(profile.affiliation, profile.account_role)}</span>
              <div className="profile-preview-labs">
                {getUserLabs(profile).map((labId) => (
                  <span key={labId} className="lab-badge" data-lab={labId}>{labId.toUpperCase()}</span>
                ))}
              </div>
            </div>
          </div>

          {bio.trim() && <p className="profile-preview-bio">{bio.trim()}</p>}

          {tags.length > 0 && (
            <div className="user-interest-tags" style={{ marginTop: 10 }}>
              {tags.map((tag) => (
                <span key={tag} className="interest-tag-chip">{tag}</span>
              ))}
            </div>
          )}

          {previewLinks.length > 0 && (
            <div className="profile-preview-links">
              {previewLinks.map(([label, url]) => (
                <a key={label} href={url} target="_blank" rel="noopener noreferrer" className="profile-link-pill">
                  <ExternalLink size={12} /> {label}
                </a>
              ))}
            </div>
          )}
        </div>
      </div>

      <form className="profile-editor-form" onSubmit={(e) => { void handleSave(e) }}>
        <div className="settings-group">
          <span className="settings-group-label"><Palette size={14} style={{ verticalAlign: -2, marginRight: 5 }} />Cor da capa do perfil</span>
          <div className="choice-pills">
            {PROFILE_PALETTES.map((pal) => (
                <button
                  key={pal.id}
                  type="button"
                  className={`choice-pill ${bannerPalette === pal.id ? 'active' : ''}`}
                  onClick={() => { setBannerPalette(pal.id); setNotice(''); setError('') }}
                >
                  <span className="accent-dot" style={{ background: `linear-gradient(135deg, ${pal.from}, ${pal.to})` }} />
                  {pal.label}
                </button>
              ))}
          </div>
        </div>

        <div className="profile-avatar-row">
          <UserAvatar name={fullName || profile.full_name} photoUrl={photoUrl || null} size={64} />
          <div className="profile-avatar-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => { void handlePhotoChange(e.target.files?.[0]) }}
            />
            <button
              type="button"
              className="secondary-button"
              disabled={uploadingPhoto}
              onClick={() => fileInputRef.current?.click()}
            >
              <Camera size={15} /> {uploadingPhoto ? 'Processando...' : photoUrl ? 'Trocar foto' : 'Adicionar foto'}
            </button>
            {photoUrl && (
              <button
                type="button"
                className="ghost-button"
                onClick={() => { setPhotoUrl(''); setNotice(''); setError('') }}
              >
                <Trash2 size={15} /> Remover foto
              </button>
            )}
            <small className="muted">Imagem redimensionada automaticamente (JPG/PNG/WebP).</small>
          </div>
        </div>

        <div className="form-grid-2">
          <label className="field">
            <span>Nome de exibição</span>
            <input
              value={fullName}
              onChange={(e) => { setFullName(e.target.value); setNotice(''); setError('') }}
              minLength={2}
              maxLength={150}
              required
              placeholder="Seu nome completo"
            />
          </label>

          <label className="field">
            <span>Título / Formação</span>
            <input
              value={headline}
              onChange={(e) => { setHeadline(e.target.value); setNotice(''); setError('') }}
              maxLength={120}
              placeholder="Ex.: Graduando em Ciência da Computação · Bolsista"
            />
          </label>
        </div>

        <label className="field">
          <span>Sobre mim (Bio)</span>
          <textarea
            value={bio}
            onChange={(e) => { setBio(e.target.value); setNotice(''); setError('') }}
            rows={3}
            maxLength={500}
            placeholder="Conte um pouco sobre você, suas pesquisas, projetos ou o que você gosta de desenvolver nos laboratórios..."
          />
          <small className="muted" style={{ textAlign: 'right' }}>{bio.length}/500</small>
        </label>

        <div className="settings-group">
          <span className="settings-group-label"><Tag size={14} style={{ verticalAlign: -2, marginRight: 5 }} />Áreas de interesse ({tags.length}/12)</span>
          <div className="interest-tags-picker">
            {INTEREST_TAG_OPTIONS.map((tag) => {
              const active = tags.includes(tag)
              return (
                <button
                  key={tag}
                  type="button"
                  className={`lab-toggle-pill ${active ? 'active' : ''}`}
                  onClick={() => toggleTag(tag)}
                >
                  {active && <Check size={12} />} {tag}
                </button>
              )
            })}
            {tags
              .filter((tag) => !(INTEREST_TAG_OPTIONS as readonly string[]).includes(tag))
              .map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className="lab-toggle-pill active"
                  onClick={() => toggleTag(tag)}
                  title="Remover tag personalizada"
                >
                  <Check size={12} /> {tag} ×
                </button>
              ))}
          </div>

          <div className="custom-tag-row">
            <input
              value={customTag}
              onChange={(e) => setCustomTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addCustomTag()
                }
              }}
              maxLength={40}
              placeholder="Adicionar outra área (ex.: ROS2, FPGA, Bioengenharia)..."
            />
            <button type="button" className="secondary-button" onClick={addCustomTag}>
              <Plus size={15} /> Adicionar
            </button>
          </div>
        </div>

        <div className="profile-links-grid">
          <label className="field">
            <span>GitHub (opcional)</span>
            <input
              value={github}
              onChange={(e) => { setGithub(e.target.value); setNotice(''); setError('') }}
              placeholder="https://github.com/seu-usuario"
            />
          </label>
          <label className="field">
            <span>LinkedIn (opcional)</span>
            <input
              value={linkedin}
              onChange={(e) => { setLinkedin(e.target.value); setNotice(''); setError('') }}
              placeholder="https://linkedin.com/in/seu-perfil"
            />
          </label>
          <label className="field">
            <span>Currículo Lattes (opcional)</span>
            <input
              value={lattes}
              onChange={(e) => { setLattes(e.target.value); setNotice(''); setError('') }}
              placeholder="https://lattes.cnpq.br/..."
            />
          </label>
        </div>

        {error && <div className="error-note">{error}</div>}
        {notice && <div className="notice-banner">{notice}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="primary-button" disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar perfil pessoal'}
          </button>
        </div>
      </form>
    </section>
  )
}
