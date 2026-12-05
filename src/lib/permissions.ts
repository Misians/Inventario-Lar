import type { AccessProfile, LabId, LabResource, Laboratory, Project } from '../types'

const DEFAULT_RESOURCES: LabResource[] = ['equipment_loans', 'printer_3d', 'projects']

/**
 * Returns true if the given user is the responsible/owner professor of the laboratory.
 * Legacy labs without `owner_uid` can be managed/claimed by an approved professor member.
 */
export function isLabOwnerProfessor(
  lab: Pick<Laboratory, 'id' | 'owner_uid'> | null | undefined,
  profile: Pick<AccessProfile, 'id' | 'account_role' | 'status' | 'labs'> | null | undefined,
): boolean {
  if (!lab || !profile) return false
  if (profile.status !== 'approved' || profile.account_role !== 'professor') return false
  if (lab.owner_uid && lab.owner_uid.trim() !== '') {
    return lab.owner_uid === profile.id
  }
  const userLabs = Array.isArray(profile.labs) ? profile.labs : ['lar']
  return userLabs.includes(lab.id)
}

/**
 * Determines whether a user can modify laboratory content (posts, profile, resources, ownership).
 */
export function canEditLabContent(
  lab: Pick<Laboratory, 'id' | 'owner_uid'> | null | undefined,
  profile: Pick<AccessProfile, 'id' | 'account_role' | 'status' | 'labs'> | null | undefined,
  options: { isSpectator?: boolean } = {},
): boolean {
  if (options.isSpectator) return false
  return isLabOwnerProfessor(lab, profile)
}

/**
 * Any approved user can inspect an approved laboratory as a spectator.
 */
export function canViewLabAsSpectator(
  lab: Pick<Laboratory, 'status'> | null | undefined,
  profile: Pick<AccessProfile, 'status'> | null | undefined,
): boolean {
  if (!lab || !profile) return false
  return profile.status === 'approved' && lab.status !== 'pending'
}

/**
 * Filters projects marked as open for collaboration (`show_in_showcase: true`) for a given lab.
 */
export function filterOpenProjectsForLab(projects: Project[], labId: LabId): Project[] {
  return projects
    .filter((proj) => {
      if (!proj.show_in_showcase) return false
      const labs = proj.labs && proj.labs.length > 0 ? proj.labs : ['lar']
      return labs.includes(labId)
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

/**
 * Returns the enabled resource menu sections for a laboratory.
 */
export function getEnabledMenuResources(lab: Laboratory | null | undefined): LabResource[] {
  return lab?.resources && lab.resources.length > 0 ? lab.resources : DEFAULT_RESOURCES
}

/**
 * Checks whether a user belongs to a given laboratory (admins have global access).
 */
export function hasUserLabAccess(
  profile: Pick<AccessProfile, 'labs' | 'account_role'> | null | undefined,
  labId: LabId,
): boolean {
  if (!profile) return false
  if (profile.account_role === 'administrador') return true
  const userLabs = Array.isArray(profile.labs) ? profile.labs : ['lar']
  return userLabs.includes(labId)
}
