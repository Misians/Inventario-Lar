import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { onAuthStateChanged, reload, sendEmailVerification, signOut } from 'firebase/auth'
import { addDoc, arrayUnion, collection, doc, getDoc, getDocs, orderBy, query, runTransaction, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore'
import { Accessibility, AlertCircle, ArrowDownToLine, BarChart3, Bell, CalendarDays, Check, ChevronDown, ClipboardList, Download, FileText, FolderKanban, Globe, Lightbulb, LogOut, Mail, Megaphone, Menu, Monitor, Moon, Package, PanelLeftClose, PanelLeftOpen, Plus, Printer, Scissors, Search, Settings, Settings2, ShieldCheck, Sun, UserRoundCheck, Users, X } from 'lucide-react'
import naoRobotImg from './assets/nao-robot.png'
import { auth, db, isFirebaseConfigured } from './lib/firebase'
import { generateEquipmentCode, generateUnitCodes, getEquipmentUnitCodes } from './lib/codes'
import { LABORATORIES, LAB_RESOURCES, ensureDefaultLaboratories, getAffiliationLabel, getItemLabId, getLabInfo, getLabResources, getPaletteAccent, getUserLabs, hasLabAccess } from './lib/labs'
import type { AccessProfile, AppNotification, Equipment, FilamentStock, LabId, LabJoinRequest, LabPalette, LabResource, Laboratory, Loan, Reservation, ReservationFilamentItem, Role, Tab, UiPreferences } from './types'
import { EquipmentTable } from './components/EquipmentTable'
import { AccessRequests, AccessStatus, Login, Modal, Nav, PasswordChangeForm, SectionHeading, Stat, UernLogo } from './components/ui'
import { getInitials } from './utils/format'
import { HistoryPage } from './pages/HistoryPage'
import { LabProfilePage } from './pages/LabProfilePage'
import { LaserCncPage } from './pages/LaserCncPage'
import { NetworkPage } from './pages/NetworkPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { PaperPrinterPage } from './pages/PaperPrinterPage'
import { PrinterPage } from './pages/PrinterPage'
import { ReportsPage } from './pages/ReportsPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { UsersPage } from './pages/UsersPage'
import { WorkstationsPage } from './pages/WorkstationsPage'
import { exportCsv, exportPdf } from './utils/reports'

const DEFAULT_EQUIPMENT_CATEGORIES = [
  'Microcontroladores e Placas',
  'Sensores e Módulos',
  'Atuadores e Motores',
  'Robótica Móvel e Chassis',
  'IoT e Conectividade',
  'Eletrônica e Prototipagem',
  'Instrumentação e Bancada',
  'Tecnologias Assistivas',
  'Comunicação Alternativa e Acessibilidade',
  'Manufatura Aditiva e 3D',
  'Visão Computacional e Câmeras',
  'Energia e Baterias',
  'Ferramentas e Mecânica',
]

import './App.css'
import './blue.css'
import './modern.css'
import './settings.css'
import './redesign.css'

function App() {
  const [profile, setProfile] = useState<AccessProfile | null>(null)
  const [accessRequest, setAccessRequest] = useState<AccessProfile | null>(null)
  const [user, setUser] = useState<NonNullable<typeof auth>['currentUser']>(null)
  const [authReady, setAuthReady] = useState(() => !auth || !isFirebaseConfigured)
  const [authError, setAuthError] = useState('')

  const syncAccount = useCallback(async (currentUser: NonNullable<typeof auth>['currentUser']) => {
    const firestore = db
    if (!currentUser || !firestore) {
      setUser(null)
      setProfile(null)
      setAccessRequest(null)
      setAuthError('')
      setAuthReady(true)
      return
    }

    setUser(currentUser)
    setAuthReady(false)
    setAuthError('')
    let stage = 'atualizando a sessão do Firebase Authentication'
    try {
      await reload(currentUser)
      await currentUser.getIdToken(true)

      stage = `lendo profiles/${currentUser.uid}`
      const profileRef = doc(firestore, 'profiles', currentUser.uid)
      const profileSnapshot = await getDoc(profileRef)
      if (profileSnapshot.exists()) {
        const currentProfile = { ...profileSnapshot.data(), id: profileSnapshot.id } as AccessProfile
        setProfile(currentProfile)
        setAccessRequest(null)
        if (!currentUser.emailVerified) {
          return
        }
        const publicProfileRef = doc(firestore, 'public_profiles', currentUser.uid)
        try {
          stage = `sincronizando public_profiles/${currentUser.uid}`
          await runTransaction(firestore, async (transaction) => {
            const publicProfileSnapshot = await transaction.get(publicProfileRef)
            if (!publicProfileSnapshot.exists()) {
              transaction.set(publicProfileRef, {
                id: currentUser.uid,
                full_name: currentProfile.full_name,
                matricula: currentProfile.matricula,
                email: currentProfile.email,
                account_role: currentProfile.account_role,
                status: 'approved',
              })
            } else if (publicProfileSnapshot.data().email !== currentProfile.email) {
              transaction.update(publicProfileRef, { email: currentProfile.email })
            }
          })
        } catch (directoryError) {
          setAuthError(directoryError instanceof Error
            ? `Sua conta foi reconhecida, mas não foi possível sincronizar o perfil do diretório: ${directoryError.message}`
            : 'Sua conta foi reconhecida, mas não foi possível sincronizar o perfil do diretório.')
        }
        return
      }

      stage = `lendo access_requests/${currentUser.uid}`
      const requestRef = doc(firestore, 'access_requests', currentUser.uid)
      const requestSnapshot = await getDoc(requestRef)
      if (!requestSnapshot.exists()) {
        setProfile(null)
        setAccessRequest(null)
        return
      }
      const request = { ...requestSnapshot.data(), id: requestSnapshot.id } as AccessProfile
      setAccessRequest(request)

      if ((request.status === 'approved' || (request.status === 'pending' && Array.isArray(request.labs) && request.labs.length === 0)) && currentUser.emailVerified) {
        const isInitialUnlinked = request.status === 'pending'
        const matriculaRef = doc(firestore, 'matriculas', request.matricula)
        const newProfile: AccessProfile = {
          id: currentUser.uid,
          matricula: request.matricula,
          full_name: request.full_name,
          email: request.email,
          account_role: isInitialUnlinked ? 'aluno' : request.account_role,
          affiliation: request.affiliation ?? (request.account_role === 'professor' ? 'professor' : 'bolsista'),
          requested_affiliation: request.requested_affiliation ?? request.affiliation,
          labs: isInitialUnlinked ? [] : getUserLabs(request),
          status: 'approved',
          created_at: request.created_at,
        }
        stage = `criando profiles/${currentUser.uid}`
        if (isInitialUnlinked) {
          await setDoc(profileRef, newProfile)
        } else {
          await runTransaction(firestore, async (transaction) => {
            const [currentRequest, matriculaSnapshot] = await Promise.all([
              transaction.get(requestRef),
              transaction.get(matriculaRef),
            ])
            if (!currentRequest.exists() || currentRequest.data().status !== 'approved'
              || !matriculaSnapshot.exists() || matriculaSnapshot.data().uid !== currentUser.uid) {
              throw new Error('A solicitação aprovada ou a matrícula não corresponde à conta.')
            }
            transaction.set(profileRef, newProfile)
          })
        }
        setProfile(newProfile)
        setAccessRequest(null)
        try {
          stage = `sincronizando public_profiles/${currentUser.uid}`
          await runTransaction(firestore, async (transaction) => {
            const publicProfileRef = doc(firestore, 'public_profiles', currentUser.uid)
            const publicProfileSnapshot = await transaction.get(publicProfileRef)
            if (!publicProfileSnapshot.exists()) {
              transaction.set(publicProfileRef, {
                id: currentUser.uid,
                full_name: newProfile.full_name,
                matricula: newProfile.matricula,
                email: newProfile.email,
                account_role: newProfile.account_role,
                affiliation: newProfile.affiliation ?? (newProfile.account_role === 'professor' ? 'professor' : 'bolsista'),
                labs: newProfile.labs ?? [],
                status: 'approved',
              })
            }
          })
        } catch (directoryError) {
          setAuthError(directoryError instanceof Error
            ? `Sua conta foi aprovada, mas não foi possível sincronizar o perfil do diretório: ${directoryError.message}`
            : 'Sua conta foi aprovada, mas não foi possível sincronizar o perfil do diretório.')
        }
      } else {
        setProfile(null)
      }
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error
        ? ` (${String(error.code)})`
        : ''
      const detail = error instanceof Error ? error.message : 'Erro inesperado.'
      setAuthError(`Etapa: ${stage}. Projeto Firebase: ${firestore.app.options.projectId}. UID: ${currentUser.uid}.${code} ${detail}`)
      setProfile(null)
      setAccessRequest(null)
    } finally {
      setAuthReady(true)
    }
  }, [])

  useEffect(() => {
    if (!auth || !isFirebaseConfigured) return
    return onAuthStateChanged(auth, (currentUser) => { void syncAccount(currentUser) })
  }, [syncAccount])

  const handleSignOut = async () => {
    if (!auth) return
    try {
      await signOut(auth)
      setProfile(null)
      setAccessRequest(null)
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Não foi possível sair da conta.')
    }
  }

  const resendVerification = async () => {
    if (!user) return
    try {
      await sendEmailVerification(user)
      setAuthError('E-mail de confirmação enviado novamente.')
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Não foi possível reenviar o e-mail.')
    }
  }

  if (!isFirebaseConfigured || !auth || !db) return <Login />
  if (!authReady) return <div className="login-page"><div className="login-panel login-panel-standalone"><p style={{ margin: 0, textAlign: 'center', fontWeight: 600 }}>Verificando sessão...</p></div></div>
  if (authError && !user) return <div className="login-page"><div className="login-panel login-panel-standalone"><p className="login-error">{authError}</p><Login /></div></div>
  if (!user) return <Login />

  if (!user.emailVerified) return <AccessStatus status="unverified" message={authError} onSignOut={() => { void handleSignOut() }} onResend={() => { void resendVerification() }} onRefresh={() => { void syncAccount(user) }} />
  if (authError && !profile) return <AccessStatus status="error" message={authError} userUid={user.uid} onSignOut={() => { void handleSignOut() }} onRefresh={() => { void syncAccount(user) }} />
  if (!profile) {
    const status = accessRequest?.status === 'pending' ? 'pending' : accessRequest?.status === 'rejected' ? 'rejected' : 'missing'
    return <AccessStatus status={status} userUid={user.uid} onSignOut={() => { void handleSignOut() }} onResend={() => { void resendVerification() }} onRefresh={() => { void syncAccount(user) }} />
  }
  if (profile.status !== 'approved') return <AccessStatus status="pending" userUid={user.uid} onSignOut={() => { void handleSignOut() }} onResend={() => { void resendVerification() }} onRefresh={() => { void syncAccount(user) }} />
  return <InventoryDashboard profile={profile} onSignOut={() => { void handleSignOut() }} initialError={authError} />
}

function InventoryDashboard({ profile, onSignOut, initialError = '' }: { profile: AccessProfile; onSignOut: () => void; initialError?: string }) {
  const role: Role = profile.account_role
  const canManage = role === 'professor' || role === 'administrador'
  const [equipment, setEquipment] = useState<Equipment[]>([])
  const [loans, setLoans] = useState<Loan[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [filamentStock, setFilamentStock] = useState<FilamentStock[]>([])
  const [teachers, setTeachers] = useState<AccessProfile[]>([])
  const [accessRequests, setAccessRequests] = useState<AccessProfile[]>([])
  const [joinRequests, setJoinRequests] = useState<LabJoinRequest[]>([])
  const [myJoinRequests, setMyJoinRequests] = useState<LabJoinRequest[]>([])
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [laboratories, setLaboratories] = useState<Laboratory[]>(LABORATORIES)
  const userLabs = useMemo(() => (role === 'administrador' ? laboratories.map((lab) => lab.id) : getUserLabs(profile)), [profile, role, laboratories])
  const hasAnyLab = userLabs.length > 0
  const [activeLab, setActiveLab] = useState<LabId>(() => userLabs[0] ?? 'lar')
  const [pendingLabSwitch, setPendingLabSwitch] = useState<LabId | null>(null)
  const [labMenuOpen, setLabMenuOpen] = useState(false)
  const labMenuRef = useRef<HTMLDivElement | null>(null)
  const [tab, setTab] = useState<Tab>('network')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('lar-sidebar-collapsed') === '1'
    } catch {
      return false
    }
  })
  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem('lar-sidebar-collapsed', next ? '1' : '0')
      } catch {
        // ignore storage errors
      }
      return next
    })
  }
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [overviewCategory, setOverviewCategory] = useState<string>('all')
  const [modal, setModal] = useState<'equipment' | 'loan' | 'return' | 'reservation' | null>(null)
  const [selected, setSelected] = useState<Equipment | null>(null)
  const [equipmentCategoryChoice, setEquipmentCategoryChoice] = useState('')
  const [customEquipmentCategory, setCustomEquipmentCategory] = useState('')
  const [equipmentQuantity, setEquipmentQuantity] = useState(1)
  const [selectedUnitCodes, setSelectedUnitCodes] = useState<string[]>([])
  const [selectedReturnMap, setSelectedReturnMap] = useState<Record<string, string[]>>({})
  const [filamentMode, setFilamentMode] = useState<'none' | 'stock' | 'out_of_stock'>('none')
  const [reservationFilaments, setReservationFilaments] = useState<Array<{ stockId: string; grams: string; finishSpool: boolean }>>([
    { stockId: '', grams: '', finishSpool: false },
  ])
  const [error, setError] = useState(initialError)
  const [notice, setNotice] = useState('')
  const [passwordChangeOpen, setPasswordChangeOpen] = useState(false)
  const [preferences, setPreferences] = useState<UiPreferences>(() => {
    try {
      const saved = localStorage.getItem(`lar-ui-preferences:${profile.id}`)
      if (saved) {
        const parsed: unknown = JSON.parse(saved)
        if (typeof parsed === 'object' && parsed !== null
          && 'theme' in parsed && (parsed.theme === 'light' || parsed.theme === 'dark')
          && 'accent' in parsed && (parsed.accent === 'blue' || parsed.accent === 'green' || parsed.accent === 'purple')
          && 'density' in parsed && (parsed.density === 'comfortable' || parsed.density === 'compact')) {
          return parsed as UiPreferences
        }
      }
    } catch (preferenceError) {
      console.error('Unable to load saved interface preferences.', preferenceError)
    }
    return { theme: 'light', accent: 'blue', density: 'comfortable' }
  })

  useEffect(() => {
    if (userLabs.length > 0 && !userLabs.includes(activeLab)) {
      setActiveLab(userLabs[0])
    }
  }, [userLabs, activeLab])

  useEffect(() => {
    if (!labMenuOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (labMenuRef.current && !labMenuRef.current.contains(event.target as Node)) {
        setLabMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLabMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [labMenuOpen])

  const loadData = useCallback(async () => {
    if (!db) return
    try {
      await ensureDefaultLaboratories(db).catch(() => null)
      const [labsSnapshot, myJoinsSnapshot] = await Promise.all([
        getDocs(collection(db, 'laboratories')).catch(() => null),
        getDocs(query(collection(db, 'lab_join_requests'), where('uid', '==', profile.id))).catch(() => null),
      ])

      if (labsSnapshot && !labsSnapshot.empty) {
        const loadedLabs = labsSnapshot.docs
          .map((item) => ({ ...item.data(), id: item.id }) as Laboratory)
          .filter((lab) => lab.status !== 'pending' || role === 'administrador' || userLabs.includes(lab.id))
        const mergedLabs = [...LABORATORIES]
        loadedLabs.forEach((lab) => {
          const idx = mergedLabs.findIndex((m) => m.id === lab.id)
          if (idx >= 0) mergedLabs[idx] = lab
          else mergedLabs.push(lab)
        })
        setLaboratories(mergedLabs)
      }
      setMyJoinRequests(myJoinsSnapshot?.docs.map((item) => ({ ...item.data(), id: item.id }) as LabJoinRequest) || [])

      if (!hasAnyLab) {
        setEquipment([])
        setLoans([])
        setReservations([])
        setFilamentStock([])
        setAccessRequests([])
        setJoinRequests([])
        setNotifications([])
        setError('')
        return
      }

      const equipmentQuery = query(collection(db, 'equipment'), where('lab_id', '==', activeLab))
      const loansQuery = role === 'aluno'
        ? query(collection(db, 'loans'), where('borrower_id', '==', profile.id), where('lab_id', '==', activeLab))
        : query(collection(db, 'loans'), where('lab_id', '==', activeLab))
      const reservationsQuery = role === 'aluno'
        ? query(collection(db, 'printer_reservations'), where('user_id', '==', profile.id), where('lab_id', '==', activeLab))
        : query(collection(db, 'printer_reservations'), where('lab_id', '==', activeLab))
      const filamentQuery = query(collection(db, 'filament_stock'), where('lab_id', '==', activeLab))
      const notificationsQuery = query(collection(db, 'notifications'), where('lab_id', '==', activeLab))

      const [equipmentSnapshot, loansSnapshot, reservationsSnapshot, filamentSnapshot, teachersSnapshot, requestsSnapshot, pendingJoinsSnapshot, notificationsSnapshot] = await Promise.all([
        getDocs(equipmentQuery),
        getDocs(loansQuery),
        getDocs(reservationsQuery),
        getDocs(filamentQuery),
        getDocs(query(collection(db, 'profiles'), where('account_role', '==', 'professor'), where('status', '==', 'approved'), orderBy('full_name'))),
        canManage
          ? getDocs(query(
            collection(db, 'access_requests'),
            where('account_role', '==', role === 'professor' ? 'aluno' : 'professor'),
            where('status', '==', 'pending'),
            orderBy('created_at'),
          ))
          : Promise.resolve(null),
        canManage
          ? getDocs(query(collection(db, 'lab_join_requests'), where('status', '==', 'pending'))).catch(() => null)
          : Promise.resolve(null),
        canManage
          ? getDocs(notificationsQuery).catch(() => null)
          : Promise.resolve(null),
      ])

      const byDateDesc = (a?: string, b?: string) => new Date(b ?? 0).getTime() - new Date(a ?? 0).getTime()
      const byDateAsc = (a?: string, b?: string) => new Date(a ?? 0).getTime() - new Date(b ?? 0).getTime()

      setEquipment(
        equipmentSnapshot.docs
          .map((item) => ({ ...item.data(), id: item.id }) as Equipment)
          .sort((a, b) => byDateDesc(a.created_at, b.created_at)),
      )
      setLoans(
        loansSnapshot.docs
          .map((item) => ({ ...item.data(), id: item.id }) as Loan)
          .sort((a, b) => byDateDesc(a.taken_at, b.taken_at)),
      )
      setReservations(
        reservationsSnapshot.docs
          .map((item) => ({ ...item.data(), id: item.id }) as Reservation)
          .sort((a, b) => byDateAsc(a.reservation_date, b.reservation_date)),
      )
      setFilamentStock(
        filamentSnapshot.docs
          .map((item) => ({ ...item.data(), id: item.id }) as FilamentStock)
          .sort((a, b) => a.filament_type.localeCompare(b.filament_type, 'pt-BR')),
      )
      setTeachers(teachersSnapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as AccessProfile))
      setAccessRequests(requestsSnapshot?.docs.map((item) => ({ ...item.data(), id: item.id }) as AccessProfile) || [])
      setJoinRequests(pendingJoinsSnapshot?.docs.map((item) => ({ ...item.data(), id: item.id }) as LabJoinRequest) || [])
      setNotifications(
        (notificationsSnapshot?.docs.map((item) => ({ ...item.data(), id: item.id }) as AppNotification) || [])
          .sort((a, b) => byDateDesc(a.created_at, b.created_at)),
      )
      setError('')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar os dados.')
    }
  }, [activeLab, canManage, hasAnyLab, profile.id, role, userLabs])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadData() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData])

  const scopedEquipment = equipment
  const scopedLoans = loans
  const scopedReservations = reservations
  const scopedFilamentStock = filamentStock
  const scopedNotifications = notifications
  const scopedAccessRequests = useMemo(
    () => (role === 'administrador'
      ? accessRequests
      : accessRequests.filter((req) => getUserLabs(req).includes(activeLab))),
    [accessRequests, activeLab, role],
  )
  const scopedJoinRequests = useMemo(
    () => (role === 'administrador'
      ? joinRequests
      : joinRequests.filter((req) => req.lab_id === activeLab)),
    [joinRequests, activeLab, role],
  )
  const unreadNotificationsCount = useMemo(
    () => scopedNotifications.filter((item) => !item.read_by?.includes(profile.id)).length,
    [scopedNotifications, profile.id],
  )

  const categories = useMemo(
    () => Array.from(new Set(scopedEquipment.map((item) => item.category).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [scopedEquipment],
  )

  const availableEquipmentCategories = useMemo(
    () => Array.from(new Set([...DEFAULT_EQUIPMENT_CATEGORIES, ...categories])).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [categories],
  )

  const resolvedNewCategory = (equipmentCategoryChoice === '__other__' ? customEquipmentCategory : equipmentCategoryChoice).trim()
  const previewEquipmentCode = useMemo(
    () => (resolvedNewCategory ? generateEquipmentCode(resolvedNewCategory, equipment.map((item) => item.code)) : ''),
    [resolvedNewCategory, equipment],
  )
  const previewUnitCodes = useMemo(
    () => (previewEquipmentCode ? generateUnitCodes(previewEquipmentCode, equipmentQuantity) : []),
    [previewEquipmentCode, equipmentQuantity],
  )

  const filtered = useMemo(
    () => scopedEquipment.filter((item) => {
      const matchesCategory = categoryFilter === 'all' || item.category === categoryFilter
      const matchesText = `${item.name} ${item.code} ${item.category} ${item.location}`.toLowerCase().includes(search.toLowerCase())
      return matchesCategory && matchesText
    }),
    [scopedEquipment, search, categoryFilter],
  )

  const available = scopedEquipment.reduce((sum, item) => sum + item.quantity_available, 0)
  const borrowed = scopedEquipment.reduce((sum, item) => sum + item.quantity_total - item.quantity_available, 0)
  const totalUnits = available + borrowed
  const availabilityPct = totalUnits > 0 ? Math.round((available / totalUnits) * 100) : 100
  const overdue = scopedLoans.filter((loan) => !loan.returned_at && new Date(loan.expected_return_at) < new Date()).length
  const pendingReservationsCount = scopedReservations.filter((item) => item.status === 'pending').length

  const activeLoansList = useMemo(
    () => scopedLoans
      .filter((loan) => !loan.returned_at)
      .slice()
      .sort((a, b) => new Date(a.expected_return_at).getTime() - new Date(b.expected_return_at).getTime()),
    [scopedLoans],
  )

  const categoryBreakdown = useMemo(() => {
    const counts = new Map<string, { total: number; available: number }>()
    for (const item of scopedEquipment) {
      const cat = item.category || 'Outros'
      const prev = counts.get(cat) ?? { total: 0, available: 0 }
      counts.set(cat, {
        total: prev.total + item.quantity_total,
        available: prev.available + item.quantity_available,
      })
    }
    return Array.from(counts.entries())
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5)
  }, [scopedEquipment])

  const totalFilamentGrams = useMemo(
    () => scopedFilamentStock.reduce((sum, item) => sum + item.quantity_grams, 0),
    [scopedFilamentStock],
  )

  const overviewEquipment = useMemo(
    () => (overviewCategory === 'all' ? scopedEquipment : scopedEquipment.filter((item) => item.category === overviewCategory)).slice(0, 6),
    [scopedEquipment, overviewCategory],
  )

  const formatDate = (value?: string | null) => value
    ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value))
    : '—'

  const closeModal = () => {
    setModal(null)
    setSelected(null)
    setEquipmentCategoryChoice('')
    setCustomEquipmentCategory('')
    setEquipmentQuantity(1)
    setSelectedUnitCodes([])
    setSelectedReturnMap({})
    setFilamentMode('none')
    setReservationFilaments([{ stockId: '', grams: '', finishSpool: false }])
  }
  const openLoan = (item: Equipment) => {
    if (!hasLabAccess(profile, item.lab_id)) {
      const lab = getLabInfo(item.lab_id)
      setError(`Este equipamento pertence ao ${lab.code}. Apenas membros desse laboratório podem retirá-lo.`)
      return
    }
    const { available: availableUnits } = getEquipmentUnitCodes(item)
    setSelected(item)
    setSelectedUnitCodes(availableUnits.slice(0, 1))
    setModal('loan')
  }
  const canBorrowEquipment = (item: Equipment) => hasLabAccess(profile, item.lab_id)
  const activeLoan = (item: Equipment) => loans.some((loan) => loan.equipment_id === item.id && !loan.returned_at)

  const openReservationModal = () => {
    setFilamentMode('none')
    setReservationFilaments([{ stockId: '', grams: '', finishSpool: false }])
    setModal('reservation')
  }

  const updatePreferences = (next: UiPreferences) => {
    try {
      localStorage.setItem(`lar-ui-preferences:${profile.id}`, JSON.stringify(next))
      setPreferences(next)
    } catch (preferenceError) {
      setError(preferenceError instanceof Error
        ? `Não foi possível salvar as preferências neste navegador: ${preferenceError.message}`
        : 'Não foi possível salvar as preferências neste navegador.')
    }
  }

  const selectTab = (next: Tab) => {
    setTab(next)
    setMobileNavOpen(false)
  }

  const addEquipment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !canManage) return setError('Apenas professores e administradores podem cadastrar equipamentos.')
    const form = new FormData(event.currentTarget)
    const quantity = Math.max(1, Number(form.get('quantity_total') ?? equipmentQuantity))
    const labId = String(form.get('lab_id') || activeLab) as LabId
    const category = (equipmentCategoryChoice === '__other__' ? customEquipmentCategory : equipmentCategoryChoice).trim()
    if (!category) return setError('Selecione ou informe uma categoria para o equipamento.')
    const code = generateEquipmentCode(category, equipment.map((item) => item.code))
    const unitCodes = generateUnitCodes(code, quantity)
    const ref = doc(db, 'equipment', code.toLowerCase())
    try {
      await runTransaction(db, async (transaction) => {
        if ((await transaction.get(ref)).exists()) throw new Error('Já existe um equipamento com esse código.')
        transaction.set(ref, {
          lab_id: labId,
          name: String(form.get('name')).trim(),
          code,
          category,
          location: String(form.get('location')).trim(),
          status: 'available',
          quantity_total: quantity,
          quantity_available: quantity,
          unit_codes: unitCodes,
          available_unit_codes: unitCodes,
          created_at: new Date().toISOString(),
        })
      })
      setNotice(`Equipamento cadastrado (${code}) com ${unitCodes.length} ${unitCodes.length === 1 ? 'unidade codificada' : 'unidades codificadas'}.`)
      await loadData()
      closeModal()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível cadastrar o equipamento.')
    }
  }

  const toggleUnitCodeSelection = (unitCode: string) => {
    setSelectedUnitCodes((prev) => (
      prev.includes(unitCode)
        ? prev.filter((code) => code !== unitCode)
        : [...prev, unitCode]
    ))
  }

  const createLoan = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !selected) return
    if (!hasLabAccess(profile, selected.lab_id)) {
      const lab = getLabInfo(selected.lab_id)
      return setError(`Apenas integrantes do laboratório ${lab.code} podem retirar este equipamento.`)
    }
    const form = new FormData(event.currentTarget)
    const { available: availableUnits } = getEquipmentUnitCodes(selected)
    const chosenUnits = canManage
      ? selectedUnitCodes
      : (selectedUnitCodes.length > 0 ? selectedUnitCodes : availableUnits.slice(0, Number(form.get('quantity') ?? 1)))
    if (chosenUnits.length === 0) {
      return setError('Selecione pelo menos um código de unidade para registrar a retirada.')
    }
    const quantity = chosenUnits.length
    const expectedReturnAt = new Date(`${form.get('expected_return_at')}T23:59:00`).toISOString()
    const itemLabId = getItemLabId(selected.lab_id)
    const equipmentRef = doc(db, 'equipment', selected.id)
    const loanRef = doc(collection(db, 'loans'))
    try {
      await runTransaction(db, async (transaction) => {
        const currentEquipment = await transaction.get(equipmentRef)
        if (!currentEquipment.exists() || currentEquipment.data().quantity_available < quantity) {
          throw new Error('Quantidade maior que o estoque disponível.')
        }
        const eqData = currentEquipment.data() as Equipment
        const { available: liveAvailable } = getEquipmentUnitCodes({ ...eqData, id: currentEquipment.id })
        const chosenSet = new Set(chosenUnits)
        if (chosenUnits.some((code) => !liveAvailable.includes(code))) {
          throw new Error('Um ou mais códigos selecionados já foram retirados. Atualize e tente novamente.')
        }
        const nextAvailableUnits = liveAvailable.filter((code) => !chosenSet.has(code))
        const remaining = eqData.quantity_available - quantity
        transaction.update(equipmentRef, {
          quantity_available: remaining,
          available_unit_codes: nextAvailableUnits,
          status: remaining === 0 ? 'borrowed' : 'available',
          last_loan_id: loanRef.id,
          last_loan_action: 'borrow',
        })
        transaction.set(loanRef, {
          id: loanRef.id,
          lab_id: itemLabId,
          equipment_id: selected.id,
          borrower_id: profile.id,
          person_name: profile.full_name,
          taken_at: new Date().toISOString(),
          expected_return_at: expectedReturnAt,
          returned_at: null,
          quantity,
          unit_codes: chosenUnits,
        })
      })
      try {
        await addDoc(collection(db, 'notifications'), {
          type: 'loan_created',
          lab_id: itemLabId,
          title: `${profile.full_name} retirou ${selected.name}`,
          message: `${quantity} un. (${chosenUnits.join(', ')}) · devolução prevista até ${formatDate(expectedReturnAt)}.`,
          actor_uid: profile.id,
          actor_name: profile.full_name,
          actor_email: profile.email,
          target_uid: null,
          target_tab: 'history',
          read_by: [],
          created_at: new Date().toISOString(),
        })
      } catch {
        // Notification write is best-effort
      }
      setNotice(`Retirada registrada (${chosenUnits.join(', ')}).`)
      await loadData()
      closeModal()
    } catch (loanError) {
      setError(loanError instanceof Error ? loanError.message : 'Não foi possível registrar a retirada.')
    }
  }

  const getLoanUnitCodes = (item: Equipment, loan: Loan): string[] => {
    if (loan.unit_codes && loan.unit_codes.length > 0) return loan.unit_codes
    return Array.from({ length: loan.quantity }, (_, idx) => `${item.code}-UN${idx + 1}`)
  }

  const openReturnModal = (item: Equipment) => {
    const activeLoans = loans.filter((entry) => entry.equipment_id === item.id && !entry.returned_at)
    if (activeLoans.length === 0) {
      setError('Não há retirada ativa para este equipamento.')
      return
    }
    const initialMap: Record<string, string[]> = {}
    activeLoans.forEach((loan, idx) => {
      initialMap[loan.id] = idx === 0 ? getLoanUnitCodes(item, loan) : []
    })
    setSelected(item)
    setSelectedReturnMap(initialMap)
    setModal('return')
  }

  const toggleReturnUnit = (loanId: string, unitCode: string) => {
    setSelectedReturnMap((prev) => {
      const current = prev[loanId] ?? []
      const next = current.includes(unitCode)
        ? current.filter((code) => code !== unitCode)
        : [...current, unitCode]
      return { ...prev, [loanId]: next }
    })
  }

  const confirmReturn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !selected) return
    const entries = Object.entries(selectedReturnMap).filter(([, units]) => units.length > 0)
    if (entries.length === 0) {
      return setError('Selecione pelo menos uma unidade para registrar a devolução.')
    }
    const equipmentRef = doc(db, 'equipment', selected.id)
    const nowIso = new Date().toISOString()
    try {
      const returnedLabels: string[] = []
      for (const [loanId, selectedUnits] of entries) {
        const loanRef = doc(db, 'loans', loanId)
        await runTransaction(db, async (transaction) => {
          const [currentLoan, currentEquipment] = await Promise.all([transaction.get(loanRef), transaction.get(equipmentRef)])
          if (!currentLoan.exists() || !currentEquipment.exists() || currentLoan.data().returned_at) {
            throw new Error('Uma das retiradas selecionadas já foi devolvida.')
          }
          const eqData = currentEquipment.data() as Equipment
          const loanData = currentLoan.data() as Loan
          const loanUnits = getLoanUnitCodes({ ...eqData, id: currentEquipment.id }, { ...loanData, id: currentLoan.id })
          const validSelected = selectedUnits.filter((code) => loanUnits.includes(code))
          if (validSelected.length === 0) return

          const remainingUnits = loanUnits.filter((code) => !validSelected.includes(code))
          const { all: allUnits, available: liveAvailable } = getEquipmentUnitCodes({ ...eqData, id: currentEquipment.id })
          const restoredUnitSet = new Set([...liveAvailable, ...validSelected])
          const nextAvailableUnits = allUnits.filter((code) => restoredUnitSet.has(code))
          const restoredQty = Math.min(eqData.quantity_total, eqData.quantity_available + validSelected.length)

          if (remainingUnits.length === 0) {
            transaction.update(loanRef, { returned_at: nowIso })
          } else {
            const historyRef = doc(collection(db!, 'loans'))
            transaction.set(historyRef, {
              id: historyRef.id,
              lab_id: getItemLabId(loanData.lab_id ?? eqData.lab_id),
              equipment_id: currentEquipment.id,
              borrower_id: loanData.borrower_id,
              person_name: loanData.person_name,
              taken_at: loanData.taken_at,
              expected_return_at: loanData.expected_return_at,
              returned_at: nowIso,
              quantity: validSelected.length,
              unit_codes: validSelected,
            })
            transaction.update(loanRef, {
              quantity: remainingUnits.length,
              unit_codes: remainingUnits,
            })
          }

          transaction.update(equipmentRef, {
            quantity_available: restoredQty,
            available_unit_codes: nextAvailableUnits,
            status: 'available',
            last_loan_id: loanId,
            last_loan_action: 'return',
          })
          returnedLabels.push(...validSelected)
        })
      }
      setNotice(`Devolução registrada no histórico (${returnedLabels.join(', ')}).`)
      await loadData()
      closeModal()
    } catch (returnError) {
      setError(returnError instanceof Error ? returnError.message : 'Não foi possível registrar a devolução.')
    }
  }

  const decideReservation = async (reservation: Reservation, status: 'approved' | 'rejected') => {
    const firestore = db
    if (!firestore || !canManage) return setError('Apenas professores e administradores podem decidir reservas.')
    try {
      const reservationRef = doc(firestore, 'printer_reservations', reservation.id)
      await runTransaction(firestore, async (transaction) => {
        const currentReservation = await transaction.get(reservationRef)
        if (!currentReservation.exists() || currentReservation.data().status !== 'pending') {
          throw new Error('Essa reserva já foi analisada.')
        }

        const current = currentReservation.data() as Reservation
        if (status === 'approved') {
          if (Array.isArray(current.filaments) && current.filaments.length > 0) {
            const stockRefs = current.filaments.map((item) => doc(firestore, 'filament_stock', item.filament_stock_id))
            const stockSnapshots = await Promise.all(stockRefs.map((ref) => transaction.get(ref)))
            current.filaments.forEach((item, index) => {
              const snap = stockSnapshots[index]
              if (!snap.exists()) throw new Error(`O filamento ${item.filament_type} (${item.filament_color}) não existe mais no estoque.`)
              const availableGrams = snap.data().quantity_grams
              if (availableGrams < item.requested_grams || (item.finish_spool && availableGrams <= 0)) {
                throw new Error(`Estoque insuficiente para ${item.filament_type} (${item.filament_color}). Ajuste o consumo ou reabasteça.`)
              }
            })
            current.filaments.forEach((item, index) => {
              const availableGrams = stockSnapshots[index].data()!.quantity_grams
              transaction.update(stockRefs[index], {
                quantity_grams: item.finish_spool ? 0 : availableGrams - item.requested_grams,
                updated_at: new Date().toISOString(),
                updated_by: profile.id,
              })
            })
          } else if (typeof current.filament_stock_id === 'string') {
            const stockRef = doc(firestore, 'filament_stock', current.filament_stock_id)
            const stockSnapshot = await transaction.get(stockRef)
            if (!stockSnapshot.exists()) throw new Error('O filamento associado à reserva não existe mais no estoque.')
            const availableGrams = stockSnapshot.data().quantity_grams
            const requestedGrams = current.filament_requested_grams
            if (availableGrams < requestedGrams || (current.filament_finish_spool && availableGrams <= 0)) {
              throw new Error('Estoque insuficiente para aprovar esta reserva. Ajuste o consumo ou reabasteça o filamento.')
            }
            transaction.update(stockRef, {
              quantity_grams: current.filament_finish_spool ? 0 : availableGrams - requestedGrams,
              updated_at: new Date().toISOString(),
              updated_by: profile.id,
            })
          }
        }

        transaction.update(reservationRef, { status })
      })
      setNotice(status === 'approved' ? 'Reserva aprovada e consumo de filamento registrado no estoque.' : 'Reserva recusada; o estoque de filamento não foi alterado.')
      await loadData()
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Não foi possível atualizar a reserva.')
    }
  }

  const createReservation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const firestore = db
    if (!firestore) return
    const form = new FormData(event.currentTarget)
    const teacher = teachers.find((item) => item.id === String(form.get('teacher_id')))
    if (!teacher) return setError('Selecione um professor aprovado.')
    const reportsOutOfStock = filamentMode === 'out_of_stock'
    const selectedEntries = filamentMode === 'stock' ? reservationFilaments : []
    if (filamentMode === 'stock') {
      if (selectedEntries.length === 0) return setError('Adicione pelo menos um filamento ou selecione que não usará filamento.')
      const seenIds = new Set<string>()
      for (const entry of selectedEntries) {
        if (!entry.stockId) return setError('Selecione a bobina em todas as linhas de filamento.')
        if (seenIds.has(entry.stockId)) return setError('Não repita a mesma bobina na reserva; some o consumo estimado.')
        seenIds.add(entry.stockId)
        const filament = filamentStock.find((item) => item.id === entry.stockId)
        if (!filament) return setError('Selecione um filamento disponível no estoque.')
        const grams = entry.finishSpool ? 0 : Number(entry.grams)
        if (!entry.finishSpool && (!Number.isSafeInteger(grams) || grams < 1)) {
          return setError(`Informe o consumo em gramas para ${filament.filament_type} (${filament.color}).`)
        }
        if (!entry.finishSpool && grams > filament.quantity_grams) {
          return setError(`O consumo informado para ${filament.filament_type} (${filament.color}) é maior que o disponível.`)
        }
      }
    }

    const ref = doc(collection(firestore, 'printer_reservations'))
    const reservationLabId: LabId = activeLab
    const reservationDate = String(form.get('reservation_date'))
    const startTime = String(form.get('start_time'))
    const endTime = String(form.get('end_time'))
    try {
      await runTransaction(firestore, async (transaction) => {
        const stockRefs = selectedEntries.map((entry) => doc(firestore, 'filament_stock', entry.stockId))
        const stockSnapshots = await Promise.all(stockRefs.map((sRef) => transaction.get(sRef)))
        const filamentsPayload: ReservationFilamentItem[] = selectedEntries.map((entry, idx) => {
          const snap = stockSnapshots[idx]
          const grams = entry.finishSpool ? 0 : Number(entry.grams)
          if (!snap.exists() || snap.data().quantity_grams < (entry.finishSpool ? 1 : grams)) {
            throw new Error('O estoque mudou ou não é suficiente. Atualize a tela e tente novamente.')
          }
          const sData = snap.data()
          return {
            filament_stock_id: entry.stockId,
            filament_type: String(sData.filament_type),
            filament_color: String(sData.color),
            filament_brand: String(sData.brand),
            requested_grams: grams,
            finish_spool: entry.finishSpool,
          }
        })
        const first = filamentsPayload[0] ?? null
        transaction.set(ref, {
          id: ref.id,
          lab_id: reservationLabId,
          user_id: profile.id,
          student_name: profile.full_name,
          student_email: profile.email,
          teacher_id: teacher.id,
          teacher_name: teacher.full_name,
          teacher_email: teacher.email,
          reservation_date: reservationDate,
          start_time: startTime,
          end_time: endTime,
          purpose: String(form.get('purpose')).trim(),
          filaments: filamentsPayload,
          filament_stock_id: first?.filament_stock_id ?? null,
          filament_type: first?.filament_type ?? null,
          filament_color: first?.filament_color ?? null,
          filament_brand: first?.filament_brand ?? null,
          filament_requested_grams: first?.requested_grams ?? 0,
          filament_finish_spool: first?.finish_spool ?? false,
          filament_out_of_stock: reportsOutOfStock,
          status: 'pending',
          created_at: new Date().toISOString(),
        })
      })
      try {
        await addDoc(collection(firestore, 'notifications'), {
          type: 'printer_reservation',
          lab_id: reservationLabId,
          title: `${profile.full_name} solicitou a Impressora 3D`,
          message: `Data: ${reservationDate} (${startTime}–${endTime}) · Orientador: ${teacher.full_name}.`,
          actor_uid: profile.id,
          actor_name: profile.full_name,
          actor_email: profile.email,
          target_uid: teacher.id,
          target_tab: 'printer',
          read_by: [],
          created_at: new Date().toISOString(),
        })
      } catch {
        // Notification write is best-effort
      }
      setNotice('Reserva registrada. O estoque só será descontado quando o professor aprovar.')
      await loadData()
      closeModal()
    } catch (reservationError) {
      setError(reservationError instanceof Error ? reservationError.message : 'Não foi possível registrar a reserva.')
    }
  }

  const addFilamentStock = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !canManage) return
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const quantity = Number(form.get('quantity_grams'))
    if (!Number.isSafeInteger(quantity) || quantity < 0) return setError('Informe uma quantidade inteira de gramas igual ou maior que zero.')
    const stockRef = doc(collection(db, 'filament_stock'))
    const stockLabId: LabId = activeLab
    try {
      await setDoc(stockRef, {
        lab_id: stockLabId,
        filament_type: String(form.get('filament_type')).trim(),
        color: String(form.get('color')).trim(),
        brand: String(form.get('brand')).trim(),
        quantity_grams: quantity,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        updated_by: profile.id,
      })
      setNotice(quantity === 0 ? 'Filamento cadastrado como esgotado.' : 'Filamento adicionado ao estoque.')
      await loadData()
      formElement.reset()
    } catch (stockError) {
      setError(stockError instanceof Error ? stockError.message : 'Não foi possível cadastrar o filamento.')
    }
  }

  const adjustFilamentStock = async (stock: FilamentStock, quantity: number) => {
    if (!db || !canManage) return
    if (!Number.isSafeInteger(quantity) || quantity < 0) return setError('Informe uma quantidade inteira de gramas igual ou maior que zero.')
    try {
      await updateDoc(doc(db, 'filament_stock', stock.id), {
        quantity_grams: quantity,
        updated_at: new Date().toISOString(),
        updated_by: profile.id,
      })
      setNotice(quantity === 0 ? `${stock.filament_type} ${stock.color} marcado como esgotado.` : 'Estoque de filamento atualizado.')
      await loadData()
    } catch (stockError) {
      setError(stockError instanceof Error ? stockError.message : 'Não foi possível atualizar o estoque de filamento.')
    }
  }

  const reviewAccessRequest = async (request: AccessProfile, approve: boolean, assignedLabs: LabId[]) => {
    if (!db || !canManage) return
    const requestRef = doc(db, 'access_requests', request.id)
    const matriculaRef = doc(db, 'matriculas', request.matricula)
    const finalLabs = assignedLabs.length > 0 ? assignedLabs : ['lar']
    try {
      await runTransaction(db, async (transaction) => {
        const currentRequest = await transaction.get(requestRef)
        if (!currentRequest.exists() || currentRequest.data().status !== 'pending') {
          throw new Error('A solicitação já foi analisada.')
        }
        if (approve) {
          const existingMatricula = await transaction.get(matriculaRef)
          if (existingMatricula.exists()) throw new Error('Essa matrícula já está vinculada a outra conta.')
          transaction.set(matriculaRef, { uid: request.id })
        }
        transaction.update(requestRef, {
          status: approve ? 'approved' : 'rejected',
          labs: finalLabs,
          reviewed_by: profile.id,
          reviewed_at: new Date().toISOString(),
        })
      })
      if (approve) {
        await Promise.all(
          finalLabs.map(async (labId) => {
            const labSnap = await getDoc(doc(db!, 'laboratories', labId))
            if (labSnap.exists() && labSnap.data().status === 'pending') {
              await updateDoc(doc(db!, 'laboratories', labId), { status: 'approved' })
            }
          }),
        ).catch(() => null)
      }
      setNotice(`${getAffiliationLabel(request.affiliation, request.account_role)} ${approve ? `aprovado (${finalLabs.map((id) => id.toUpperCase()).join(', ')})` : 'recusado'}.`)
      await loadData()
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Não foi possível analisar a solicitação.')
    }
  }

  const reviewJoinRequest = async (joinReq: LabJoinRequest, approve: boolean) => {
    if (!db || !canManage) return
    try {
      await updateDoc(doc(db, 'lab_join_requests', joinReq.id), {
        status: approve ? 'approved' : 'rejected',
        reviewed_by: profile.id,
        reviewed_at: new Date().toISOString(),
      })
      if (approve) {
        const targetProfileSnap = await getDoc(doc(db, 'profiles', joinReq.uid))
        const existingLabs = targetProfileSnap.exists() ? getUserLabs(targetProfileSnap.data() as AccessProfile) : []
        const nextLabs = Array.from(new Set([...existingLabs, joinReq.lab_id]))
        await Promise.all([
          updateDoc(doc(db, 'profiles', joinReq.uid), { labs: nextLabs }),
          updateDoc(doc(db, 'public_profiles', joinReq.uid), { labs: nextLabs }),
        ])
        if (joinReq.creates_lab) {
          await updateDoc(doc(db, 'laboratories', joinReq.lab_id), { status: 'approved' }).catch(() => null)
        }
      }
      setNotice(`Vínculo de ${joinReq.full_name} ao ${joinReq.lab_id.toUpperCase()} ${approve ? 'aprovado' : 'recusado'}.`)
      await loadData()
    } catch (joinReviewError) {
      setError(joinReviewError instanceof Error ? joinReviewError.message : 'Não foi possível analisar o vínculo.')
    }
  }

  const markNotificationRead = async (notification: AppNotification) => {
    if (!db) return
    try {
      await updateDoc(doc(db, 'notifications', notification.id), {
        read_by: arrayUnion(profile.id),
      })
      setNotifications((prev) => prev.map((item) => (
        item.id === notification.id
          ? { ...item, read_by: [...(item.read_by ?? []), profile.id] }
          : item
      )))
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : 'Não foi possível atualizar a notificação.')
    }
  }

  const markAllNotificationsRead = async () => {
    const firestore = db
    if (!firestore) return
    const unread = scopedNotifications.filter((item) => !item.read_by?.includes(profile.id))
    if (unread.length === 0) return
    try {
      const batch = writeBatch(firestore)
      unread.forEach((item) => {
        batch.update(doc(firestore, 'notifications', item.id), { read_by: arrayUnion(profile.id) })
      })
      await batch.commit()
      setNotifications((prev) => prev.map((item) => (
        unread.some((u) => u.id === item.id)
          ? { ...item, read_by: [...(item.read_by ?? []), profile.id] }
          : item
      )))
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : 'Não foi possível marcar as notificações como lidas.')
    }
  }

  const saveLabSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!db || !canManage) return
    const form = new FormData(event.currentTarget)
    const faculty = String(form.get('faculty') ?? '').trim()
    const shortDescription = String(form.get('short_description') ?? '').trim()
    const acceptsPartnerships = form.get('accepts_partnerships') === 'on'
    const partnershipNotes = String(form.get('partnership_notes') ?? '').trim()
    const palette = String(form.get('palette') || activeLabInfo.palette) as LabPalette
    const selectedResources = form.getAll('resources').map((item) => String(item)) as LabResource[]
    const resources: LabResource[] = selectedResources.length > 0 ? selectedResources : activeResources
    try {
      await setDoc(
        doc(db, 'laboratories', activeLabInfo.id),
        {
          ...activeLabInfo,
          faculty,
          short_description: shortDescription || activeLabInfo.short_description,
          accepts_partnerships: acceptsPartnerships,
          partnership_notes: partnershipNotes,
          resources,
          palette,
          status: activeLabInfo.status ?? 'approved',
        },
        { merge: true },
      )
      setNotice(`Informações de ${activeLabInfo.code} atualizadas.`)
      await loadData()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível salvar as configurações do laboratório.')
    }
  }

  const activeLabInfo = getLabInfo(activeLab, laboratories)
  const activeResources = useMemo(() => getLabResources(activeLabInfo), [activeLabInfo])
  const hasEquipmentLoans = activeResources.includes('equipment_loans')
  const hasPrinter3d = activeResources.includes('printer_3d')
  const hasPaperPrinter = activeResources.includes('paper_printer')
  const hasWorkstations = activeResources.includes('workstations')
  const hasLaserCnc = activeResources.includes('laser_cnc')
  const hasProjects = activeResources.includes('projects')
  const extraLabResources = useMemo(
    () => LAB_RESOURCES.filter((item) => (
      (item.id === 'paper_printer' || item.id === 'workstations' || item.id === 'laser_cnc')
      && activeResources.includes(item.id)
    )),
    [activeResources],
  )

  const titles: Record<Tab, { title: string; subtitle: string }> = {
    network: { title: 'Rede de laboratórios', subtitle: 'Explore laboratórios da sua instituição e de outras faculdades, projetos em destaque e parcerias.' },
    overview: { title: 'Visão geral', subtitle: `Resumo em tempo real de equipamentos, empréstimos e atividades (${activeLabInfo.code}).` },
    lab_profile: { title: `Perfil do ${activeLabInfo.code}`, subtitle: 'Página social do laboratório: notícias, editais, convocações, projetos e personalização.' },
    equipment: { title: 'Equipamentos', subtitle: 'Consulte o catálogo, laboratório responsável e registre movimentações.' },
    history: { title: 'Histórico de movimentações', subtitle: 'Rastreabilidade completa de retiradas, previsões e devoluções.' },
    printer: { title: 'Impressora 3D', subtitle: 'Agendamento supervisionado e gestão de saldo das bobinas de filamento.' },
    paper_printer: { title: 'Impressora de Papel', subtitle: 'Marque utilizações, páginas e acompanhe as impressões do laboratório.' },
    workstations: { title: 'Computadores e Bancadas', subtitle: 'Estações de trabalho e atribuição fixa de estudantes por computador.' },
    laser: { title: 'Corte a Laser / CNC', subtitle: 'Programação de horários de corte, materiais e aprovação de uso.' },
    reports: { title: 'Relatórios e gráficos', subtitle: 'Indicadores consolidados e exportação de dados em CSV ou PDF.' },
    access: { title: 'Solicitações de acesso', subtitle: 'Defina os laboratórios de cada integrante e aprove cadastros pendentes.' },
    notifications: { title: 'Notificações', subtitle: 'Alertas de retiradas, reservas da impressora 3D e novos cadastros.' },
    settings: { title: 'Configurações', subtitle: 'Personalize aparência, densidade visual e credenciais da sua conta.' },
    users: { title: 'Comunidade dos Labs', subtitle: 'Diretório de alunos, professores e administradores aprovados por laboratório.' },
    projects: { title: 'Projetos', subtitle: 'Frentes de pesquisa por laboratório, líderes, membros filiados e documentação.' },
  }

  const roleLabel = getAffiliationLabel(profile.affiliation, role)
  const effectiveAccent = getPaletteAccent(activeLabInfo.palette, activeLabInfo.id)

  return (
    <div className="app-shell" data-theme={preferences.theme} data-accent={effectiveAccent} data-density={preferences.density}>
      <header className="mobile-topbar">
        <div className="mobile-topbar-brand">
          <button type="button" className="mobile-menu-btn" aria-label="Abrir menu" onClick={() => setMobileNavOpen(true)}>
            <Menu size={20} />
          </button>
          <UernLogo />
        </div>
        <div className="mobile-topbar-actions">
          <button
            type="button"
            className="icon-toggle-btn"
            aria-label="Alternar tema"
            onClick={() => updatePreferences({ ...preferences, theme: preferences.theme === 'dark' ? 'light' : 'dark' })}
          >
            {preferences.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button type="button" className="signout-button" onClick={onSignOut}><LogOut size={14} /> Sair</button>
        </div>
      </header>

      <div className={`sidebar-backdrop ${mobileNavOpen ? 'open' : ''}`} onClick={() => setMobileNavOpen(false)} />

      <aside className={`sidebar ${mobileNavOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}>
        <div className="brand">
          <UernLogo compact={sidebarCollapsed} />
          <button
            type="button"
            className="sidebar-collapse-btn"
            aria-label={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
            title={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
            onClick={toggleSidebarCollapsed}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
          <button type="button" className="sidebar-close-mobile" aria-label="Fechar menu" onClick={() => setMobileNavOpen(false)}>
            <X size={18} />
          </button>
        </div>

        <nav>
          <span className="nav-section-label">Rede</span>
          <Nav active={tab === 'network'} click={() => selectTab('network')} icon={<Globe size={18} />} title="Rede de Labs">Rede de Labs</Nav>

          {hasAnyLab && (
            <>
              <span className="nav-section-label">Operação</span>
              <Nav active={tab === 'overview'} click={() => selectTab('overview')} icon={<ClipboardList size={18} />} title="Visão geral">Visão geral</Nav>
              <Nav active={tab === 'lab_profile'} click={() => selectTab('lab_profile')} icon={<Megaphone size={18} />} title="Perfil do Lab">Perfil do Lab</Nav>
              {hasEquipmentLoans && (
                <>
                  <Nav active={tab === 'equipment'} click={() => selectTab('equipment')} icon={<Package size={18} />} title="Equipamentos">Equipamentos</Nav>
                  <Nav active={tab === 'history'} click={() => selectTab('history')} icon={<ArrowDownToLine size={18} />} badge={overdue} badgeTone="danger" title="Histórico">Histórico</Nav>
                </>
              )}
              {hasPrinter3d && (
                <Nav active={tab === 'printer'} click={() => selectTab('printer')} icon={<Printer size={18} />} badge={canManage ? pendingReservationsCount : 0} badgeTone="warning" title="Impressora 3D">Impressora 3D</Nav>
              )}
              {hasPaperPrinter && (
                <Nav active={tab === 'paper_printer'} click={() => selectTab('paper_printer')} icon={<FileText size={18} />} title="Impressora de Papel">Impressora de Papel</Nav>
              )}
              {hasWorkstations && (
                <Nav active={tab === 'workstations'} click={() => selectTab('workstations')} icon={<Monitor size={18} />} title="Computadores e Bancadas">Computadores</Nav>
              )}
              {hasLaserCnc && (
                <Nav active={tab === 'laser'} click={() => selectTab('laser')} icon={<Scissors size={18} />} title="Corte a Laser / CNC">Corte a Laser / CNC</Nav>
              )}

              <span className="nav-section-label">Pesquisa & Gestão</span>
              {hasProjects && (
                <Nav active={tab === 'projects'} click={() => selectTab('projects')} icon={<FolderKanban size={18} />} title="Projetos">Projetos</Nav>
              )}
              <Nav active={tab === 'users'} click={() => selectTab('users')} icon={<Users size={18} />} title="Usuários">Usuários</Nav>
              <Nav active={tab === 'reports'} click={() => selectTab('reports')} icon={<BarChart3 size={18} />} title="Relatórios">Relatórios</Nav>
              {canManage && (
                <Nav active={tab === 'access'} click={() => selectTab('access')} icon={<UserRoundCheck size={18} />} badge={scopedAccessRequests.length + scopedJoinRequests.length} title="Aprovar acessos">
                  Aprovar acessos
                </Nav>
              )}
            </>
          )}
        </nav>

        <div className="sidebar-bottom">
          <div className="status-dot" title="Conectado ao Firebase"><span /> <span className="status-dot-text">Conectado ao Firebase</span></div>
          <button type="button" className="user-card" onClick={() => selectTab('settings')} title={`${profile.full_name} · ${roleLabel}`}>
            <div className="avatar">{getInitials(profile.full_name)}</div>
            <div className="user-card-info">
              <strong>{profile.full_name}</strong>
              <small>{roleLabel}</small>
            </div>
            <Settings2 size={16} className="user-card-gear" />
          </button>
        </div>
      </aside>

      <main className="main-content">
        <nav className="top-navbar" aria-label="Barra superior">
          <div className="top-navbar-left">
            {hasAnyLab ? (
              <div className="lab-dropdown" ref={labMenuRef}>
                <button
                  type="button"
                  className="lab-dropdown-trigger"
                  aria-expanded={labMenuOpen}
                  aria-haspopup="listbox"
                  onClick={() => setLabMenuOpen((open) => !open)}
                >
                  <span className="lab-dot" data-lab={activeLab} />
                  <span className="lab-dropdown-code">{activeLabInfo.code}</span>
                  <span className="lab-dropdown-name">{activeLabInfo.name}</span>
                  <ChevronDown size={15} className={`lab-dropdown-chevron ${labMenuOpen ? 'open' : ''}`} />
                </button>

                {labMenuOpen && (
                  <div className="lab-dropdown-menu" role="listbox" aria-label="Laboratórios vinculados">
                    <div className="lab-dropdown-header">Seus laboratórios</div>
                    {userLabs.map((labId) => {
                      const lab = getLabInfo(labId, laboratories)
                      const isCurrent = activeLab === lab.id
                      return (
                        <button
                          key={lab.id}
                          type="button"
                          role="option"
                          aria-selected={isCurrent}
                          className={`lab-dropdown-item ${isCurrent ? 'active' : ''}`}
                          onClick={() => {
                            setLabMenuOpen(false)
                            if (!isCurrent) {
                              setPendingLabSwitch(lab.id)
                            }
                          }}
                        >
                          <span className="lab-dot" data-lab={lab.id} />
                          <div className="lab-dropdown-item-text">
                            <strong>{lab.code}</strong>
                            <small>{lab.name}</small>
                          </div>
                          {isCurrent && <Check size={15} className="lab-dropdown-check" />}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            ) : (
              <span className="session-pill">Sem laboratório vinculado</span>
            )}
          </div>

          <div className="top-navbar-right">
            <label className="quick-jump-search" title="Buscar equipamento e ir para o catálogo">
              <Search size={14} />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  if (tab !== 'equipment' && event.target.value.trim()) setTab('equipment')
                }}
                placeholder="Busca rápida no catálogo..."
              />
            </label>

            {canManage && (
              <button
                type="button"
                className={`top-nav-btn ${tab === 'notifications' ? 'active' : ''}`}
                onClick={() => selectTab('notifications')}
                title="Notificações"
              >
                <Bell size={15} />
                <span className="top-nav-label">Notificações</span>
                {unreadNotificationsCount > 0 && (
                  <span className="top-nav-badge">{unreadNotificationsCount}</span>
                )}
              </button>
            )}

            <button
              type="button"
              className={`top-nav-btn ${tab === 'settings' ? 'active' : ''}`}
              onClick={() => selectTab('settings')}
              title="Configurações"
            >
              <Settings size={15} />
              <span className="top-nav-label">Configurações</span>
            </button>

            <button
              type="button"
              className="icon-toggle-btn"
              title={preferences.theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              aria-label="Alternar tema claro ou escuro"
              onClick={() => updatePreferences({ ...preferences, theme: preferences.theme === 'dark' ? 'light' : 'dark' })}
            >
              {preferences.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <span className="session-pill">
              <span className="session-role-dot" />
              {roleLabel}
            </span>

            <button type="button" className="signout-button" onClick={onSignOut}><LogOut size={14} /> Sair</button>
          </div>
        </nav>

        <header className="workspace-header">
          <div className="workspace-header-left">
            <div className="workspace-breadcrumb">
              <span>{activeLabInfo.code}</span>
              <span>/</span>
              <strong>{titles[tab].title}</strong>
            </div>
            <h1>{titles[tab].title}</h1>
            <p className="workspace-subtitle">{titles[tab].subtitle}</p>
          </div>

          <div className="workspace-header-right">
            <div className="workspace-cta-row">
              {tab === 'network' || tab === 'lab_profile' || tab === 'access' || tab === 'settings' || tab === 'users' || tab === 'projects' || tab === 'history' || tab === 'notifications' || tab === 'paper_printer' || tab === 'workstations' || tab === 'laser' ? null : tab === 'reports' ? (
                <div className="report-actions">
                  <button className="secondary-button" onClick={() => exportCsv(equipment, loans, reservations)}><Download size={16} /> Exportar CSV</button>
                  <button className="primary-button" onClick={() => exportPdf(equipment, loans, reservations)}><FileText size={16} /> Gerar PDF</button>
                </div>
              ) : tab === 'printer' ? (
                <button className="primary-button" onClick={openReservationModal}>
                  <CalendarDays size={17} /> Reservar horário
                </button>
              ) : (tab === 'overview' || tab === 'equipment') && canManage ? (
                <button className="primary-button" onClick={() => setModal('equipment')}>
                  <Plus size={17} /> Novo equipamento
                </button>
              ) : null}
            </div>
          </div>
        </header>

        {error && <div className="error-note"><AlertCircle size={17} /><span>{error}</span><button onClick={() => setError('')} aria-label="Fechar alerta"><X size={15} /></button></div>}
        {notice && <div className="success-note"><Check size={17} /><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Fechar aviso"><X size={15} /></button></div>}

        <div key={tab} className="tab-stage">
        {tab === 'network' && (
          <NetworkPage
            profile={profile}
            laboratories={laboratories}
            userLabs={userLabs}
            activeLab={activeLab}
            myJoinRequests={myJoinRequests}
            onEnterLab={(labId) => {
              setActiveLab(labId)
              setCategoryFilter('all')
              setOverviewCategory('all')
              setTab('overview')
            }}
            onRefresh={() => { void loadData() }}
          />
        )}

        {tab === 'lab_profile' && hasAnyLab && (
          <LabProfilePage
            activeLab={activeLab}
            labInfo={activeLabInfo}
            laboratories={laboratories}
            profile={profile}
            canManage={canManage}
            onLabUpdated={() => { void loadData() }}
          />
        )}

        {tab === 'overview' && (
          <>
            <section className="lab-hero" data-lab={activeLab}>
              <div className="lab-hero-content">
                <div className="lab-hero-status">
                  <span className="pulse-dot" />
                  <span>{activeLabInfo.code} · {activeLabInfo.faculty || 'UERN'}</span>
                  <span className={`hero-partner-pill ${activeLabInfo.accepts_partnerships !== false ? 'open' : 'closed'}`}>
                    {activeLabInfo.accepts_partnerships !== false ? 'Aceita parcerias' : 'Parcerias fechadas'}
                  </span>
                </div>
                <h2>{activeLabInfo.name}</h2>
                <p>{activeLabInfo.short_description}</p>
                <div className="lab-hero-metrics">
                  {hasEquipmentLoans && <span className="lab-hero-metric"><strong>{available}/{totalUnits}</strong> un. disponíveis</span>}
                  {hasEquipmentLoans && <span className="lab-hero-metric"><strong>{activeLoansList.length}</strong> em uso</span>}
                  {hasPrinter3d && <span className="lab-hero-metric"><strong>{pendingReservationsCount}</strong> reservas 3D</span>}
                  {extraLabResources.map((res) => (
                    <span key={res.id} className="lab-hero-metric">{res.label}</span>
                  ))}
                </div>
                <div className="lab-hero-actions">
                  {hasEquipmentLoans && (
                    <button type="button" className="hero-chip-btn" onClick={() => selectTab('equipment')}>
                      <Package size={14} /> Catálogo ({scopedEquipment.length})
                    </button>
                  )}
                  {hasPrinter3d && (
                    <button type="button" className="hero-chip-btn" onClick={() => selectTab('printer')}>
                      <Printer size={14} /> Impressora 3D
                    </button>
                  )}
                  {hasProjects && (
                    <button type="button" className="hero-chip-btn" onClick={() => selectTab('projects')}>
                      <FolderKanban size={14} /> Projetos
                    </button>
                  )}
                </div>
              </div>

              <div className="lab-hero-visual">
                {activeLab === 'lar' ? (
                  <img src={naoRobotImg} alt="Robô NAO — Laboratório de Aprendizagem Robótica" className="lab-hero-nao" />
                ) : activeLab === 'lumen' ? (
                  <div className="lab-hero-emblem" data-lab="lumen">
                    <Lightbulb size={58} />
                    <span>LUMEN</span>
                  </div>
                ) : (
                  <div className="lab-hero-emblem" data-lab="lita" title="Laboratório de Tecnologias Assistivas">
                    <Accessibility size={58} />
                    <span>LITA</span>
                  </div>
                )}
              </div>
            </section>

            <section className="stats">
              <Stat
                icon={<Package size={18} />}
                tone="blue"
                label="Itens no catálogo"
                value={equipment.length}
                caption={`${totalUnits} unidades totais`}
                onClick={() => { setCategoryFilter('all'); selectTab('equipment') }}
              />
              <Stat
                icon={<Check size={18} />}
                tone="green"
                label="Disponíveis agora"
                value={available}
                caption={`${availabilityPct}% do estoque livre`}
                progress={availabilityPct}
                onClick={() => { setCategoryFilter('all'); selectTab('equipment') }}
              />
              <Stat
                icon={<ArrowDownToLine size={18} />}
                tone="amber"
                label="Em uso / empréstimo"
                value={borrowed}
                caption={`${activeLoansList.length} retiradas ativas`}
                progress={totalUnits > 0 ? Math.round((borrowed / totalUnits) * 100) : 0}
                onClick={() => selectTab('history')}
              />
              <Stat
                icon={<AlertCircle size={18} />}
                tone={overdue > 0 ? 'red' : 'green'}
                label="Devoluções atrasadas"
                value={overdue}
                caption={overdue > 0 ? 'Clique para revisar prazos' : 'Nenhuma pendência'}
                onClick={() => selectTab('history')}
              />
            </section>

            <section className="overview-bento">
              <div className="bento-card">
                <div className="bento-card-head">
                  <div>
                    <h3>Empréstimos em andamento</h3>
                    <p>Acompanhamento de retiradas e prazos de devolução</p>
                  </div>
                  <button type="button" className="text-button" onClick={() => selectTab('history')}>
                    Histórico →
                  </button>
                </div>

                {activeLoansList.length === 0 ? (
                  <div className="bento-empty">
                    <Check size={20} />
                    <div>
                      <strong>Tudo devolvido no momento</strong>
                      <p>Nenhum equipamento está com empréstimo em aberto.</p>
                    </div>
                  </div>
                ) : (
                  <ul className="bento-list">
                    {activeLoansList.slice(0, 4).map((loan) => {
                      const isOverdue = new Date(loan.expected_return_at) < new Date()
                      const itemName = equipment.find((item) => item.id === loan.equipment_id)?.name ?? 'Equipamento'
                      return (
                        <li key={loan.id} className="bento-list-item">
                          <div className="bento-list-main">
                            <strong>{itemName}</strong>
                            <span>{loan.person_name || 'Pesquisador'} · {loan.quantity} un.</span>
                          </div>
                          <div className="bento-list-meta">
                            <span className={`bento-pill ${isOverdue ? 'danger' : 'neutral'}`}>
                              {isOverdue ? 'Em atraso' : `Até ${formatDate(loan.expected_return_at)}`}
                            </span>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>

              <div className="bento-card">
                <div className="bento-card-head">
                  <div>
                    <h3>Estoque por categoria & 3D</h3>
                    <p>Clique em uma categoria para filtrar o catálogo</p>
                  </div>
                  <button type="button" className="text-button" onClick={() => selectTab('printer')}>
                    Impressora 3D →
                  </button>
                </div>

                {categoryBreakdown.length > 0 ? (
                  <div className="category-bars">
                    {categoryBreakdown.map((cat) => {
                      const pct = cat.total > 0 ? Math.round((cat.available / cat.total) * 100) : 0
                      return (
                        <button
                          key={cat.name}
                          type="button"
                          className="category-bar-row"
                          onClick={() => { setCategoryFilter(cat.name); selectTab('equipment') }}
                        >
                          <div className="category-bar-labels">
                            <strong>{cat.name}</strong>
                            <span>{cat.available}/{cat.total} disp.</span>
                          </div>
                          <div className="category-bar-track">
                            <span className="category-bar-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="bento-empty">
                    <Package size={20} />
                    <div>
                      <strong>Catálogo vazio</strong>
                      <p>Cadastre equipamentos para visualizar categorias.</p>
                    </div>
                  </div>
                )}

                {hasPrinter3d && (
                  <div className="printer-mini-strip">
                    <div className="printer-mini-info">
                      <Printer size={16} />
                      <span>
                        <strong>{totalFilamentGrams} g</strong> em bobinas · <strong>{pendingReservationsCount}</strong> {pendingReservationsCount === 1 ? 'reserva pendente' : 'reservas pendentes'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="secondary-button compact-btn"
                      onClick={openReservationModal}
                    >
                      Reservar
                    </button>
                  </div>
                )}
              </div>
            </section>

            <SectionHeading text="Acesso rápido ao catálogo" subtitle="Filtre por categoria ou registre retiradas diretamente" onClick={() => selectTab('equipment')} />
            {categories.length > 0 && (
              <div className="overview-quick-filters">
                <button
                  type="button"
                  className={`filter-pill ${overviewCategory === 'all' ? 'active' : ''}`}
                  onClick={() => setOverviewCategory('all')}
                >
                  Recentes ({scopedEquipment.length})
                </button>
                {categories.slice(0, 5).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`filter-pill ${overviewCategory === cat ? 'active' : ''}`}
                    onClick={() => setOverviewCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
            <EquipmentTable items={overviewEquipment} canMove showUnitCodes={canManage} canBorrowItem={canBorrowEquipment} onReturn={openReturnModal} onLoan={openLoan} hasActiveLoan={activeLoan} />
          </>
        )}

        {tab === 'equipment' && (
          <>
            <div className="toolbar">
              <label className="search">
                <Search size={17} />
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nome, código, categoria ou local..." />
              </label>
              {categories.length > 0 && (
                <div className="filter-pills">
                  <button type="button" className={`filter-pill ${categoryFilter === 'all' ? 'active' : ''}`} onClick={() => setCategoryFilter('all')}>
                    Todas ({scopedEquipment.length})
                  </button>
                  {categories.map((cat) => (
                    <button key={cat} type="button" className={`filter-pill ${categoryFilter === cat ? 'active' : ''}`} onClick={() => setCategoryFilter(cat)}>
                      {cat}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <EquipmentTable items={filtered} canMove showUnitCodes={canManage} canBorrowItem={canBorrowEquipment} onReturn={openReturnModal} onLoan={openLoan} hasActiveLoan={activeLoan} />
          </>
        )}

        {tab === 'history' && <HistoryPage loans={scopedLoans} equipment={scopedEquipment} formatDate={formatDate} />}

        {tab === 'printer' && (
          <PrinterPage
            reservations={scopedReservations}
            filamentStock={scopedFilamentStock}
            role={role}
            formatDate={formatDate}
            onDecide={decideReservation}
            onAddStock={addFilamentStock}
            onAdjustStock={adjustFilamentStock}
          />
        )}

        {tab === 'paper_printer' && hasPaperPrinter && (
          <PaperPrinterPage
            activeLab={activeLab}
            profile={profile}
            canManage={canManage}
            formatDate={formatDate}
          />
        )}

        {tab === 'workstations' && hasWorkstations && (
          <WorkstationsPage
            activeLab={activeLab}
            canManage={canManage}
          />
        )}

        {tab === 'laser' && hasLaserCnc && (
          <LaserCncPage
            activeLab={activeLab}
            profile={profile}
            canManage={canManage}
            formatDate={formatDate}
          />
        )}

        {tab === 'reports' && <ReportsPage equipment={scopedEquipment} loans={scopedLoans} reservations={scopedReservations} formatDate={formatDate} />}
        {tab === 'notifications' && canManage && (
          <NotificationsPage
            notifications={scopedNotifications}
            currentUid={profile.id}
            onMarkRead={(notification) => { void markNotificationRead(notification) }}
            onMarkAllRead={() => { void markAllNotificationsRead() }}
            onNavigate={(target) => selectTab(target)}
          />
        )}
        {tab === 'access' && canManage && (
          <AccessRequests
            requests={scopedAccessRequests}
            joinRequests={scopedJoinRequests}
            laboratories={laboratories}
            onReview={reviewAccessRequest}
            onReviewJoin={(req, approve) => { void reviewJoinRequest(req, approve) }}
          />
        )}
        {tab === 'users' && <UsersPage canManage={canManage} activeLab={activeLab} laboratories={laboratories} />}
        {tab === 'projects' && <ProjectsPage profile={profile} canManage={canManage} activeLab={activeLab} laboratories={laboratories} />}

        {tab === 'settings' && (
          <div className="settings-grid">
            <section className="settings-card">
              <div className="settings-heading">
                <span className="settings-icon"><Settings2 size={19} /></span>
                <div>
                  <h2>Personalização da interface</h2>
                  <p>As preferências visuais ficam salvas neste navegador para sua conta.</p>
                </div>
              </div>

              <div className="settings-group">
                <span className="settings-group-label">Tema de cores</span>
                <div className="choice-pills">
                  <button
                    type="button"
                    className={`choice-pill ${preferences.theme === 'light' ? 'active' : ''}`}
                    onClick={() => updatePreferences({ ...preferences, theme: 'light' })}
                  >
                    <Sun size={16} /> Claro
                  </button>
                  <button
                    type="button"
                    className={`choice-pill ${preferences.theme === 'dark' ? 'active' : ''}`}
                    onClick={() => updatePreferences({ ...preferences, theme: 'dark' })}
                  >
                    <Moon size={16} /> Escuro
                  </button>
                </div>
              </div>

              <div className="settings-group">
                <span className="settings-group-label">Cor de destaque</span>
                <div className="choice-pills">
                  <button
                    type="button"
                    className={`choice-pill ${preferences.accent === 'blue' ? 'active' : ''}`}
                    onClick={() => updatePreferences({ ...preferences, accent: 'blue' })}
                  >
                    <span className="accent-dot" /> Azul LAR
                  </button>
                  <button
                    type="button"
                    className={`choice-pill ${preferences.accent === 'green' ? 'active' : ''}`}
                    onClick={() => updatePreferences({ ...preferences, accent: 'green' })}
                  >
                    <span className="accent-dot green" /> Verde
                  </button>
                  <button
                    type="button"
                    className={`choice-pill ${preferences.accent === 'purple' ? 'active' : ''}`}
                    onClick={() => updatePreferences({ ...preferences, accent: 'purple' })}
                  >
                    <span className="accent-dot purple" /> Roxo
                  </button>
                </div>
              </div>

              <div className="settings-group">
                <span className="settings-group-label">Densidade e espaçamento</span>
                <div className="choice-pills">
                  <button
                    type="button"
                    className={`choice-pill ${preferences.density === 'comfortable' ? 'active' : ''}`}
                    onClick={() => updatePreferences({ ...preferences, density: 'comfortable' })}
                  >
                    Confortável
                  </button>
                  <button
                    type="button"
                    className={`choice-pill ${preferences.density === 'compact' ? 'active' : ''}`}
                    onClick={() => updatePreferences({ ...preferences, density: 'compact' })}
                  >
                    Compacto
                  </button>
                </div>
              </div>
            </section>

            <section className="settings-card">
              <div className="settings-heading">
                <span className="settings-icon"><ShieldCheck size={19} /></span>
                <div>
                  <h2>Minha conta</h2>
                  <p>Seus dados institucionais e segurança de acesso.</p>
                </div>
              </div>
              <dl className="account-details">
                <div><dt>Nome</dt><dd>{profile.full_name}</dd></div>
                <div><dt>E-mail</dt><dd>{profile.email}</dd></div>
                <div><dt>Matrícula</dt><dd><code className="code-tag">{profile.matricula}</code></dd></div>
                <div><dt>Perfil</dt><dd><span className={`directory-role ${role}`}>{roleLabel}</span></dd></div>
              </dl>
              <button className="secondary-button settings-password-toggle" onClick={() => setPasswordChangeOpen(!passwordChangeOpen)}>
                {passwordChangeOpen ? 'Cancelar alteração de senha' : 'Alterar senha de acesso'}
              </button>
              {passwordChangeOpen && <PasswordChangeForm onClose={() => setPasswordChangeOpen(false)} />}
            </section>

            {canManage && (
              <section className="settings-card" style={{ gridColumn: '1 / -1' }}>
                <div className="settings-heading">
                  <span className="settings-icon"><FolderKanban size={19} /></span>
                  <div>
                    <h2>Perfil e Parcerias do Laboratório ({activeLabInfo.code})</h2>
                    <p>Defina a faculdade, descrição, cor do tema e se o laboratório aceita parcerias.</p>
                  </div>
                </div>
                <form key={activeLabInfo.id} className="lab-settings-form" onSubmit={saveLabSettings}>
                  <div className="modal-row-2">
                    <label>
                      Faculdade / Departamento
                      <input name="faculty" defaultValue={activeLabInfo.faculty ?? ''} placeholder="Ex.: FANAT · UERN" maxLength={120} />
                    </label>
                    <label>
                      Cor do laboratório
                      <select name="palette" defaultValue={activeLabInfo.palette ?? 'ocean'}>
                        <option value="ocean">Azul</option>
                        <option value="emerald">Verde</option>
                        <option value="violet">Roxo</option>
                      </select>
                    </label>
                  </div>
                  <label>
                    Descrição e foco de pesquisa
                    <input name="short_description" defaultValue={activeLabInfo.short_description} maxLength={240} required />
                  </label>
                  <label className="reservation-finish-spool">
                    <input name="accepts_partnerships" type="checkbox" defaultChecked={activeLabInfo.accepts_partnerships !== false} />
                    Este laboratório aceita parcerias externas e interinstitucionais
                  </label>
                  <label>
                    Detalhes sobre parcerias (opcional)
                    <input name="partnership_notes" defaultValue={activeLabInfo.partnership_notes ?? ''} placeholder="Áreas de interesse, editais, contato..." maxLength={240} />
                  </label>
                  <div className="login-labs-picker">
                    <span>Recursos habilitados neste laboratório (ajustam a interface)</span>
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
                  <button type="submit" className="primary-button">Salvar configurações do {activeLabInfo.code}</button>
                </form>
              </section>
            )}
          </div>
        )}
        </div>
      </main>

      {modal === 'equipment' && canManage && (
        <Modal title="Cadastrar equipamento" onClose={closeModal}>
          <form onSubmit={addEquipment}>
            <label>
              Laboratório proprietário
              <select name="lab_id" defaultValue={activeLab} required>
                {laboratories.map((lab) => (
                  <option key={lab.id} value={lab.id}>{lab.code} — {lab.name}</option>
                ))}
              </select>
            </label>
            <label>Nome do equipamento<input name="name" placeholder="Ex.: Kit Arduino Uno R3" maxLength={150} required /></label>
            <div className="modal-row-2">
              <label>
                Categoria
                <select
                  name="category_select"
                  value={equipmentCategoryChoice}
                  onChange={(event) => setEquipmentCategoryChoice(event.target.value)}
                  required
                >
                  <option value="" disabled>Selecione uma categoria</option>
                  {availableEquipmentCategories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                  <option value="__other__">Outro (cadastrar nova categoria)...</option>
                </select>
              </label>
              <label>
                Quantidade total
                <input
                  name="quantity_total"
                  type="number"
                  min="1"
                  max="200"
                  value={equipmentQuantity}
                  onChange={(event) => setEquipmentQuantity(Math.max(1, Number(event.target.value) || 1))}
                  required
                />
              </label>
            </div>
            {equipmentCategoryChoice === '__other__' && (
              <label>
                Nova categoria
                <input
                  value={customEquipmentCategory}
                  onChange={(event) => setCustomEquipmentCategory(event.target.value)}
                  placeholder="Ex.: Braços Robóticos"
                  maxLength={100}
                  required
                />
              </label>
            )}
            <label>Localização<input name="location" placeholder="Ex.: Armário A · Gaveta 2" maxLength={150} required /></label>
            {previewEquipmentCode && (
              <div className="generated-codes-preview">
                <div className="generated-codes-head">
                  <span>Código gerado:</span>
                  <code className="code-tag">{previewEquipmentCode}</code>
                </div>
                <div className="unit-codes-chips">
                  {previewUnitCodes.slice(0, 8).map((unitCode) => (
                    <span key={unitCode} className="unit-code-chip free">{unitCode}</span>
                  ))}
                  {previewUnitCodes.length > 8 && (
                    <span className="unit-code-chip">+{previewUnitCodes.length - 8} unidades</span>
                  )}
                </div>
              </div>
            )}
            <button className="primary-button full">Cadastrar equipamento</button>
          </form>
        </Modal>
      )}

      {modal === 'loan' && selected && (
        <Modal title="Registrar retirada" onClose={closeModal}>
          <div className="modal-selected-equipment">
            <span className="equipment-icon"><Package size={18} /></span>
            <div>
              <strong>{selected.name}</strong>
              <small>{selected.code} · {selected.quantity_available} un. disponíveis em {selected.location}</small>
            </div>
          </div>
          <form onSubmit={createLoan}>
            {(() => {
              const { all: allUnits, available: availableUnits } = getEquipmentUnitCodes(selected)
              const availableSet = new Set(availableUnits)
              return (
                <div className="loan-unit-picker">
                  <div className="loan-unit-picker-head">
                    <span>{canManage ? 'Escolha os códigos das unidades para liberar' : 'Selecione as unidades desejadas'}</span>
                    <strong>{selectedUnitCodes.length} selecionada(s)</strong>
                  </div>
                  <div className="loan-unit-grid">
                    {allUnits.map((unitCode) => {
                      const isFree = availableSet.has(unitCode)
                      const isChecked = selectedUnitCodes.includes(unitCode)
                      return (
                        <button
                          key={unitCode}
                          type="button"
                          disabled={!isFree}
                          className={`unit-pick-btn ${isChecked ? 'selected' : ''} ${!isFree ? 'busy' : ''}`}
                          onClick={() => toggleUnitCodeSelection(unitCode)}
                        >
                          <span className="unit-pick-code">{unitCode}</span>
                          <small>{isFree ? (isChecked ? 'Selecionada' : 'Disponível') : 'Em uso'}</small>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })()}
            <label>Previsão de devolução<input name="expected_return_at" type="date" min={new Date().toISOString().slice(0, 10)} required /></label>
            <button className="primary-button full" disabled={selectedUnitCodes.length === 0}>
              Confirmar retirada ({selectedUnitCodes.length} un.)
            </button>
          </form>
        </Modal>
      )}

      {modal === 'return' && selected && (
        <Modal title="Registrar devolução" onClose={closeModal}>
          <div className="modal-selected-equipment">
            <span className="equipment-icon"><Package size={18} /></span>
            <div>
              <strong>{selected.name}</strong>
              <small>{selected.code} · Selecione as unidades que estão sendo devolvidas</small>
            </div>
          </div>
          <form onSubmit={confirmReturn}>
            {(() => {
              const activeLoans = loans.filter((entry) => entry.equipment_id === selected.id && !entry.returned_at)
              const totalSelected = Object.values(selectedReturnMap).reduce((sum, list) => sum + list.length, 0)
              return (
                <>
                  <div className="return-loans-list">
                    {activeLoans.map((loan) => {
                      const units = getLoanUnitCodes(selected, loan)
                      const picked = selectedReturnMap[loan.id] ?? []
                      return (
                        <div className="return-loan-block" key={loan.id}>
                          <div className="loan-unit-picker-head">
                            <span>
                              <strong>{loan.person_name}</strong> · retirado em {formatDate(loan.taken_at)}
                            </span>
                            <strong>{picked.length}/{units.length}</strong>
                          </div>
                          <div className="loan-unit-grid">
                            {units.map((unitCode) => {
                              const isChecked = picked.includes(unitCode)
                              return (
                                <button
                                  key={`${loan.id}-${unitCode}`}
                                  type="button"
                                  className={`unit-pick-btn ${isChecked ? 'selected' : ''}`}
                                  onClick={() => toggleReturnUnit(loan.id, unitCode)}
                                >
                                  <span className="unit-pick-code">{unitCode}</span>
                                  <small>{isChecked ? 'Devolver' : 'Manter em uso'}</small>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <button className="primary-button full" disabled={totalSelected === 0}>
                    Confirmar devolução ({totalSelected} un.)
                  </button>
                </>
              )
            })()}
          </form>
        </Modal>
      )}

      {modal === 'reservation' && (
        <Modal title="Reservar a impressora 3D" onClose={closeModal}>
          <form onSubmit={createReservation}>
            <label>
              Professor orientador aprovado
              <select name="teacher_id" required defaultValue="">
                <option value="" disabled>Selecione um professor</option>
                {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.full_name} · {teacher.email}</option>)}
              </select>
            </label>
            <label>Data da impressão<input name="reservation_date" type="date" min={new Date().toISOString().slice(0, 10)} required /></label>
            <div className="modal-row-2">
              <label>Horário de início<input name="start_time" type="time" required /></label>
              <label>Horário de término<input name="end_time" type="time" required /></label>
            </div>
            <label>Finalidade / peça a imprimir<input name="purpose" placeholder="Descreva a peça e o projeto..." maxLength={500} required /></label>
            <label>
              Uso de filamento
              <select
                value={filamentMode}
                onChange={(event) => {
                  const next = event.target.value as 'none' | 'stock' | 'out_of_stock'
                  setFilamentMode(next)
                  if (next === 'stock' && reservationFilaments.length === 0) {
                    setReservationFilaments([{ stockId: '', grams: '', finishSpool: false }])
                  }
                }}
              >
                <option value="none">Não usarei filamento do laboratório</option>
                <option value="stock">Usar filamento(s) do laboratório (1 ou mais cores)</option>
                <option value="out_of_stock">Informar que o filamento acabou</option>
              </select>
            </label>
            {filamentMode === 'stock' && (
              <div className="multi-filament-list">
                {reservationFilaments.map((row, idx) => {
                  const rowStock = scopedFilamentStock.find((item) => item.id === row.stockId)
                  return (
                    <div className="multi-filament-card" key={idx}>
                      <div className="multi-filament-card-head">
                        <span>Filamento {idx + 1}</span>
                        {reservationFilaments.length > 1 && (
                          <button
                            type="button"
                            className="multi-filament-remove"
                            onClick={() => setReservationFilaments((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label="Remover filamento"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                      <select
                        value={row.stockId}
                        onChange={(event) => {
                          const val = event.target.value
                          setReservationFilaments((prev) => prev.map((item, i) => (
                            i === idx ? { ...item, stockId: val, finishSpool: false } : item
                          )))
                        }}
                        required
                      >
                        <option value="" disabled>Selecione a bobina...</option>
                        {scopedFilamentStock.filter((item) => item.quantity_grams > 0).map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.filament_type} · {item.color} · {item.brand} ({item.quantity_grams} g)
                          </option>
                        ))}
                      </select>
                      {rowStock && (
                        <>
                          <input
                            type="number"
                            min="1"
                            max={rowStock.quantity_grams}
                            step="1"
                            placeholder={`Consumo estimado (máx. ${rowStock.quantity_grams} g)`}
                            value={row.grams}
                            disabled={row.finishSpool}
                            required={!row.finishSpool}
                            onChange={(event) => {
                              const val = event.target.value
                              setReservationFilaments((prev) => prev.map((item, i) => (
                                i === idx ? { ...item, grams: val } : item
                              )))
                            }}
                          />
                          <label className="reservation-finish-spool">
                            <input
                              type="checkbox"
                              checked={row.finishSpool}
                              onChange={(event) => {
                                const checked = event.target.checked
                                setReservationFilaments((prev) => prev.map((item, i) => (
                                  i === idx ? { ...item, finishSpool: checked } : item
                                )))
                              }}
                            />
                            Usar o restante e esgotar esta bobina
                          </label>
                        </>
                      )}
                    </div>
                  )
                })}
                <button
                  type="button"
                  className="secondary-button compact-btn"
                  onClick={() => setReservationFilaments((prev) => [...prev, { stockId: '', grams: '', finishSpool: false }])}
                >
                  <Plus size={14} /> Adicionar outra cor / filamento
                </button>
                <p className="modal-helper">O saldo de todas as bobinas será descontado quando o professor aprovar.</p>
              </div>
            )}
            {filamentMode !== 'stock' && (
              <p className="modal-helper">
                {filamentMode === 'out_of_stock'
                  ? 'O pedido ficará sinalizado como filamento esgotado. Nenhum saldo será descontado.'
                  : 'Se você levará material próprio ou não usará filamento, nenhum saldo será descontado.'}
              </p>
            )}
            <button className="primary-button full"><Mail size={16} /> Registrar solicitação</button>
          </form>
        </Modal>
      )}
      {pendingLabSwitch && (
        <Modal title="Trocar de laboratório" onClose={() => setPendingLabSwitch(null)}>
          <div className="lab-switch-confirm">
            <div className="lab-switch-route">
              <span className="lab-badge" data-lab={activeLab}>{activeLabInfo.code}</span>
              <span className="lab-switch-arrow">→</span>
              <span className="lab-badge" data-lab={pendingLabSwitch}>{getLabInfo(pendingLabSwitch, laboratories).code}</span>
            </div>
            <p>
              Deseja realmente sair do <strong>{activeLabInfo.name}</strong> e ir para o{' '}
              <strong>{getLabInfo(pendingLabSwitch, laboratories).name}</strong>?
            </p>
            <small>
              Os equipamentos, empréstimos, reservas 3D, projetos e usuários exibidos serão atualizados para o laboratório selecionado.
            </small>
            <div className="lab-switch-actions">
              <button type="button" className="secondary-button" onClick={() => setPendingLabSwitch(null)}>
                Cancelar
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setActiveLab(pendingLabSwitch)
                  setTab('overview')
                  setCategoryFilter('all')
                  setOverviewCategory('all')
                  setPendingLabSwitch(null)
                }}
              >
                Confirmar troca
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

export default App
