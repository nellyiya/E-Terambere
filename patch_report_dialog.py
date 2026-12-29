from pathlib import Path
import re

p = Path("src/components/ReportDialog.tsx")
s = p.read_text(encoding="utf-8")

def replace_once(old, new, label):
    global s
    if old not in s:
        raise SystemExit(f"STOP: Could not find {label}. No further changes made.")
    s = s.replace(old, new, 1)
    print("Updated:", label)

# Imports
replace_once(
"import { getProjectLaborCategories } from '../services/wages'",
"""import { getProjectLaborCategories } from '../services/wages'
import {
  getEquipmentRegister, getMaterialRegister,
  type EquipmentRegister, type MaterialRegister,
} from '../services/managementApi'""",
"register imports"
)

# Types
replace_once(
"""type Eq = {
  kind: 'Machine' | 'Truck' | 'Tool'
  name: string
  details: string
  hours: string
  sand: string
  stones: string
  received: string
  used: string
}
type Mat = { kind: 'received' | 'used'; name: string; qty: string; unit: string }""",
"""type Eq = {
  kind: 'Machine' | 'Truck' | 'Tool'
  registerId: string
  name: string
  details: string
  hours: string
  sand: string
  stones: string
  opening: string
  received: string
  used: string
}
type Mat = { kind: 'received' | 'used'; registerId: string; name: string; qty: string; unit: string }""",
"equipment/material types"
)

# Existing report state mappings
s = s.replace(
"""kind: e.kind ?? 'Machine',
    name: e.name,""",
"""kind: e.kind ?? 'Machine',
    registerId: e.equipmentRegisterId ? String(e.equipmentRegisterId) : '',
    name: e.name,""",
1
)

s = s.replace(
"""hours: n(e.hours),
    sand: n(e.tripsSand ?? 0),""",
"""hours: n(e.hours),
    opening: n(e.fuelOpening ?? 0),
    sand: n(e.tripsSand ?? 0),""",
1
)

s = s.replace(
"""kind: m.kind,
    name: m.name,""",
"""kind: m.kind,
    registerId: m.materialRegisterId ? String(m.materialRegisterId) : '',
    name: m.name,""",
1
)

# Project register queries
pattern = r"(  const \{ data: boqItems = \[\].*?\n  \}\)\n)"
m = re.search(pattern, s, re.S)

if not m:
    raise SystemExit("STOP: Could not find BOQ query.")

queries = """
  const { data: equipmentRegister = [], isLoading: equipmentLoading, error: equipmentError } = useQuery({
    queryKey: ['report-equipment-register', v.project],
    queryFn: () => getEquipmentRegister(v.project),
    enabled: !!v.project,
  })

  const { data: materialRegister = [], isLoading: materialsLoading, error: materialsError } = useQuery({
    queryKey: ['report-material-register', v.project],
    queryFn: () => getMaterialRegister(v.project),
    enabled: !!v.project,
  })
"""

s = s[:m.end()] + queries + s[m.end():]
print("Added register queries")

# Replace form validation
replace_once(
"""  if (!acts.some(a => a.description.trim().length >= 2)) {
    e.acts = 'Describe at least one piece of work done.'
  }
  if (acts.some(a => a.quantity.trim() && !(num(a.quantity) >= 0))) {
    e.acts = 'Activity quantities must be 0 or more.'
  }
  if (boq.some(w =>
    (w.boqItemId.trim() || w.quantity.trim()) &&
    (!w.boqItemId || !(num(w.quantity) > 0))
  )) {
    e.boq = 'Each BOQ row needs an item and a quantity greater than zero.'
  }
  if (eq.some(x =>
    x.name.trim().length < 2 ||
    [x.hours, x.received, x.used, x.sand, x.stones].some(t => !(num(t) >= 0))
  )) {
    e.eq = 'Equipment names and valid non-negative numbers are required.'
  }
  if (mats.some(m =>
    m.name.trim().length < 2 ||
    !m.unit.trim() ||
    !(num(m.qty) >= 0)
  )) {
    e.mats = 'Each material needs a name, quantity and unit.'
  }""",
"""  if (!initial?.activities?.length && !boq.some(w => w.boqItemId && num(w.quantity) > 0)) {
    e.boq = 'Add at least one BOQ item with a completed quantity.'
  }
  if (boq.some(w =>
    (w.boqItemId.trim() || w.quantity.trim()) &&
    (!w.boqItemId || !(num(w.quantity) > 0))
  )) {
    e.boq = 'Each BOQ row needs an item and a quantity greater than zero.'
  }
  if (eq.some(x =>
    (!x.registerId && x.name.trim().length < 2) ||
    [x.hours, x.opening, x.received, x.used, x.sand, x.stones].some(t => !(num(t) >= 0))
  )) {
    e.eq = 'Select registered equipment and enter valid non-negative numbers.'
  }
  if (mats.some(x =>
    (!x.registerId && x.name.trim().length < 2) || !(num(x.qty) >= 0)
  )) {
    e.mats = 'Select a registered material and enter a valid quantity.'
  }""",
"form validation"
)

