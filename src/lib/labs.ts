import type { LabId, Laboratory, Role } from '../types'

export const LABORATORIES: Laboratory[] = [
  {
    id: 'lar',
    code: 'LAR',
    name: 'Laboratório de Aprendizagem Robótica',
    short_description: 'Robótica, eletrônica, sensores e manufatura aditiva',
    palette: 'ocean',
  },
  {
    id: 'lumen',
    code: 'LUMEN',
    name: 'Laboratório LUMEN',
    short_description: 'Sistemas inteligentes, computação e pesquisa aplicada',
    palette: 'violet',
  },
  {
    id: 'lita',
    code: 'LITA',
    name: 'Laboratório LITA',
    short_description: 'Inovação tecnológica, IoT e automação',
    palette: 'emerald',
  },
]

export const DEFAULT_LAB_ID: LabId = 'lar'

/**
 * Returns the normalized lab ID for a document, defaulting legacy records to 'lar'.
 */
export function getItemLabId(labId?: string | null): LabId {
  return labId && labId.trim() ? labId : DEFAULT_LAB_ID
}

/**
 * Returns the list of labs a user belongs to, defaulting legacy profiles to ['lar'].
 */
export function getUserLabs(profile?: { labs?: LabId[] } | null): LabId[] {
  return profile?.labs && profile.labs.length > 0 ? profile.labs : [DEFAULT_LAB_ID]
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

/**
 * Returns metadata for a laboratory ID.
 */
export function getLabInfo(labId?: string | null): Laboratory {
  const id = getItemLabId(labId)
  return (
    LABORATORIES.find((lab) => lab.id === id) ?? {
      id,
      code: id.toUpperCase(),
      name: `Laboratório ${id.toUpperCase()}`,
      short_description: 'Laboratório de pesquisa',
      palette: 'ocean',
    }
  )
}
