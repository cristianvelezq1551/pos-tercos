import { roundCost, roundMoney } from '@pos-tercos/domain';
import type { SupplierMonthSpend, SupplierPriceChange, SupplierTopItem } from '@pos-tercos/types';
import { ymdLocal } from '../common/local-dates';

/**
 * Cálculos puros del resumen de compras a un proveedor. Sin Prisma: el service
 * lee y esto decide, para poder probarlo con casos escritos a mano.
 */

/** Por debajo de esto el costo "no se movió": redondeos de una factura a otra. */
export const MIN_PRICE_CHANGE_PCT = 1;
/** Por encima, el salto casi siempre es una unidad mal cargada, no un alza. */
export const SUSPICIOUS_PRICE_CHANGE_PCT = 150;
export const MONTHS_SHOWN = 6;
export const TOP_ITEMS_SHOWN = 5;
const MS_PER_DAY = 86_400_000;

/** Una entrada de inventario de una factura confirmada de ese proveedor. */
export interface PurchaseLine {
  invoiceId: string;
  invoiceAt: Date;
  /** Identidad del stockable (INGREDIENT:id / PRODUCT:id). */
  key: string;
  name: string;
  unitPurchase: string;
  /** Unidades de inventario por unidad de compra. */
  conversionFactor: number;
  delta: number;
  /** Costo por unidad de INVENTARIO, como lo guarda el movimiento. */
  unitCost: number;
}

interface InvoiceCost {
  at: Date;
  cost: number;
}

/** Costo promedio por unidad de inventario de cada factura, de la más vieja a la última. */
function costsPerInvoice(lines: PurchaseLine[]): InvoiceCost[] {
  const byInvoice = new Map<string, { at: Date; qty: number; value: number }>();
  for (const l of lines) {
    const acc = byInvoice.get(l.invoiceId) ?? { at: l.invoiceAt, qty: 0, value: 0 };
    acc.qty += l.delta;
    acc.value += l.delta * l.unitCost;
    byInvoice.set(l.invoiceId, acc);
  }
  return [...byInvoice.values()]
    .filter((a) => a.qty > 0)
    .map((a) => ({ at: a.at, cost: a.value / a.qty }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * Compara, por producto, la última factura contra la anterior. El % no depende
 * del factor de conversión (multiplica los dos costos por igual), así que un
 * factor que se corrigió después no inventa un cambio.
 */
export function computePriceChanges(lines: PurchaseLine[]): {
  changes: SupplierPriceChange[];
  unchangedCount: number;
} {
  const byItem = new Map<string, PurchaseLine[]>();
  for (const l of lines) byItem.set(l.key, [...(byItem.get(l.key) ?? []), l]);
  const changes: SupplierPriceChange[] = [];
  let unchangedCount = 0;
  for (const itemLines of byItem.values()) {
    const costs = costsPerInvoice(itemLines);
    const previous = costs.at(-2);
    const last = costs.at(-1);
    if (!previous || !last || previous.cost <= 0) continue;
    const changePct = ((last.cost - previous.cost) / previous.cost) * 100;
    if (Math.abs(changePct) < MIN_PRICE_CHANGE_PCT) {
      unchangedCount += 1;
      continue;
    }
    const { name, unitPurchase, conversionFactor } = itemLines[0]!;
    changes.push({
      name,
      unit: unitPurchase,
      previousCost: roundCost(previous.cost * conversionFactor),
      lastCost: roundCost(last.cost * conversionFactor),
      changePct: Math.round(changePct * 10) / 10,
      lastAt: last.at.toISOString(),
      suspicious: Math.abs(changePct) > SUSPICIOUS_PRICE_CHANGE_PCT,
    });
  }
  return { changes: sortChanges(changes), unchangedCount };
}

/** Primero los cambios creíbles, del más grande al más chico; los sospechosos al final. */
function sortChanges(changes: SupplierPriceChange[]): SupplierPriceChange[] {
  return [...changes].sort((a, b) => {
    if (a.suspicious !== b.suspicious) return a.suspicious ? 1 : -1;
    return Math.abs(b.changePct) - Math.abs(a.changePct);
  });
}

/** Días calendario locales entre dos YYYY-MM-DD. */
function daysBetweenYmd(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty!, tm! - 1, td!) - Date.UTC(fy!, fm! - 1, fd!)) / MS_PER_DAY);
}

/** Días calendario locales desde `at` hasta `now` (0 = hoy). */
export function daysSince(at: Date, now: Date): number {
  return Math.max(0, daysBetweenYmd(ymdLocal(at), ymdLocal(now)));
}

/**
 * Cada cuántos días se le compra, contando DÍAS de compra distintos: dos
 * facturas del mismo día son una sola visita, no "cada 0 días".
 */
export function averageDaysBetween(dates: Date[]): number | null {
  const days = [...new Set(dates.map((d) => ymdLocal(d)))].sort();
  if (days.length < 2) return null;
  const span = daysBetweenYmd(days[0]!, days.at(-1)!);
  return Math.round((span / (days.length - 1)) * 10) / 10;
}

/** YYYY-MM de los últimos `count` meses locales, el más viejo primero. */
function lastMonths(now: Date, count: number): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(ymdLocal(d).slice(0, 7));
  }
  return out;
}

/** Lo comprado por mes (fecha de registro de la factura), con los meses sin compra en 0. */
export function monthlySpend(
  invoices: { at: Date; total: number }[],
  now: Date,
  count = MONTHS_SHOWN,
): SupplierMonthSpend[] {
  const months = lastMonths(now, count);
  const totals = new Map(months.map((m) => [m, 0]));
  for (const inv of invoices) {
    const month = ymdLocal(inv.at).slice(0, 7);
    if (totals.has(month)) totals.set(month, totals.get(month)! + inv.total);
  }
  return months.map((month) => ({ month, total: roundMoney(totals.get(month)!) }));
}

/** Los productos en los que más plata se le ha dejado a ese proveedor. */
export function topItems(
  items: { key: string; name: string; total: number }[],
  limit = TOP_ITEMS_SHOWN,
): SupplierTopItem[] {
  const byKey = new Map<string, SupplierTopItem>();
  for (const it of items) {
    const acc = byKey.get(it.key) ?? { name: it.name, total: 0 };
    acc.total += it.total;
    byKey.set(it.key, acc);
  }
  return [...byKey.values()]
    .map((t) => ({ name: t.name, total: roundMoney(t.total) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}
