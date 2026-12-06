import { doc, getDoc, setDoc } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import type { AffiliationType, LabId, LabPalette, LabResource, Laboratory, Role } from '../types'

export const LAB_RESOURCES: Array<{ id: LabResource; label: string; description: string }> = [
  { id: 'equipment_loans', label: 'Inventário e Empréstimos', description: 'Catálogo de equipamentos, códigos por unidade e retiradas' },
  { id: 'printer_3d', label: 'Impressora 3D', description: 'Agendamento de impressões e controle de filamentos' },
  { id: 'paper_printer', label: 'Impressora de Papel', description: 'Impressões de documentos, apostilas e controle de toner/papel' },
  { id: 'projects', label: 'Projetos e Vitrine', description: 'Gestão de equipes, documentos e vitrine pública' },
  { id: 'workstations', label: 'Computadores e Bancadas', description: 'Estações de trabalho e bancadas de pesquisa' },
  { id: 'laser_cnc', label: 'Corte a Laser / CNC', description: 'Fabricação digital, corte e usinagem' },
]

export const DEFAULT_LAB_RESOURCES: LabResource[] = ['equipment_loans', 'printer_3d', 'projects']

export const LABORATORIES: Laboratory[] = [
  {
    id: 'lar',
    code: 'LAR',
    name: 'Laboratório de Aprendizagem Robótica',
    short_description: 'Robótica, eletrônica, sensores e manufatura aditiva',
    faculty: 'FANAT · UERN',
    accepts_partnerships: true,
    partnership_notes: 'Aberto a projetos de robótica educacional, prototipagem e extensão.',
    resources: ['equipment_loans', 'printer_3d', 'paper_printer', 'projects'],
    palette: 'ocean',
    status: 'approved',
  },
  {
    id: 'lumen',
    code: 'LUMEN',
    name: 'Laboratório LUMEN',
    short_description: 'Sistemas inteligentes, computação e pesquisa aplicada',
    faculty: 'FANAT · UERN',
    accepts_partnerships: true,
    partnership_notes: 'Parcerias em IA, sistemas inteligentes e pesquisa aplicada.',
    resources: ['equipment_loans', 'workstations', 'projects'],
    palette: 'emerald',
    status: 'approved',
  },
  {
    id: 'lita',
    code: 'LITA',
    name: 'Laboratório LITA',
    short_description: 'Inovação tecnológica, IoT e tecnologias assistivas',
    faculty: 'FANAT · UERN',
    accepts_partnerships: true,
    partnership_notes: 'Parcerias em tecnologias assistivas, acessibilidade e IoT.',
    resources: ['equipment_loans', 'printer_3d', 'projects'],
    palette: 'violet',
    status: 'approved',
  },
]

export const DEFAULT_LAB_ID: LabId = 'lar'

/**
 * Ensures the 3 base laboratories (LAR, LUMEN, LITA) exist in Firestore.
 */
export async function ensureDefaultLaboratories(firestore: Firestore): Promise<void> {
  await Promise.all(
    LABORATORIES.map(async (lab) => {
      const ref = doc(firestore, 'laboratories', lab.id)
      const snap = await getDoc(ref)
      if (!snap.exists()) {
        await setDoc(ref, {
          ...lab,
          created_at: new Date().toISOString(),
        })
      }
    }),
  )
}

/**
 * Maps a lab palette to one of the 3 UI accent themes.
 */
export function getPaletteAccent(palette?: LabPalette, labId?: string): 'blue' | 'green' | 'purple' {
  if (labId === 'lumen' || palette === 'emerald' || palette === 'amber') return 'green'
  if (labId === 'lita' || palette === 'violet' || palette === 'rose') return 'purple'
  return 'blue'
}

/**
 * Returns a human-readable label for a user's affiliation.
 */
export function getAffiliationLabel(affiliation?: AffiliationType, role?: Role): string {
  if (affiliation === 'professor' || role === 'professor') return 'Professor'
  if (affiliation === 'bolsista') return 'Bolsista'
  if (affiliation === 'voluntario') return 'Voluntário'
  if (role === 'administrador') return 'Administrador'
  return 'Aluno'
}

/**
 * Returns the normalized lab ID for a document, defaulting legacy records to 'lar'.
 */
export function getItemLabId(labId?: string | null): LabId {
  return labId && labId.trim() ? labId : DEFAULT_LAB_ID
}

/**
 * Returns the list of labs a user belongs to.
 * Legacy profiles without a `labs` field default to ['lar'], while explicit [] stays [].
 */
export function getUserLabs(profile?: { labs?: LabId[] } | null): LabId[] {
  if (!profile) return []
  return Array.isArray(profile.labs) ? profile.labs : [DEFAULT_LAB_ID]
}

/**
 * Checks if a user can access or borrow items from a given laboratory.
 */
export function hasLabAccess(
  profile: { labs?: LabId[]; account_role?: Role } | null | undefined,
  labId?: string | null,
): boolean {
  if (!profile) return false
  if (profile.account_role === 'administrador') return true
  return getUserLabs(profile).includes(getItemLabId(labId))
}

export function getLabResources(lab?: Laboratory | null): LabResource[] {
  return lab?.resources && lab.resources.length > 0 ? lab.resources : DEFAULT_LAB_RESOURCES
}

export function hasLabResource(lab: Laboratory | null | undefined, resource: LabResource): boolean {
  return getLabResources(lab).includes(resource)
}

export function getLabUniversity(lab?: Pick<Laboratory, 'university' | 'faculty'> | null): string {
  if (lab?.university && lab.university.trim()) return lab.university.trim().toUpperCase()
  const faculty = lab?.faculty?.trim() ?? ''
  if (faculty.includes('·')) {
    const parts = faculty.split('·').map((p) => p.trim()).filter(Boolean)
    if (parts.length > 1) return parts[parts.length - 1].toUpperCase()
  }
  if (faculty && /^(UERN|UFRN|UFERSA|IFRN|UFC|USP|UNB|UFMG)$/i.test(faculty)) {
    return faculty.toUpperCase()
  }
  return 'UERN'
}

/**
 * Returns metadata for a laboratory ID, preferring live Firestore labs.
 */
export function getLabInfo(labId?: string | null, labsList: Laboratory[] = LABORATORIES): Laboratory {
  const id = getItemLabId(labId)
  return (
    labsList.find((lab) => lab.id === id)
    ?? LABORATORIES.find((lab) => lab.id === id)
    ?? {
      id,
      code: id.toUpperCase(),
      name: `Laboratório ${id.toUpperCase()}`,
      short_description: 'Laboratório de pesquisa',
      palette: 'ocean',
      status: 'approved',
    }
  )
}
