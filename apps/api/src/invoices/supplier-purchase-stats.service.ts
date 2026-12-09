import { Injectable, NotFoundException } from '@nestjs/common';
import { roundMoney } from '@pos-tercos/domain';
import type { SupplierPurchaseStats } from '@pos-tercos/types';
import { PrismaService } from '../prisma/prisma.service';
import {
  averageDaysBetween,
  computePriceChanges,
  daysSince,
  monthlySpend,
  topItems,
  type PurchaseLine,
} from './supplier-stats';

type Named = { name: string } | null;

interface ConfirmedInvoice {
  id: string;
  createdAt: Date;
  total: unknown;
  freightAmount: unknown;
  paymentStatus: string | null;
  items: {
    total: unknown;
    descriptionRaw: string;
    ingredientId: string | null;
    productId: string | null;
    ingredient: Named;
    product: Named;
  }[];
}

/**
 * Resumen de lo que se le compra a un proveedor: cuánto, cada cuánto, en qué y
 * qué precios cambió. SOLO LECTURA — no escribe nada ni toca el costeo.
 *
 * Cuenta solo facturas CONFIRMADAS: un borrador todavía no es compra y una
 * anulada dejó de serlo.
 */
@Injectable()
export class SupplierPurchaseStatsService {
  constructor(private readonly prisma: PrismaService) {}

  async stats(supplierId: string, now = new Date()): Promise<SupplierPurchaseStats> {
    const supplier = await this.prisma.supplier.findUnique({
      where: { id: supplierId },
      select: { id: true, name: true },
    });
    if (!supplier) throw new NotFoundException('No encontramos ese proveedor.');
    const invoices = await this.loadInvoices(supplierId);
    const lines = await this.loadPurchaseLines(invoices);
    const { changes, unchangedCount } = computePriceChanges(lines);
    const total = invoices.reduce((acc, inv) => acc + Number(inv.total ?? 0), 0);
    const last = invoices.at(-1);
    return {
      supplierId: supplier.id,
      name: supplier.name,
      invoiceCount: invoices.length,
      confirmedTotal: roundMoney(total),
      averageTotal: invoices.length ? roundMoney(total / invoices.length) : null,
      averageDaysBetween: averageDaysBetween(invoices.map((inv) => inv.createdAt)),
      firstAt: invoices[0]?.createdAt.toISOString() ?? null,
      lastAt: last?.createdAt.toISOString() ?? null,
      daysSinceLast: last ? daysSince(last.createdAt, now) : null,
      freightTotal: roundMoney(invoices.reduce((acc, inv) => acc + Number(inv.freightAmount), 0)),
      unpaidCount: invoices.filter((inv) => inv.paymentStatus !== 'PAID').length,
      months: monthlySpend(
        invoices.map((inv) => ({ at: inv.createdAt, total: Number(inv.total ?? 0) })),
        now,
      ),
      topItems: topItems(invoices.flatMap((inv) => inv.items.map(itemSpend))),
      priceChanges: changes,
      unchangedCount,
    };
  }

  private loadInvoices(supplierId: string): Promise<ConfirmedInvoice[]> {
    return this.prisma.invoice.findMany({
      where: { supplierId, status: 'CONFIRMED' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        createdAt: true,
        total: true,
        freightAmount: true,
        paymentStatus: true,
        items: {
          select: {
            total: true,
            descriptionRaw: true,
            ingredientId: true,
            productId: true,
            ingredient: { select: { name: true } },
            product: { select: { name: true } },
          },
        },
      },
    });
  }

  /**
   * Las entradas de inventario que crearon esas facturas. El costo sale de acá
   * y no del ítem de la factura: el movimiento ya está en unidad de inventario,
   * así que dos facturas que vinieron en unidades distintas son comparables.
   */
  private async loadPurchaseLines(invoices: ConfirmedInvoice[]): Promise<PurchaseLine[]> {
    if (invoices.length === 0) return [];
    const at = new Map(invoices.map((inv) => [inv.id, inv.createdAt]));
    const stockable = { select: { name: true, unitPurchase: true, conversionFactor: true } };
    const movements = await this.prisma.inventoryMovement.findMany({
      where: {
        type: 'PURCHASE',
        sourceType: 'invoice',
        sourceId: { in: [...at.keys()] },
        unitCost: { not: null },
        delta: { gt: 0 },
      },
      select: {
        sourceId: true,
        delta: true,
        unitCost: true,
        ingredientId: true,
        productId: true,
        ingredient: stockable,
        product: stockable,
      },
    });
    return movements.flatMap((m) => {
      const item = m.ingredient ?? m.product;
      if (!item || !m.sourceId) return [];
      return [
        {
          invoiceId: m.sourceId,
          invoiceAt: at.get(m.sourceId)!,
          key: m.ingredientId ? `I:${m.ingredientId}` : `P:${m.productId}`,
          name: item.name,
          unitPurchase: item.unitPurchase ?? 'unidad',
          conversionFactor: Number(item.conversionFactor ?? 1) || 1,
          delta: Number(m.delta),
          unitCost: Number(m.unitCost),
        },
      ];
    });
  }
}

/** Un ítem sin asociar se agrupa por lo que decía la factura. */
function itemSpend(it: ConfirmedInvoice['items'][number]) {
  const name = it.ingredient?.name ?? it.product?.name ?? it.descriptionRaw;
  const key = it.ingredientId ? `I:${it.ingredientId}` : it.productId ? `P:${it.productId}` : `T:${name}`;
  return { key, name, total: Number(it.total) };
}
