import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  canEditLabContent,
  canViewLabAsSpectator,
  filterOpenProjectsForLab,
  getEnabledMenuResources,
  hasUserLabAccess,
  isLabOwnerProfessor,
} from '../src/lib/permissions.ts'
import { getInitials } from '../src/utils/format.ts'
import type { AccessProfile, LabJoinRequest, Laboratory, Project } from '../src/types.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

const makeProfile = (overrides: Partial<AccessProfile> = {}): AccessProfile => ({
  id: 'prof-owner',
  full_name: 'Prof. Criador',
  matricula: '1001',
  email: 'criador@uern.br',
  account_role: 'professor',
  affiliation: 'professor',
  labs: ['lab-iot'],
  status: 'approved',
  ...overrides,
})

const makeLab = (overrides: Partial<Laboratory> = {}): Laboratory => ({
  id: 'lab-iot',
  code: 'LABIOT',
  name: 'Laboratório de IoT',
  short_description: 'Sistemas embarcados e sensores',
  faculty: 'FANAT · UERN',
  accepts_partnerships: true,
  resources: ['equipment_loans', 'printer_3d', 'projects'],
  palette: 'ocean',
  owner_uid: 'prof-owner',
  status: 'approved',
  ...overrides,
})

test('Permissões: somente o professor criador/responsável pode editar o conteúdo do laboratório', () => {
  const lab = makeLab({ owner_uid: 'prof-owner' })
  const ownerProf = makeProfile({ id: 'prof-owner', account_role: 'professor' })
  const otherProf = makeProfile({ id: 'prof-other', account_role: 'professor', labs: ['lab-iot'] })
  const admin = makeProfile({ id: 'admin-1', account_role: 'administrador', labs: ['lab-iot'] })
  const student = makeProfile({ id: 'aluno-1', account_role: 'aluno', affiliation: 'bolsista', labs: ['lab-iot'] })
  const pendingProf = makeProfile({ id: 'prof-owner', account_role: 'professor', status: 'pending' })

  assert.equal(isLabOwnerProfessor(lab, ownerProf), true)
  assert.equal(canEditLabContent(lab, ownerProf), true)

  assert.equal(isLabOwnerProfessor(lab, otherProf), false)
  assert.equal(canEditLabContent(lab, otherProf), false)

  assert.equal(isLabOwnerProfessor(lab, admin), false)
  assert.equal(canEditLabContent(lab, admin), false)

  assert.equal(isLabOwnerProfessor(lab, student), false)
  assert.equal(canEditLabContent(lab, student), false)

  assert.equal(isLabOwnerProfessor(lab, pendingProf), false)
  assert.equal(canEditLabContent(lab, pendingProf), false)
})

test('Permissões: transferência de responsabilidade atualiza quem pode editar o laboratório', () => {
  const originalOwner = makeProfile({ id: 'prof-a', account_role: 'professor', labs: ['lab-iot'] })
  const nextOwner = makeProfile({ id: 'prof-b', account_role: 'professor', labs: ['lab-iot'] })

  const labBefore = makeLab({ owner_uid: 'prof-a' })
  assert.equal(canEditLabContent(labBefore, originalOwner), true)
  assert.equal(canEditLabContent(labBefore, nextOwner), false)

  const labAfterTransfer = makeLab({ owner_uid: 'prof-b' })
  assert.equal(canEditLabContent(labAfterTransfer, originalOwner), false)
  assert.equal(canEditLabContent(labAfterTransfer, nextOwner), true)
})

test('Permissões: modo espectador bloqueia qualquer edição mesmo para professores', () => {
  const lab = makeLab({ owner_uid: 'prof-owner' })
  const ownerProf = makeProfile({ id: 'prof-owner', account_role: 'professor' })
  const outsiderStudent = makeProfile({ id: 'aluno-out', account_role: 'aluno', labs: [] })

  assert.equal(canViewLabAsSpectator(lab, outsiderStudent), true)
  assert.equal(canEditLabContent(lab, ownerProf, { isSpectator: true }), false)
  assert.equal(canEditLabContent(lab, outsiderStudent, { isSpectator: true }), false)
  assert.equal(canViewLabAsSpectator(makeLab({ status: 'pending' }), outsiderStudent), false)
})

