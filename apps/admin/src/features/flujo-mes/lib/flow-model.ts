import {
  pocketLabelOf,
  type FlowEntry,
  type FlowOutflowGroup,
  type FlowOutflowKind,
  type Pocket,
  type TreasuryMonthFlow,
} from '@pos-tercos/types';
import { filtrarPorTexto } from '../../../lib/buscar';

/**
 * Lógica pura de la pantalla "Flujo del mes": el puente de la plata, los
 * bolsillos y los filtros del detalle. Sin React, para poder probarla.
 */

/** Qué se abre al tocar una línea. */
export type FlowOpen =
  | { kind: 'sales' }
  | { kind: 'adjustments' }
  | { kind: 'transfers' }
  | { kind: 'outflows' }
  | { kind: 'group'; key: string }
  | { kind: 'drawer' };

export type BridgeTone = 'base' | 'in' | 'out' | 'end' | 'pending' | 'free';

export interface BridgeRow {
  id: string;
  label: string;
  value: number;
  tone: BridgeTone;
  /** Tramo de la barra: desde dónde hasta dónde lleva el saldo. */
  start: number;
  end: number;
  open?: FlowOpen;
}

/** Cómo se llama el día del cierre: el mes en curso todavía no cierra. */
export function closingLabel(flow: TreasuryMonthFlow): string {
  return flow.status === 'IN_PROGRESS' ? 'Tienes hoy' : 'Cerró con';
}

/** Cómo arrancó: el día 1 o, si tesorería empezó a mitad de mes, ese día. */
export function openingLabel(flow: TreasuryMonthFlow): string {
  if (flow.coverage === 'FROM_ANCHOR' && flow.anchorDate) {
    const day = Number(flow.anchorDate.slice(8, 10));
    return `Arrancó el ${day} (inicio de tesorería)`;
  }
  return 'Arrancó el mes';
}

/**
 * El puente: apertura → + ventas → ± ajustes → − cada destino → cierre, y en
 * el mes en curso, − lo que está por pagar → lo que quedaría libre. Los
 * traspasos no van: mueven plata entre bolsillos sin cambiar el total.
 */
export function bridgeRows(flow: TreasuryMonthFlow): BridgeRow[] {
  if (!flow.opening || !flow.closing) return [];
  const rows: BridgeRow[] = [];
  let run = flow.opening.total;
  rows.push({ id: 'open', label: openingLabel(flow), value: run, tone: 'base', start: 0, end: run });
  const step = (id: string, label: string, value: number, tone: BridgeTone, open?: FlowOpen) => {
    rows.push({ id, label, value, tone, start: run, end: run + value, open });
    run += value;
  };
  step('sales', '+ Ventas', flow.income.total, 'in', { kind: 'sales' });
  if (flow.adjustments.total !== 0) {
    const label = flow.adjustments.total > 0 ? '+ Ajustes de tesorería' : '− Ajustes de tesorería';
    step('adj', label, flow.adjustments.total, flow.adjustments.total > 0 ? 'in' : 'out', {
      kind: 'adjustments',
    });
  }
  for (const g of flow.outflows.groups) {
    step(`g:${g.key}`, `− ${g.label}`, -g.total, 'out', { kind: 'group', key: g.key });
  }
  const close = flow.closing.total;
  rows.push({ id: 'close', label: closingLabel(flow), value: close, tone: 'end', start: 0, end: close });
  if (flow.pending && flow.pending.total > 0) {
    rows.push({
      id: 'pending',
      label: '− Por pagar hoy',
      value: -flow.pending.total,
      tone: 'pending',
      start: close,
      end: close - flow.pending.total,
    });
    rows.push({ id: 'free', label: '= Quedaría libre', value: flow.pending.freeAfter, tone: 'free', start: 0, end: flow.pending.freeAfter });
  }
  return rows;
}

/** Escala común del puente: posición (0-100) de un monto en la barra. */
export function bridgeScale(rows: BridgeRow[]): (v: number) => number {
  const lo = Math.min(0, ...rows.map((r) => Math.min(r.start, r.end)));
  const hi = Math.max(0, ...rows.map((r) => Math.max(r.start, r.end)));
  const span = hi - lo || 1;
  return (v) => ((v - lo) / span) * 100;
}

export interface PocketRow {
  label: string;
  cash: number;
  bank: number;
  open?: FlowOpen;
  strong?: boolean;
}

/**
 * Las mismas cuentas del puente, partidas por bolsillo: cada fila trae el
 * efectivo y la cuenta, y cada columna cuadra sola hasta el cierre.
 */
export function pocketRows(flow: TreasuryMonthFlow): PocketRow[] {
  if (!flow.opening || !flow.closing) return [];
  const t = flow.transfers;
  const adj = flow.adjustments;
  const rows: PocketRow[] = [
    { label: 'Arrancó', cash: flow.opening.cash, bank: flow.opening.bank },
    { label: '+ Ventas', cash: flow.income.cash, bank: flow.income.bank, open: { kind: 'sales' } },
    { label: '− Pagos', cash: -flow.outflows.cash, bank: -flow.outflows.bank, open: { kind: 'outflows' } },
  ];
  // Se decide por el MONTO, no por cuántos movimientos hay: si una fila con
  // plata se escondiera, el bolsillo dejaría de cuadrar a la vista.
  if (t.items.length > 0 || t.cashToBank !== 0 || t.bankToCash !== 0) {
    rows.push({
      label: '± Traspasos',
      cash: t.bankToCash - t.cashToBank,
      bank: t.cashToBank - t.bankToCash,
      open: { kind: 'transfers' },
    });
  }
  if (adj.items.length > 0 || adj.cash !== 0 || adj.bank !== 0) {
    rows.push({ label: '± Ajustes', cash: adj.cash, bank: adj.bank, open: { kind: 'adjustments' } });
  }
  rows.push({ label: closingLabel(flow), cash: flow.closing.cash, bank: flow.closing.bank, strong: true });
  return rows;
}

