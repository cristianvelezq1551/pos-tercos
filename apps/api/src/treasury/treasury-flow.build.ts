import { netOfDeliveryFee, roundMoney } from '@pos-tercos/domain';
import type {
  FlowEntry,
  FlowInvoiceLine,
  FlowOutflowGroup,
  FlowOutflowKind,
  FlowSalesDay,
  FlowTreasuryMovement,
  PocketAmounts,
} from '@pos-tercos/types';
import { ymdLocal } from '../common/local-dates';

/**
 * Piezas PURAS del flujo del mes: reciben filas ya leídas (montos en número) y
 * arman lo que muestra la pantalla. Sin IO, para poder probarlas sin base.
 *
 * Las reglas de QUÉ cuenta (estados, fechas, bolsillo) viven en la lectura y
 * espejan `TreasuryService.getSummary`; acá solo se agrupa y se suma.
 */

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function pocketAmounts(cash: number, bank: number): PocketAmounts {
  return { cash: roundMoney(cash), bank: roundMoney(bank), total: roundMoney(cash + bank) };
}

// ── Ventas ──────────────────────────────────────────────────────────────

export interface SalePaymentRow {
  saleId: string;
  paidAt: Date;
  method: string;
  amount: number;
  saleTotal: number;
  deliveryFee: number;
}

export interface SalesFlow extends PocketAmounts {
  count: number;
  days: FlowSalesDay[];
}

/**
 * Ventas del mes por día local. Cada pago va NETO de su parte del envío
 * (§7.v30) y al bolsillo de su método — la misma cuenta que el saldo.
 */
export function salesByDay(rows: SalePaymentRow[]): SalesFlow {
  const days = new Map<string, { cash: number; bank: number; sales: Set<string> }>();
  let cash = 0;
  let bank = 0;
  const sales = new Set<string>();
  for (const r of rows) {
    const v = netOfDeliveryFee(r.amount, r.saleTotal, r.deliveryFee);
    const key = ymdLocal(r.paidAt);
    const day = days.get(key) ?? { cash: 0, bank: 0, sales: new Set<string>() };
    if (r.method === 'CASH') {
      day.cash += v;
      cash += v;
    } else {
      day.bank += v;
      bank += v;
    }
    day.sales.add(r.saleId);
    sales.add(r.saleId);
    days.set(key, day);
  }
  const list = Array.from(days.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, d]) => ({ date, count: d.sales.size, ...pocketAmounts(d.cash, d.bank) }));
  return { ...pocketAmounts(cash, bank), count: sales.size, days: list };
}

// ── Salidas ─────────────────────────────────────────────────────────────

interface PaidRow {
  id: string;
  paidAt: Date;
  cash: number;
  bank: number;
  note: string | null;
}

function entryBase(row: PaidRow): Pick<FlowEntry, 'id' | 'at' | 'note' | 'cash' | 'bank' | 'total'> {
  return { id: row.id, at: row.paidAt.toISOString(), note: row.note, ...pocketAmounts(row.cash, row.bank) };
}

export interface InvoiceRow extends PaidRow {
  supplierName: string | null;
  invoiceNumber: string | null;
  freight: number;
  lines: FlowInvoiceLine[];
}

export function invoiceEntry(row: InvoiceRow): FlowEntry {
  const supplier = row.supplierName?.trim() || 'Sin proveedor';
  const base = entryBase(row);
  const linesTotal = row.lines.reduce((a, l) => a + l.total, 0);
  return {
    ...base,
    kind: 'INVOICE',
    title: supplier,
    detail: row.invoiceNumber ? `Factura ${row.invoiceNumber}` : null,
    group: supplier,
    href: `/invoices/${row.id}`,
    lines: row.lines,
    freight: roundMoney(row.freight),
    // Lo que se pagó y no explican los renglones ni el domicilio: redondeos de
    // la factura. Se muestra para que el detalle sume exacto lo que salió.
    rounding: roundMoney(base.total - linesTotal - row.freight),
  };
}

export type FixedFrequency = 'MONTHLY' | 'ANNUAL' | 'ONE_TIME';

export interface FixedPaymentRow extends PaidRow {
  name: string;
  category: string;
  frequency: FixedFrequency;
  periodYear: number;
  periodMonth: number;
  /** Nota del costo/gasto mismo (no del pago): en un gasto único suele decir qué fue. */
  costNote: string | null;
}

function fixedPeriodLabel(row: FixedPaymentRow): string | null {
  if (row.frequency === 'ANNUAL') return `Año ${row.periodYear}`;
  if (row.frequency === 'MONTHLY') return `Mes de ${MONTHS[row.periodMonth - 1]} ${row.periodYear}`;
  return null;
}

export function fixedEntry(row: FixedPaymentRow): FlowEntry {
  const category = row.category?.trim() || 'Otros';
  const oneTime = row.frequency === 'ONE_TIME';
  return {
    ...entryBase(row),
    kind: oneTime ? 'ONE_TIME' : 'FIXED_COST',
    title: row.name,
    detail: fixedPeriodLabel(row),
    group: category,
    href: '/finanzas/costos-fijos',
    // Un gasto único sin nota en el pago: la del gasto mismo suele decir qué fue.
    note: row.note ?? (oneTime ? row.costNote : null),
  };
}

export interface PayrollRow extends PaidRow {
  personName: string;
  /** Fecha-solo (medianoche UTC): inicio de la semana o del período pagado. */
  periodStart: Date;
}