# Update report payload
replace_once(
"""    const list = acts.map(x => x.description.trim()).filter(Boolean)

    return {""",
"""    const list = boq
      .map(w => boqItems.find(item => String(item.id) === w.boqItemId)?.description)
      .filter(Boolean) as string[]

    return {""",
"activity summary"
)

replace_once(
"""      equipment: eq.map(x => ({
        kind: x.kind,
        name: x.name.trim(),
        details: x.details.trim(),
        hours: num(x.hours),
        tripsSand: num(x.sand),
        tripsStones: num(x.stones),
        fuelReceived: num(x.received),
        fuelUsed: num(x.used),
        fuelBalance: num(x.received) - num(x.used),
      })),

      materials: mats.map(x => ({
        kind: x.kind,
        name: x.name.trim(),
        quantity: num(x.qty),
        unit: x.unit.trim(),
      })),""",
"""      equipment: eq.map(x => {
        const registered = equipmentRegister.find(r => String(r.id) === x.registerId)
        const opening = num(x.opening)
        const received = num(x.received)
        const used = num(x.used)
        return {
          kind: x.kind,
          equipmentRegisterId: x.registerId ? Number(x.registerId) : null,
          name: registered ? `${registered.name} / ${registered.plate_no}` : x.name.trim(),
          details: x.details.trim(),
          hours: num(x.hours),
          fuelOpening: opening,
          tripsSand: num(x.sand),
          tripsStones: num(x.stones),
          fuelReceived: received,
          fuelUsed: used,
          fuelBalance: opening + received - used,
        }
      }),

      materials: mats.map(x => {
        const registered = materialRegister.find(r => String(r.id) === x.registerId)
        return {
          kind: x.kind,
          materialRegisterId: x.registerId ? Number(x.registerId) : null,
          name: registered?.description ?? x.name.trim(),
          quantity: num(x.qty),
          unit: registered?.unit ?? x.unit.trim(),
        }
      }),""",
"register-linked payload"
)
# Replace Work Done and Equipment sections
start = s.find('          <Section\n            title="Work Done"')
end = s.find('          <Section\n            title="Materials Received"', start)

if start < 0 or end < 0:
    raise SystemExit("STOP: Could not locate Work Done and Equipment sections.")

