import { Injectable } from '@nestjs/common';
import { netOfDeliveryFee, roundMoney } from '@pos-tercos/domain';
import {
  NON_REVENUE_SALE_STATUSES,
  type FlowCoverage,
  type FlowDrawerMovement,
  type FlowEntry,
  type FlowMonthStatus,
  type FlowTreasuryMovement,
  type Pocket,
  type PocketAmounts,
  type TreasuryMonthFlow,
} from '@pos-tercos/types';
import type { SaleStatus } from '@prisma/client';
import { BusinessConfigService } from '../business-config/business-config.service';
import { localMidnightOfYmd } from '../common/local-dates';
import { PrismaService } from '../prisma/prisma.service';
import { WorkersService } from '../workers/workers.service';
import {
  applyDelta,
  fixedEntry,
  groupOutflows,
  invoiceEntry,
  monthDelta,
  payableEntry,
  payrollPeriodEntry,
  payrollWeekEntry,
  pocketAmounts,
  salesByDay,
  splitTreasuryMovements,
  type FixedFrequency,
  type PocketDelta,
} from './treasury-flow.build';
import { TreasuryService } from './treasury.service';

// Mismo filtro que el saldo: CANCELADO_SIN_REEMBOLSO sí cuenta como ingreso.
const EXCLUDED_SALE_STATUS: SaleStatus[] = [...NON_REVENUE_SALE_STATUSES];

/** Ventana [desde, hasta] de un tramo, con el borde final incluido o no. */
interface Range {
  gte: Date;
  lt?: Date;
  lte?: Date;
}

/**
 * Flujo del mes — solo lectura. Reconstruye cómo se movieron los dos bolsillos
 * de tesorería en un mes, con el detalle de cada pago.
 *
 * ⚠️ Lee las MISMAS fuentes con los MISMOS filtros que
 * `TreasuryService.getSummary` (que NO se toca: funciona y otras pantallas
 * dependen de él). Si una de las dos cambia lo que cuenta, la otra tiene que
 * cambiar igual: `treasury-month-flow.e2e-spec.ts` falla si el cierre del mes
 * en curso deja de ser el saldo de Tesorería.
 */