/** Porcentaje entero de `part` sobre `whole`, o null si no tiene sentido. */
export function share(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return Math.round((part / whole) * 100);
}

// ── Detalle de pagos ─────────────────────────────────────────────────────

export type PocketFilter = 'all' | Pocket;

/** Un pago "sale" de un bolsillo si algo de su monto salió de ahí. */
export function matchesPocket(e: { cash: number; bank: number }, filter: PocketFilter): boolean {
  if (filter === 'all') return true;
  return filter === 'EFECTIVO' ? e.cash > 0 : e.bank > 0;
}

export function entryPocketLabel(e: FlowEntry): string | null {
  return pocketLabelOf({ cashAmount: e.cash, bankAmount: e.bank });
}

function entryText(e: FlowEntry): string {
  const lines = e.lines?.map((l) => l.name).join(' ') ?? '';
  return [e.title, e.detail, e.group, e.note, lines].filter(Boolean).join(' ');
}

export function filterEntries(entries: FlowEntry[], query: string, pocket: PocketFilter): FlowEntry[] {
  return filtrarPorTexto(entries, query, entryText).filter((e) => matchesPocket(e, pocket));
}

/** De quién o de qué se agrupan los pagos de un destino en el detalle. */
const SUBGROUP_NOUN: Record<FlowOutflowKind, string> = {
  INVENTORY: 'proveedor',
  PAYROLL: 'persona',
  FIXED: 'concepto',
  ONE_TIME: 'categoría',
  PAYABLES: 'beneficiario',
};

export function subgroupNoun(kind: FlowOutflowKind | null): string {
  return kind ? SUBGROUP_NOUN[kind] : 'destino';
}

/** La clave de agrupación de un pago dentro de su destino. */
export function subgroupOf(e: FlowEntry, kind: FlowOutflowKind | null, destination?: string): string {
  if (kind === null) return destination ?? e.group;
  // Dentro de una categoría de costo fijo todos comparten categoría: lo que
  // distingue es el concepto (Luz, Agua…).
  return kind === 'FIXED' ? e.title : e.group;
}

export interface Subgroup {
  name: string;
  total: number;
  count: number;
}

export function subgroups(
  entries: FlowEntry[],
  kind: FlowOutflowKind | null,
  destinationOf?: (e: FlowEntry) => string,
): Subgroup[] {
  const map = new Map<string, Subgroup>();
  for (const e of entries) {
    const name = subgroupOf(e, kind, destinationOf?.(e));
    const s = map.get(name) ?? { name, total: 0, count: 0 };
    s.total += e.total;
    s.count += 1;
    map.set(name, s);
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export type EntrySort = 'date' | 'amount';

export function sortEntries(entries: FlowEntry[], sort: EntrySort): FlowEntry[] {
  const copy = [...entries];
  if (sort === 'amount') return copy.sort((a, b) => b.total - a.total || a.at.localeCompare(b.at));
  return copy.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

/** Para "todo lo que salió": cada pago con el nombre de su destino. */
export function destinationIndex(groups: FlowOutflowGroup[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const g of groups) for (const e of g.entries) m.set(e.id, g.label);
  return m;
}

export function sumOf<T>(rows: T[], pick: (r: T) => number): number {
  return rows.reduce((a, r) => a + pick(r), 0);
}

// ── Vista "por insumo" (solo facturas) ───────────────────────────────────

/** "Unidades", "und" y "unidad" son la misma unidad: si no, el insumo se parte en dos filas. */
export function normalizeUnit(unit: string): string {
  const u = unit.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (u === 'und' || u === 'un' || u === 'u') return 'unidad';
  if (u.endsWith('des') && u.length > 4) return u.slice(0, -2);
  if (u.endsWith('s') && u.length > 3) return u.slice(0, -1);
  return u;
}

export interface ItemBought {
  name: string;
  unit: string;
  quantity: number;
  total: number;
  invoices: number;
}

/** Lo comprado en el mes por insumo, sumando todas las facturas. */
export function itemsBought(entries: FlowEntry[]): ItemBought[] {
  const map = new Map<string, ItemBought & { ids: Set<string> }>();
  for (const e of entries) {
    for (const l of e.lines ?? []) {
      const key = `${l.name.trim().toLowerCase()}|${normalizeUnit(l.unit)}`;
      const it = map.get(key) ?? { name: l.name, unit: l.unit, quantity: 0, total: 0, invoices: 0, ids: new Set() };
      it.quantity += l.quantity;
      it.total += l.total;
      it.ids.add(e.id);
      map.set(key, it);
    }
  }
  return Array.from(map.values())
    .map(({ ids, ...it }) => ({ ...it, invoices: ids.size }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}
