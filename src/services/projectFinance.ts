import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import type { CostTotals } from '../lib/finance'

export type ProjectFinance = {
  costs: CostTotals
  earned: number
}

const emptyCosts: CostTotals = {
  equipment: 0,
  labour: 0,
  materials: 0,
  other: 0,
  subcontractors: 0,
}

export async function getProjectFinance(
  projectId: string,
): Promise<ProjectFinance> {
  const { data } = await api.get(
    `/finance/projects/${encodeURIComponent(projectId)}`,
  )

  const costs: CostTotals = { ...emptyCosts }

  for (const item of data.breakdown ?? []) {
    const category = String(item.category ?? '').toLowerCase().trim()
    const amount = Number(item.amount ?? 0)

    if (!Number.isFinite(amount)) continue

    switch (category) {
      case 'equipment':
        costs.equipment = amount
        break
      case 'labour':
      case 'labor':
        costs.labour = amount
        break
      case 'materials':
      case 'material':
        costs.materials = amount
        break
      case 'other':
        costs.other = amount
        break
      case 'subcontractors':
      case 'subcontractor':
        costs.subcontractors = amount
        break
    }
  }

  const earned = Number(data.earned ?? 0)

  return {
    costs,
    earned: Number.isFinite(earned) ? earned : 0,
  }
}

export const useProjectFinance = (projectId: string) =>
  useQuery({
    queryKey: ['project-finance', projectId],
    queryFn: () => getProjectFinance(projectId),
    enabled: Boolean(projectId),
  })