@Injectable()
export class TreasuryFlowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly treasury: TreasuryService,
    private readonly businessConfig: BusinessConfigService,
    private readonly workers: WorkersService,
  ) {}

  async getMonthFlow(year: number, month1: number, now = new Date()): Promise<TreasuryMonthFlow> {
    const cfg = await this.treasury.getConfig();
    const anchor = cfg.anchorDate ? localMidnightOfYmd(cfg.anchorDate) : new Date(0);
    const { from, to } = await this.businessConfig.getBusinessMonthWindow(year, month1);
    const status = monthStatus(from, to, now);
    const head = {
      year,
      month: month1,
      from: from.toISOString(),
      to: to.toISOString(),
      asOf: now.toISOString(),
      status,
      anchorDate: cfg.anchorDate,
    };
    if (to < anchor) return { ...head, ...emptyFlow('BEFORE_ANCHOR') };

    const start = from < anchor ? anchor : from;
    const coverage: FlowCoverage = from < anchor ? 'FROM_ANCHOR' : 'FULL';
    const [before, month, drawer] = await Promise.all([
      this.deltaBetween({ gte: anchor, lt: start }),
      this.loadMonth({ gte: start, lte: to }),
      this.loadDrawer({ gte: start, lte: to }),
    ]);
    const opening = applyDelta(pocketAmounts(cfg.initialCash, cfg.initialBank), before);
    const closing = applyDelta(
      opening,
      monthDelta(month.income, month.adjustments, month.outflows, month.transfers),
    );
    const pending = status === 'IN_PROGRESS' ? await this.pending(closing) : null;
    return { ...head, coverage, opening, closing, ...month, pending, drawer };
  }

  // ── Apertura: todo lo que movió tesorería entre el ancla y el día 1 ──────

  private async deltaBetween(range: Range): Promise<PocketDelta> {
    if (!(range.lt && range.gte < range.lt)) return { cash: 0, bank: 0 };
    const [income, expenses, movements] = await Promise.all([
      this.incomeDelta(range),
      this.expenseDelta(range),
      this.prisma.treasuryMovement.findMany({
        where: { status: 'ACTIVE', occurredAt: range },
        select: { kind: true, fromPocket: true, toPocket: true, pocket: true, amount: true },
      }),
    ]);
    const split = splitTreasuryMovements(
      movements.map((m) => ({
        id: '',
        kind: m.kind,
        at: '',
        fromPocket: m.fromPocket,
        toPocket: m.toPocket,
        pocket: m.pocket,
        amount: Number(m.amount),
        reason: '',
        actorName: null,
      })),
    );
    return monthDelta(income, split.adjustments, expenses, split.transfers);
  }

  private async incomeDelta(range: Range): Promise<PocketAmounts> {
    const rows = await this.prisma.salePayment.findMany({
      where: { sale: { paidAt: { ...range, not: null }, status: { notIn: EXCLUDED_SALE_STATUS } } },
      select: { method: true, amount: true, sale: { select: { total: true, deliveryFee: true } } },
    });
    let cash = 0;
    let bank = 0;
    for (const r of rows) {
      const v = netOfDeliveryFee(Number(r.amount), Number(r.sale.total), Number(r.sale.deliveryFee ?? 0));
      if (r.method === 'CASH') cash += v;
      else bank += v;
    }
    return pocketAmounts(cash, bank);
  }

  private async expenseDelta(range: Range): Promise<PocketAmounts> {
    const sum = { _sum: { cashAmount: true, bankAmount: true } } as const;
    const [inv, fc, pq, pw, pa] = await Promise.all([
      this.prisma.invoice.aggregate({
        where: { paymentStatus: 'PAID', paidAt: range },
        _sum: { paymentCashAmount: true, paymentBankAmount: true },
      }),
      this.prisma.fixedCostPayment.aggregate({ where: { paidAt: range }, ...sum }),
      this.prisma.payrollPayment.aggregate({ where: { status: 'PAID', resolvedAt: range }, ...sum }),
      this.prisma.payrollWeekPayment.aggregate({ where: { status: 'PAID', paidAt: range }, ...sum }),
      this.prisma.payableCommitment.aggregate({ where: { status: 'PAID', paidAt: range }, ...sum }),
    ]);
    const others = [fc, pq, pw, pa];
    const cash =
      Number(inv._sum.paymentCashAmount ?? 0) + others.reduce((a, r) => a + Number(r._sum.cashAmount ?? 0), 0);
    const bank =
      Number(inv._sum.paymentBankAmount ?? 0) + others.reduce((a, r) => a + Number(r._sum.bankAmount ?? 0), 0);
    return pocketAmounts(cash, bank);
  }

  // ── El mes, con detalle ─────────────────────────────────────────────────

  private async loadMonth(range: Range): Promise<MonthParts> {
    const [sales, entries, movements] = await Promise.all([
      this.loadSales(range),
      this.loadOutflowEntries(range),
      this.loadTreasuryMovements(range),
    ]);
    const groups = groupOutflows(entries);
    const outflows = pocketAmounts(
      entries.reduce((a, e) => a + e.cash, 0),
      entries.reduce((a, e) => a + e.bank, 0),
    );
    const split = splitTreasuryMovements(movements);
    return {
      income: sales,
      adjustments: split.adjustments,
      transfers: split.transfers,
      outflows: { ...outflows, count: entries.length, groups },
    };
  }

  private async loadSales(range: Range): Promise<MonthParts['income']> {
    const rows = await this.prisma.salePayment.findMany({
      where: { sale: { paidAt: { ...range, not: null }, status: { notIn: EXCLUDED_SALE_STATUS } } },
      select: {
        method: true,
        amount: true,
        sale: { select: { id: true, paidAt: true, total: true, deliveryFee: true } },
      },
    });
    return salesByDay(
      rows.map((r) => ({
        saleId: r.sale.id,
        paidAt: r.sale.paidAt!,
        method: r.method,
        amount: Number(r.amount),
        saleTotal: Number(r.sale.total),
        deliveryFee: Number(r.sale.deliveryFee ?? 0),
      })),
    );
  }

  private async loadOutflowEntries(range: Range): Promise<FlowEntry[]> {
    const parts = await Promise.all([
      this.loadInvoices(range),
      this.loadFixedCosts(range),
      this.loadPayroll(range),
      this.loadPayables(range),
    ]);
    return parts.flat();
  }

  private async loadInvoices(range: Range): Promise<FlowEntry[]> {
    const rows = await this.prisma.invoice.findMany({
      where: { paymentStatus: 'PAID', paidAt: range },
      select: {
        id: true,
        paidAt: true,
        invoiceNumber: true,
        freightAmount: true,
        paymentCashAmount: true,
        paymentBankAmount: true,
        paymentNote: true,
        supplier: { select: { name: true } },
        items: {
          orderBy: { sortOrder: 'asc' },
          select: {
            descriptionRaw: true,
            quantity: true,
            unit: true,
            total: true,
            ingredient: { select: { name: true } },
            product: { select: { name: true } },
          },
        },
      },
    });
    return rows.map((r) =>
      invoiceEntry({
        id: r.id,
        paidAt: r.paidAt!,
        cash: Number(r.paymentCashAmount),
        bank: Number(r.paymentBankAmount),
        note: r.paymentNote,
        supplierName: r.supplier?.name ?? null,
        invoiceNumber: r.invoiceNumber,
        freight: Number(r.freightAmount),
        lines: r.items.map((i) => ({
          name: i.ingredient?.name ?? i.product?.name ?? i.descriptionRaw,
          quantity: Number(i.quantity),
          unit: i.unit,
          total: Number(i.total),
        })),
      }),
    );
  }

  private async loadFixedCosts(range: Range): Promise<FlowEntry[]> {
    const rows = await this.prisma.fixedCostPayment.findMany({
      where: { paidAt: range },
      select: {
        id: true,
        paidAt: true,
        periodYear: true,
        periodMonth: true,
        cashAmount: true,
        bankAmount: true,
        note: true,
        fixedCost: { select: { name: true, category: true, frequency: true, notes: true } },
      },
    });
    return rows.map((r) =>
      fixedEntry({
        id: r.id,
        paidAt: r.paidAt,
        cash: Number(r.cashAmount),
        bank: Number(r.bankAmount),
        note: r.note,
        name: r.fixedCost.name,
        category: r.fixedCost.category,
        frequency: r.fixedCost.frequency as FixedFrequency,
        periodYear: r.periodYear,
        periodMonth: r.periodMonth,
        costNote: r.fixedCost.notes,
      }),
    );
  }

  private async loadPayroll(range: Range): Promise<FlowEntry[]> {
    const select = {
      id: true,
      cashAmount: true,
      bankAmount: true,
      note: true,
      user: { select: { fullName: true } },
    } as const;
    const [weeks, periods] = await Promise.all([
      this.prisma.payrollWeekPayment.findMany({
        where: { status: 'PAID', paidAt: range },
        select: { ...select, paidAt: true, weekStart: true },
      }),
      this.prisma.payrollPayment.findMany({
        where: { status: 'PAID', resolvedAt: range },
        select: { ...select, resolvedAt: true, periodStart: true },
      }),
    ]);
    const base = (r: (typeof weeks)[number] | (typeof periods)[number]) => ({
      id: r.id,
      cash: Number(r.cashAmount),
      bank: Number(r.bankAmount),
      note: r.note,
      personName: r.user.fullName,
    });
    return [
      ...weeks.map((r) => payrollWeekEntry({ ...base(r), paidAt: r.paidAt, periodStart: r.weekStart })),
      ...periods.map((r) =>
        payrollPeriodEntry({ ...base(r), paidAt: r.resolvedAt, periodStart: r.periodStart }),
      ),
    ];
  }

  private async loadPayables(range: Range): Promise<FlowEntry[]> {
    const rows = await this.prisma.payableCommitment.findMany({
      where: { status: 'PAID', paidAt: range },
      select: {
        id: true,
        paidAt: true,
        beneficiary: true,
        description: true,
        isExpense: true,
        cashAmount: true,
        bankAmount: true,
        note: true,
      },
    });
    return rows.map((r) =>
      payableEntry({
        id: r.id,
        paidAt: r.paidAt!,
        cash: Number(r.cashAmount),
        bank: Number(r.bankAmount),
        note: r.note,
        beneficiary: r.beneficiary,
        description: r.description,
        isExpense: r.isExpense,
      }),
    );
  }

  private async loadTreasuryMovements(range: Range): Promise<FlowTreasuryMovement[]> {
    const rows = await this.prisma.treasuryMovement.findMany({
      where: { status: 'ACTIVE', occurredAt: range },
      orderBy: { occurredAt: 'asc' },
    });
    const names = await this.workers.fetchActorNames(rows.map((r) => r.actorId));
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      at: r.occurredAt.toISOString(),
      fromPocket: r.fromPocket as Pocket | null,
      toPocket: r.toPocket as Pocket | null,
      pocket: r.pocket as Pocket | null,
      amount: Number(r.amount),
      reason: r.reason,
      actorName: names.get(r.actorId ?? '') ?? null,
    }));
  }

  /**
   * Movimientos hechos a mano en Caja. Informativos: el saldo de tesorería no
   * los lee (§7.v17). Quedan fuera los que el sistema crea en pareja con un
   * traspaso (`purpose`, §7.v71), porque ese traspaso ya está en el saldo.
   */
  private async loadDrawer(range: Range): Promise<TreasuryMonthFlow['drawer']> {
    const rows = await this.prisma.cashMovement.findMany({
      where: { purpose: null, createdAt: range },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        createdAt: true,
        type: true,
        method: true,
        amount: true,
        reason: true,
        user: { select: { fullName: true } },
      },
    });
    const items: FlowDrawerMovement[] = rows.map((r) => ({
      id: r.id,
      at: r.createdAt.toISOString(),
      type: r.type,
      method: r.method,
      amount: Number(r.amount),
      reason: r.reason,
      userName: r.user.fullName,
    }));
    const sum = (t: 'IN' | 'OUT') => items.filter((i) => i.type === t).reduce((a, i) => a + i.amount, 0);
    return { inTotal: roundMoney(sum('IN')), outTotal: roundMoney(sum('OUT')), items };
  }

  /** Lo que hoy está por pagar: el mismo cálculo que muestra Tesorería. */
  private async pending(closing: PocketAmounts): Promise<TreasuryMonthFlow['pending']> {
    const summary = await this.treasury.getSummary();
    return {
      total: summary.commitmentsTotal,
      byResponsible: summary.commitmentsByResponsible,
      freeAfter: roundMoney(closing.total - summary.commitmentsTotal),
    };
  }
}

type MonthParts = Pick<TreasuryMonthFlow, 'income' | 'adjustments' | 'transfers' | 'outflows'>;

function monthStatus(from: Date, to: Date, now: Date): FlowMonthStatus {
  if (now < from) return 'FUTURE';
  if (now > to) return 'CLOSED';
  return 'IN_PROGRESS';
}

function emptyFlow(coverage: FlowCoverage): Omit<TreasuryMonthFlow, keyof MonthHead> {
  const zero = pocketAmounts(0, 0);
  return {
    coverage,
    opening: null,
    closing: null,
    income: { ...zero, count: 0, days: [] },
    adjustments: { ...zero, items: [] },
    transfers: { cashToBank: 0, bankToCash: 0, items: [] },
    outflows: { ...zero, count: 0, groups: [] },
    pending: null,
    drawer: { inTotal: 0, outTotal: 0, items: [] },
  };
}

type MonthHead = Pick<
  TreasuryMonthFlow,
  'year' | 'month' | 'from' | 'to' | 'asOf' | 'status' | 'anchorDate'
>;
