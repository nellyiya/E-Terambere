// Pure calculations. No UI, no API. Every figure shown in the workspace comes from here.
export type CostTotals = { equipment: number; labour: number; materials: number; other: number; subcontractors: number }
export type BoqLine = { qty: number; rate: number; verified: number }

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0)
const safe = (n: number) => (Number.isFinite(n) ? n : 0)

export const costOfSales = (c: CostTotals) => sum([c.equipment, c.labour, c.materials, c.other, c.subcontractors])
export const grossProfit = (contract: number, cost: number) => contract - cost
export const grossMargin = (contract: number, profit: number) => (contract > 0 ? safe((profit / contract) * 100) : 0)
export const share = (part: number, total: number) => (total > 0 ? safe((part / total) * 100) : 0)

export const itemAmount = (i: BoqLine) => i.qty * i.rate
export const itemRemaining = (i: BoqLine) => i.qty - i.verified
export const itemCompletedValue = (i: BoqLine) => i.verified * i.rate
export const itemProgress = (i: BoqLine) => (i.qty > 0 ? safe((i.verified / i.qty) * 100) : 0)
export const boqTotal = (items: BoqLine[]) => sum(items.map(itemAmount))
// Value-weighted, not an average of item percentages.
export const boqProgress = (items: BoqLine[]) => {
  const total = boqTotal(items)
  return total > 0 ? safe((sum(items.map(itemCompletedValue)) / total) * 100) : 0
}

export const agreementBalance = (agreed: number, recorded: number) => agreed - recorded