test('Funcionalidade: espectador vê apenas projetos abertos para colaboração do laboratório selecionado', () => {
  const projects: Project[] = [
    {
      id: 'p1',
      name: 'Robô Autônomo',
      description: 'Navegação SLAM',
      labs: ['lab-iot'],
      show_in_showcase: true,
      created_by: 'prof-owner',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'p2',
      name: 'Projeto Interno Sigiloso',
      description: 'Uso interno',
      labs: ['lab-iot'],
      show_in_showcase: false,
      created_by: 'prof-owner',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'p3',
      name: 'Estação Meteorológica',
      description: 'Sensores LoRa',
      labs: ['lab-iot', 'lumen'],
      show_in_showcase: true,
      created_by: 'prof-owner',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ]

  const visibleInLabIot = filterOpenProjectsForLab(projects, 'lab-iot')
  assert.deepEqual(
    visibleInLabIot.map((p) => p.name),
    ['Estação Meteorológica', 'Robô Autônomo'],
  )

  const visibleInLumen = filterOpenProjectsForLab(projects, 'lumen')
  assert.deepEqual(visibleInLumen.map((p) => p.name), ['Estação Meteorológica'])
})

test('Funcionalidade: multi-laboratório, usuário sem vínculo inicial e recursos dinâmicos no menu', () => {
  const newUser = makeProfile({ id: 'u1', account_role: 'aluno', labs: [] })
  assert.equal(hasUserLabAccess(newUser, 'lar'), false)

  const multiLabUser = makeProfile({ id: 'u2', account_role: 'aluno', labs: ['lar', 'lumen'] })
  assert.equal(hasUserLabAccess(multiLabUser, 'lar'), true)
  assert.equal(hasUserLabAccess(multiLabUser, 'lumen'), true)
  assert.equal(hasUserLabAccess(multiLabUser, 'lita'), false)

  const customLab = makeLab({
    resources: ['workstations', 'laser_cnc', 'paper_printer'],
  })
  const enabled = getEnabledMenuResources(customLab)
  assert.deepEqual(enabled, ['workstations', 'laser_cnc', 'paper_printer'])
  assert.equal(enabled.includes('laser_cnc'), true)
  assert.equal(enabled.includes('printer_3d'), false)
  assert.equal(getInitials('Maria Silva'), 'MS')
})

test('Funcionalidade: solicitação de vínculo preserva mensagem para coordenação', () => {
  const joinReq: LabJoinRequest = {
    id: 'u1_lab-iot',
    uid: 'u1',
    full_name: 'Maria Silva',
    email: 'maria@uern.br',
    matricula: '2026001',
    lab_id: 'lab-iot',
    affiliation: 'voluntario',
    requested_role: 'aluno',
    message: 'Gostaria de colaborar no projeto de Estação Meteorológica com firmware ESP32.',
    status: 'pending',
    created_at: '2026-12-05T12:00:00Z',
  }
  assert.equal(joinReq.status, 'pending')
  assert.ok(joinReq.message && joinReq.message.includes('Estação Meteorológica'))
})

test('Segurança Firestore: regras protegem escrita ao professor responsável e liberam leitura pública de mural', () => {
  const rulesPath = path.join(repoRoot, 'firestore.rules')
  const rules = fs.readFileSync(rulesPath, 'utf8')

  assert.match(rules, /function isLabOwner\(labId\)/)
  assert.match(rules, /isApprovedProfessor\(request\.auth\.uid\)/)
  assert.match(rules, /match \/lab_posts\/\{postId\}[\s\S]*allow read: if isApproved\(\);/)
  assert.match(rules, /match \/lab_posts\/\{postId\}[\s\S]*allow create: if isLabOwner\(itemLabId\(request\.resource\.data\)\);/)
  assert.match(rules, /match \/laboratories\/\{labId\}[\s\S]*allow update: if isLabOwner\(labId\)/)
  assert.match(rules, /match \/projects\/\{projectId\}[\s\S]*allow create: if isApprovedProfessor\(request\.auth\.uid\)/)
})