sections = r'''          <Section
            title="Work Done" icon={Hammer}
            subtitle="Select contract BOQ items and enter quantities completed"
            add="Add BOQ item"
            onAdd={() => setBoq([...boq, { boqItemId: '', quantity: '' }])}
          >
            {boqLoading && <p className="text-sm text-slate-500">Loading project BOQ...</p>}
            {boqError && <p className="text-sm text-red-600">Could not load project BOQ items.</p>}
            {!boqLoading && !boqError && boqItems.length === 0 && (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                No BOQ items are registered for this project yet.
              </p>
            )}
            {boq.map((w, i) => (
              <div key={i} className="mt-3 grid grid-cols-1 items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/50 p-4 sm:grid-cols-[minmax(0,1fr)_180px_auto]">
                <Field label={`BOQ Item ${i + 1}`}>
                  <select value={w.boqItemId}
                    onChange={ev => upd(boq, setBoq, i, { boqItemId: ev.target.value })}
                    className={cls}>
                    <option value="">Select BOQ item...</option>
                    {boqItems.map(item => (
                      <option key={item.id} value={String(item.id)}>
                        {item.item_no} · {item.description} ({item.unit})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Quantity completed">
                  <input type="number" min="0" step="any" value={w.quantity}
                    onChange={ev => upd(boq, setBoq, i, { quantity: ev.target.value })}
                    className={cls} />
                </Field>
                <Remove onClick={() => drop(boq, setBoq, i)} />
              </div>
            ))}
            <Err k="boq" />
          </Section>

          <Section
            title="Equipment Used" icon={Wrench}
            subtitle="Select equipment from this project's register"
            add="Add equipment"
            onAdd={() => setEq([...eq, {
              kind: 'Machine', registerId: '', name: '', details: '',
              hours: '', sand: '0', stones: '0', opening: '0',
              received: '0', used: '0',
            }])}
          >
            {equipmentLoading && <p className="text-sm text-slate-500">Loading equipment register...</p>}
            {equipmentError && <p className="text-sm text-red-600">Could not load equipment register.</p>}
            {eq.map((x, i) => {
              const registered = equipmentRegister.find(r => String(r.id) === x.registerId)
              return (
                <div key={i} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Equipment {i + 1}</span>
                    <Remove onClick={() => drop(eq, setEq, i)} />
                  </div>
                  {!x.registerId && x.name && (
                    <p className="mb-2 text-xs text-amber-700">Previously saved equipment: {x.name}</p>
                  )}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Field label="Type">
                      <select value={x.kind}
                        onChange={ev => upd(eq, setEq, i, { kind: ev.target.value as Eq['kind'] })}
                        className={cls}>
                        <option>Machine</option><option>Truck</option><option>Tool</option>
                      </select>
                    </Field>
                    <Field label="Registered equipment">
                      <select value={x.registerId} disabled={equipmentLoading}
                        onChange={ev => {
                          const r = equipmentRegister.find(item => String(item.id) === ev.target.value)
                          upd(eq, setEq, i, {
                            registerId: ev.target.value,
                            name: r ? `${r.name} / ${r.plate_no}` : x.name,
                          })
                        }} className={cls}>
                        <option value="">Select equipment...</option>
                        {equipmentRegister.map(r => (
                          <option key={r.id} value={String(r.id)}>{r.name} / {r.plate_no}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Activity / Details">
                      <input value={x.details}
                        onChange={ev => upd(eq, setEq, i, { details: ev.target.value })}
                        placeholder="What was it used for?" className={cls} />
                    </Field>
                    <Field label="Hours used">
                      <input type="number" min="0" max="24" step="any" value={x.hours}
                        onChange={ev => upd(eq, setEq, i, { hours: ev.target.value })}
                        className={cls} />
                    </Field>
                  </div>
                  {x.kind === 'Truck' && (
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Field label="Trips (sand)">
                        <input type="number" min="0" value={x.sand}
                          onChange={ev => upd(eq, setEq, i, { sand: ev.target.value })} className={cls} />
                      </Field>
                      <Field label="Trips (stones)">
                        <input type="number" min="0" value={x.stones}
                          onChange={ev => upd(eq, setEq, i, { stones: ev.target.value })} className={cls} />
                      </Field>
                    </div>
                  )}
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <Field label="Opening balance (L)">
                      <input type="number" min="0" step="any" value={x.opening}
                        onChange={ev => upd(eq, setEq, i, { opening: ev.target.value })} className={cls} />
                    </Field>
                    <Field label="Fuel received (L)">
                      <input type="number" min="0" step="any" value={x.received}
                        onChange={ev => upd(eq, setEq, i, { received: ev.target.value })} className={cls} />
                    </Field>
                    <Field label="Fuel used (L)">
                      <input type="number" min="0" step="any" value={x.used}
                        onChange={ev => upd(eq, setEq, i, { used: ev.target.value })} className={cls} />
                    </Field>
                    <div className="rounded-xl bg-brand/5 p-3">
                      <p className="text-xs font-medium text-brand">Closing balance</p>
                      <p className="mt-2 text-sm font-semibold text-brand">
                        {num(x.opening) + num(x.received) - num(x.used)} L
                      </p>
                      <p className="mt-1 text-xs text-brand">Opening + Received − Used</p>
                    </div>
                  </div>
                </div>
              )
            })}
            <Err k="eq" />
          </Section>

'''
s = s[:start] + sections + s[end:]
print("Replaced Work Done and Equipment")

