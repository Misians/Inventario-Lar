import type { Equipment } from '../types'

const CATEGORY_PREFIXES: Record<string, string> = {
  'Microcontroladores e Placas': 'MIC',
  'Sensores e Módulos': 'SEN',
  'Atuadores e Motores': 'ATU',
  'Robótica Móvel e Chassis': 'ROB',
  'IoT e Conectividade': 'IOT',
  'Eletrônica e Prototipagem': 'ELE',
  'Instrumentação e Bancada': 'INS',
  'Tecnologias Assistivas': 'TAS',
  'Comunicação Alternativa e Acessibilidade': 'CAA',
  'Manufatura Aditiva e 3D': 'M3D',
  'Visão Computacional e Câmeras': 'VIS',
  'Energia e Baterias': 'ENE',
  'Ferramentas e Mecânica': 'FER',
}

export function getCategoryPrefix(category: string): string {
  const trimmed = category.trim()
  if (CATEGORY_PREFIXES[trimmed]) return CATEGORY_PREFIXES[trimmed]

  const normalized = trimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()

  if (!normalized) return 'EQP'
  return normalized.slice(0, 3).padEnd(3, 'X')
}

export function generateEquipmentCode(category: string, existingCodes: string[]): string {
  const prefix = getCategoryPrefix(category)
  const used = new Set(existingCodes.map((code) => code.trim().toUpperCase()))

  let index = 1
  while (index < 9999) {
    const candidate = `${prefix}-${String(index).padStart(3, '0')}`
    if (!used.has(candidate)) return candidate
    index += 1
  }
  return `${prefix}-${Date.now().toString().slice(-4)}`
}

export function generateUnitCodes(baseCode: string, quantityTotal: number): string[] {
  const total = Math.max(1, quantityTotal)
  const padLen = total >= 100 ? 3 : 2
  return Array.from({ length: total }, (_, idx) => `${baseCode}-${String(idx + 1).padStart(padLen, '0')}`)
}

export function getEquipmentUnitCodes(item: Equipment): { all: string[]; available: string[] } {
  const all = item.unit_codes && item.unit_codes.length > 0
    ? item.unit_codes
    : generateUnitCodes(item.code, item.quantity_total)

  const available = item.available_unit_codes
    ? item.available_unit_codes
    : all.slice(0, Math.max(0, Math.min(item.quantity_available, all.length)))

  return { all, available }
}
