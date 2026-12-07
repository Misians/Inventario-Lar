export type LabId = string // ex.: 'lar' | 'lumen' | 'lita' ou novos labs criados

export type LabPalette = 'ocean' | 'violet' | 'emerald' | 'amber' | 'rose' | 'cyan'

export type LabResource =
  | 'equipment_loans'
  | 'printer_3d'
  | 'paper_printer'
  | 'projects'
  | 'workstations'
  | 'laser_cnc'

export type Laboratory = {
  id: LabId
  code: string
  name: string
  short_description: string
  university?: string
  faculty?: string
  accepts_partnerships?: boolean
  partnership_notes?: string
  resources?: LabResource[]
  palette: LabPalette
  background_image_url?: string
  owner_uid?: string
  status?: 'approved' | 'pending'
  created_at?: string
  created_by?: string
}

export type AffiliationType = 'professor' | 'bolsista' | 'voluntario'

export type ActiveWorkspace = LabId | 'interlabs'

export type Equipment = {
  id: string
  lab_id?: LabId
  name: string
  code: string
  category: string
  location: string
  status: 'available' | 'borrowed'
  quantity_total: number
  quantity_available: number
  unit_codes?: string[]
  available_unit_codes?: string[]
  created_at: string
}

export type Loan = {
  id: string
  lab_id?: LabId
  equipment_id: string
  borrower_id: string | null
  person_name: string
  taken_at: string
  expected_return_at: string
  returned_at: string | null
  quantity: number
  unit_codes?: string[]
}

export type FilamentStock = {
  id: string
  lab_id?: LabId
  filament_type: string
  color: string
  brand: string
  quantity_grams: number
  created_at: string
  updated_at: string
  updated_by: string
}

export type ReservationFilamentItem = {
  filament_stock_id: string
  filament_type: string
  filament_color: string
  filament_brand: string
  requested_grams: number
  finish_spool: boolean
}

export type Reservation = {
  id: string
  lab_id?: LabId
  user_id: string
  student_name: string
  student_email: string
  teacher_id: string
  teacher_name: string
  teacher_email: string
  reservation_date: string
  start_time: string
  end_time: string
  purpose: string
  filaments?: ReservationFilamentItem[]
  filament_stock_id: string | null
  filament_type: string | null
  filament_color: string | null
  filament_brand: string | null
  filament_requested_grams: number
  filament_finish_spool: boolean
  filament_out_of_stock: boolean
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
}

export type ProfileLinks = {
  github?: string
  linkedin?: string
  lattes?: string
}

export type AccessProfile = {
  id: string
  matricula: string
  full_name: string
  email: string
  account_role: Role
  affiliation?: AffiliationType
  requested_affiliation?: AffiliationType
  university?: string
  photo_url?: string
  headline?: string
  bio?: string
  banner_palette?: LabPalette
  links?: ProfileLinks
  interest_tags?: string[]
  status: 'pending' | 'approved' | 'rejected'
  labs?: LabId[]
  created_at: string
}

export type Tab =
  | 'network'
  | 'forum'
  | 'overview'
  | 'lab_profile'
  | 'equipment'
  | 'history'
  | 'printer'
  | 'paper_printer'
  | 'workstations'
  | 'laser'
  | 'reports'
  | 'access'
  | 'settings'
  | 'users'
  | 'projects'
  | 'notifications'

export type LabWorkstation = {
  id: string
  lab_id: LabId
  name: string
  location: string
  specs?: string
  assigned_uid: string | null
  assigned_name: string | null
  assigned_matricula: string | null
  updated_at: string
}

export type LaserReservation = {
  id: string
  lab_id: LabId
  user_id: string
  user_name: string
  reservation_date: string
  start_time: string
  end_time: string
  material: string
  purpose: string
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
}

export type PaperPrintLog = {
  id: string
  lab_id: LabId
  user_id: string
  user_name: string
  pages: number
  color_mode: 'pb' | 'color'
  purpose: string
  status: 'scheduled' | 'completed'
  created_at: string
}

export type NotificationType = 'loan_created' | 'printer_reservation' | 'access_request'

export type LabJoinRequest = {
  id: string
  uid: string
  full_name: string
  email: string
  matricula: string
  lab_id: LabId
  affiliation: AffiliationType
  requested_role: 'aluno' | 'professor'
  creates_lab?: boolean
  message?: string
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
  reviewed_by?: string
  reviewed_at?: string
}

export type AppNotification = {
  id: string
  type: NotificationType
  lab_id?: LabId
  title: string
  message: string
  actor_uid: string
  actor_name: string
  actor_email?: string
  target_uid?: string | null
  target_tab: Tab
  read_by: string[]
  created_at: string
}
export type Role = 'professor' | 'aluno' | 'administrador'
export type UiPreferences = { theme: 'light' | 'dark'; accent: 'blue' | 'green' | 'purple'; density: 'comfortable' | 'compact' }

export type Project = {
  id: string
  labs?: LabId[]
  name: string
  description: string
  show_in_showcase?: boolean
  created_by: string
  leader_id?: string
  created_at: string
  updated_at: string
}

export type ProjectDocument = {
  id: string
  title: string
  url: string
  kind?: 'document' | 'image' | 'video' | 'link'
  description: string
  added_by: string
  created_at: string
}

export type LabPostType = 'noticia' | 'edital' | 'convocacao'

export type LabPost = {
  id: string
  lab_id: LabId
  type: LabPostType
  title: string
  content: string
  image_url?: string
  video_url?: string
  document_url?: string
  document_label?: string
  pinned?: boolean
  author_uid: string
  author_name: string
  created_at: string
}

export type ProjectMember = {
  uid: string
  full_name: string
  matricula: string
  labs?: LabId[]
  status: 'pending' | 'approved' | 'rejected'
  requested_at: string
  reviewed_by?: string
  reviewed_at?: string
}

export type PublicProfile = {
  id: string
  full_name: string
  matricula: string
  email?: string
  account_role: Role
  affiliation?: AffiliationType
  photo_url?: string
  headline?: string
  bio?: string
  banner_palette?: LabPalette
  links?: ProfileLinks
  interest_tags?: string[]
  labs?: LabId[]
  status: 'approved'
}

export type ForumCategory = 'geral' | 'interlabs' | 'duvidas' | 'projetos' | 'equipamentos'

export type ForumPost = {
  id: string
  title: string
  content: string
  category: ForumCategory
  lab_id?: LabId | 'all'
  tags?: string[]
  author_uid: string
  author_name: string
  author_role: Role
  author_photo_url?: string
  author_labs?: LabId[]
  likes?: string[]
  reply_count?: number
  pinned?: boolean
  created_at: string
  updated_at?: string
  last_reply_at?: string
}

export type ForumReply = {
  id: string
  post_id: string
  content: string
  author_uid: string
  author_name: string
  author_role: Role
  author_photo_url?: string
  author_labs?: LabId[]
  created_at: string
  updated_at?: string
}
