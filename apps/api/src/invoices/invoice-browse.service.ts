import { Injectable } from '@nestjs/common';
import { matchesQuery, roundMoney } from '@pos-tercos/domain';
import type {
  InvoiceBrowseResult,
  InvoicePaymentFilter,
  InvoiceStatus,
  InvoiceStatusCounts,
  InvoiceSupplierOption,
} from '@pos-tercos/types';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { includeFull, toInvoiceDto } from './invoices.mappers';
import { daysSince } from './supplier-stats';

export interface InvoiceBrowseOptions {
  status?: InvoiceStatus;
  supplierId?: string;
  q?: string;
  payment?: InvoicePaymentFilter;
  from?: Date;
  to?: Date;
  limit: number;
}

/** Lo mínimo de cada factura para filtrar, contar y sumar sin traer todo. */
interface LightInvoice {
  id: string;
  status: InvoiceStatus;
  total: Prisma.Decimal | null;
  freightAmount: Prisma.Decimal;
  invoiceNumber: string | null;
  supplier: { name: string } | null;
  items: {
    descriptionRaw: string;
    ingredient: { name: string } | null;
    product: { name: string } | null;
  }[];
}

/**
 * El listado de facturas con filtros. NO reemplaza a `InvoicesService.list`
 * (que sigue sirviendo `GET /invoices` igual que siempre): filtra sobre TODAS
 * las facturas y después corta la página, así una búsqueda no se pierde lo que
 * quedó por fuera de las 100 más recientes.
 */
@Injectable()
export class InvoiceBrowseService {
  constructor(private readonly prisma: PrismaService) {}

  async browse(opts: InvoiceBrowseOptions): Promise<InvoiceBrowseResult> {
    const matched = (await this.loadLight(opts)).filter((inv) => this.matchesText(inv, opts.q));
    const statusCounts = countByStatus(matched);
    const shown = opts.status ? matched.filter((inv) => inv.status === opts.status) : matched;
    const confirmed = shown.filter((inv) => inv.status === 'CONFIRMED');
    const pageIds = shown.slice(0, opts.limit).map((inv) => inv.id);
    return {
      rows: await this.loadPage(pageIds),
      total: shown.length,
      statusCounts,
      confirmedTotal: roundMoney(confirmed.reduce((acc, inv) => acc + Number(inv.total ?? 0), 0)),
      confirmedFreight: roundMoney(confirmed.reduce((acc, inv) => acc + Number(inv.freightAmount), 0)),
    };
  }

  /** Proveedores con al menos una factura, el de la compra más reciente primero. */
  async supplierOptions(now = new Date()): Promise<InvoiceSupplierOption[]> {
    const grouped = await this.prisma.invoice.groupBy({
      by: ['supplierId'],
      where: { supplierId: { not: null } },
      _count: { _all: true },
      _max: { createdAt: true },
    });
    const ids = grouped.map((g) => g.supplierId).filter((id): id is string => id !== null);
    const suppliers = await this.prisma.supplier.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    const names = new Map(suppliers.map((s) => [s.id, s.name]));
    return grouped
      .filter((g) => g.supplierId && g._max.createdAt && names.has(g.supplierId))
      .map((g) => ({
        supplierId: g.supplierId!,
        name: names.get(g.supplierId!)!,
        invoiceCount: g._count._all,
        lastAt: g._max.createdAt!.toISOString(),
        daysSinceLast: daysSince(g._max.createdAt!, now),
      }))
      .sort((a, b) => b.lastAt.localeCompare(a.lastAt) || a.name.localeCompare(b.name));
  }

  private loadLight(opts: InvoiceBrowseOptions): Promise<LightInvoice[]> {
    const where: Prisma.InvoiceWhereInput = {};
    if (opts.supplierId) where.supplierId = opts.supplierId;
    // Por fecha de REGISTRO, igual que `GET /invoices`: con `confirmedAt` un
    // borrador desaparecería del filtro justo cuando se lo busca.
    if (opts.from || opts.to) {
      where.createdAt = { ...(opts.from && { gte: opts.from }), ...(opts.to && { lte: opts.to }) };
    }
    if (opts.payment === 'pagadas') where.paymentStatus = 'PAID';
    // Solo una factura confirmada tiene pago pendiente: un borrador todavía no
    // es una deuda con nadie.
    if (opts.payment === 'por-pagar') Object.assign(where, { status: 'CONFIRMED', paymentStatus: 'PENDING' });
    const withText = Boolean(opts.q?.trim());
    return this.prisma.invoice.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        status: true,
        total: true,
        freightAmount: true,
        invoiceNumber: true,
        supplier: { select: { name: true } },
        items: {
          // Sin texto que buscar, los ítems no hacen falta: no se traen.
          ...(withText ? {} : { take: 0 }),
          select: {
            descriptionRaw: true,
            ingredient: { select: { name: true } },
            product: { select: { name: true } },
          },
        },
      },
    }) as Promise<LightInvoice[]>;
  }

  /** Número, proveedor y lo que trajo: cada término tecleado tiene que aparecer. */
  private matchesText(inv: LightInvoice, q: string | undefined): boolean {
    if (!q?.trim()) return true;
    const haystack = [
      inv.invoiceNumber ?? '',
      inv.supplier?.name ?? '',
      ...inv.items.flatMap((it) => [it.descriptionRaw, it.ingredient?.name ?? '', it.product?.name ?? '']),
    ].join(' ');
    return matchesQuery(haystack, q);
  }

  private async loadPage(ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await this.prisma.invoice.findMany({ where: { id: { in: ids } }, include: includeFull() });
    const order = new Map(ids.map((id, i) => [id, i]));
    return rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!).map(toInvoiceDto);
  }
}

function countByStatus(invoices: LightInvoice[]): InvoiceStatusCounts {
  const counts: InvoiceStatusCounts = { all: invoices.length, PENDING_REVIEW: 0, CONFIRMED: 0, REJECTED: 0, VOIDED: 0 };
  for (const inv of invoices) counts[inv.status] += 1;
  return counts;
}