function dayLabel(dateOnly: Date): string {
  return `${dateOnly.getUTCDate()} ${MONTHS[dateOnly.getUTCMonth()]}`;
}

export function payrollWeekEntry(row: PayrollRow): FlowEntry {
  return {
    ...entryBase(row),
    kind: 'PAYROLL_WEEK',
    title: row.personName,
    detail: `Semana del ${dayLabel(row.periodStart)}`,
    group: row.personName,
    href: '/workers/semana',
  };
}

export function payrollPeriodEntry(row: PayrollRow): FlowEntry {
  return {
    ...entryBase(row),
    kind: 'PAYROLL_PERIOD',
    title: row.personName,
    detail: `Período desde el ${dayLabel(row.periodStart)}`,
    group: row.personName,
    href: '/workers/semana',
  };
}

export interface PayableRow extends PaidRow {
  beneficiary: string;
  description: string;
  isExpense: boolean;
}

export function payableEntry(row: PayableRow): FlowEntry {
  const beneficiary = row.beneficiary.trim() || 'Sin beneficiario';
  return {
    ...entryBase(row),
    kind: 'PAYABLE',
    title: beneficiary,
    detail: row.description || null,
    group: beneficiary,
    href: '/finanzas/compromisos',
    isExpense: row.isExpense,
  };
}

const GROUP_OF: Record<FlowEntry['kind'], { kind: FlowOutflowKind; label: string } | null> = {
  INVOICE: { kind: 'INVENTORY', label: 'Inventario' },
  PAYROLL_WEEK: { kind: 'PAYROLL', label: 'Nómina' },
  PAYROLL_PERIOD: { kind: 'PAYROLL', label: 'Nómina' },
  ONE_TIME: { kind: 'ONE_TIME', label: 'Gastos únicos' },
  PAYABLE: { kind: 'PAYABLES', label: 'Compromisos pagados' },
  // Cada categoría de costo fijo recurrente es su propio destino.
  FIXED_COST: null,
};

function destinationOf(e: FlowEntry): { key: string; kind: FlowOutflowKind; label: string } {
  const g = GROUP_OF[e.kind];
  if (g) return { key: g.kind, ...g };
  return { key: `FIXED:${e.group}`, kind: 'FIXED', label: e.group };
}

/**
 * Agrupa los pagos por destino de la plata. Los destinos van de mayor a menor
 * (así se lee el puente) y sus pagos en orden de fecha.
 */
export function groupOutflows(entries: FlowEntry[]): FlowOutflowGroup[] {
  const groups = new Map<string, FlowOutflowGroup>();
  for (const e of entries) {
    const d = destinationOf(e);
    const g = groups.get(d.key) ?? { ...d, cash: 0, bank: 0, total: 0, entries: [] };
    g.cash += e.cash;
    g.bank += e.bank;
    g.entries.push(e);
    groups.set(d.key, g);
  }
  return Array.from(groups.values())
    .map((g) => ({
      ...g,
      ...pocketAmounts(g.cash, g.bank),
      entries: [...g.entries].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)),
    }))
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

// ── Movimientos manuales de tesorería ───────────────────────────────────

export interface TreasuryFlowSplit {
  adjustments: PocketAmounts & { items: FlowTreasuryMovement[] };
  transfers: { cashToBank: number; bankToCash: number; items: FlowTreasuryMovement[] };
}

export function splitTreasuryMovements(items: FlowTreasuryMovement[]): TreasuryFlowSplit {
  let cashAdj = 0;
  let bankAdj = 0;
  let cashToBank = 0;
  let bankToCash = 0;
  const adjustments: FlowTreasuryMovement[] = [];
  const transfers: FlowTreasuryMovement[] = [];
  for (const m of items) {
    if (m.kind === 'TRANSFER') {
      transfers.push(m);
      // Igual que el saldo: el origen decide la salida y el destino la entrada.
      if (m.fromPocket === 'EFECTIVO' && m.toPocket !== 'EFECTIVO') cashToBank += m.amount;
      if (m.fromPocket !== 'EFECTIVO' && m.toPocket === 'EFECTIVO') bankToCash += m.amount;
    } else {
      adjustments.push(m);
      if (m.pocket === 'EFECTIVO') cashAdj += m.amount;
      else bankAdj += m.amount;
    }
  }
  return {
    adjustments: { ...pocketAmounts(cashAdj, bankAdj), items: adjustments },
    transfers: { cashToBank: roundMoney(cashToBank), bankToCash: roundMoney(bankToCash), items: transfers },
  };
}

// ── Saldos ──────────────────────────────────────────────────────────────

/** Lo que movió un tramo de tiempo, por bolsillo. Misma forma que el saldo. */
export interface PocketDelta {
  cash: number;
  bank: number;
}

/**
 * Cierre = apertura + ventas + ajustes − pagos ± traspasos, por bolsillo.
 * Es la identidad de `breakdown()` en `TreasuryService`, aplicada al mes.
 */
export function monthDelta(
  income: PocketAmounts,
  adjustments: PocketAmounts,
  outflows: PocketAmounts,
  transfers: { cashToBank: number; bankToCash: number },
): PocketDelta {
  return {
    cash: income.cash + adjustments.cash - outflows.cash - transfers.cashToBank + transfers.bankToCash,
    bank: income.bank + adjustments.bank - outflows.bank + transfers.cashToBank - transfers.bankToCash,
  };
}

export function applyDelta(base: PocketAmounts, delta: PocketDelta): PocketAmounts {
  return pocketAmounts(base.cash + delta.cash, base.bank + delta.bank);
}