# Replace Materials Received and Materials Used sections
start = s.find('          <Section\n            title="Materials Received"')
end = s.find('          <Section\n            title="Casual Workers"', start)

if start < 0 or end < 0:
    raise SystemExit("STOP: Could not locate Materials sections.")

materials = r'''          {(['received', 'used'] as const).map(kind => (
            <Section
              key={kind}
              title={kind === 'received' ? 'Materials Received' : 'Materials Used'}
              icon={kind === 'received' ? Truck : Package}
              subtitle={kind === 'received' ? 'Materials delivered to the site' : 'Materials consumed during work'}
              add={kind === 'received' ? 'Add received' : 'Add used'}
              onAdd={() => setMats([...mats, {
                kind, registerId: '', name: '', qty: '', unit: '',
              }])}
            >
              {materialsLoading && <p className="text-sm text-slate-500">Loading materials register...</p>}
              {materialsError && <p className="text-sm text-red-600">Could not load materials register.</p>}
              {mats.filter(x => x.kind === kind).length === 0 && (
                <p className="text-xs text-slate-400">No materials {kind} added.</p>
              )}
              {mats.map((x, i) => {
                if (x.kind !== kind) return null
                const registered = materialRegister.find(r => String(r.id) === x.registerId)
                return (
                  <div key={i} className="flex flex-wrap items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                    {!x.registerId && x.name && (
                      <p className="w-full text-xs text-amber-700">Previously saved: {x.name} ({x.unit})</p>
                    )}
                    <div className="min-w-48 flex-1">
                      <Field label="Registered material">
                        <select value={x.registerId} disabled={materialsLoading}
                          onChange={ev => {
                            const r = materialRegister.find(item => String(item.id) === ev.target.value)
                            upd(mats, setMats, i, {
                              registerId: ev.target.value,
                              name: r?.description ?? x.name,
                              unit: r?.unit ?? x.unit,
                            })
                          }} className={cls}>
                          <option value="">Select material...</option>
                          {materialRegister.map(r => (
                            <option key={r.id} value={String(r.id)}>{r.description} ({r.unit})</option>
                          ))}
                        </select>
                      </Field>
                    </div>
                    <Field label="Quantity">
                      <input type="number" min="0" step="any" value={x.qty}
                        onChange={ev => upd(mats, setMats, i, { qty: ev.target.value })}
                        className={`${small} w-28`} />
                    </Field>
                    <div className="min-w-20">
                      <Field label="Unit">
                        <div className={`${small} mt-1 min-w-20 bg-slate-100`}>
                          {registered?.unit ?? x.unit ?? '—'}
                        </div>
                      </Field>
                    </div>
                    <Remove onClick={() => drop(mats, setMats, i)} />
                  </div>
                )
              })}
              <Err k="mats" />
            </Section>
          ))}

'''
s = s[:start] + materials + s[end:]
print("Replaced Materials sections")

# Remove unused type imports
s = s.replace(
"""import {
  getEquipmentRegister, getMaterialRegister,
  type EquipmentRegister, type MaterialRegister,
} from '../services/managementApi'""",
"""import {
  getEquipmentRegister, getMaterialRegister,
} from '../services/managementApi'""",
1
)

# Save the updated component
s = s.replace(
"activity: list[0]?.slice(0, 120) ?? '',",
"activity: list[0]?.slice(0, 120) ?? 'BOQ work completed',",
1
)

p.write_text(s, encoding="utf-8")
print("Saved ReportDialog.tsx successfully.")