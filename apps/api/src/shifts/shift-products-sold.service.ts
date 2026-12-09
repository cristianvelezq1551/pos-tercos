import { Injectable } from '@nestjs/common';
import { renderProductsSoldEscPos, summarizeProductsSold } from '@pos-tercos/domain';
import {
  NON_REVENUE_SALE_STATUSES,
  type SaleStatus,
  type ShiftProductsSold,
  type ShiftProductsSoldTicket,
} from '@pos-tercos/types';
import { businessName } from '../common/business-name';
import { PrismaService } from '../prisma/prisma.service';
import { ProductCategoriesService } from '../product-categories/product-categories.service';
import { ShiftsService } from './shifts.service';

/**
 * Las ventas que cuentan plata en el arqueo (todo menos pendientes, canceladas
 * sin pago y anuladas). El resumen de productos usa EXACTAMENTE estas: si
 * contara otras, el papel diría "14 pedidos" y el cierre 12, y la persona que
 * cuenta no sabría a cuál creerle.
 */
const NON_REVENUE: SaleStatus[] = [...NON_REVENUE_SALE_STATUSES];

/**
 * Lo que se vendió en un turno, en unidades y sin plata: el papel con el que
 * se cuenta contra la cocina y la bodega ("Hamburguesa TERCOS x10").
 *
 * Una venta es del turno por su `shiftId`, igual que en el arqueo: una cuenta
 * abierta que se traspasó entra en el turno donde se COBRÓ, y un pedido web
 * entra cuando se confirma su pago.
 */
@Injectable()
export class ShiftProductsSoldService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shifts: ShiftsService,
    private readonly categories: ProductCategoriesService,
  ) {}

  async getSummary(shiftId: string): Promise<ShiftProductsSold> {
    const shift = await this.shifts.getById(shiftId);
    const cobradas = { shiftId, status: { notIn: NON_REVENUE } };
    const [rows, orderCount, openTabsPending, categoryOrder] = await Promise.all([
      this.prisma.saleItem.findMany({
        where: { sale: cobradas },
        select: {
          productId: true,
          sizeId: true,
          quantity: true,
          product: { select: { name: true, category: true } },
          size: { select: { name: true } },
        },
      }),
      this.prisma.sale.count({ where: cobradas }),
      this.prisma.sale.count({
        where: { shiftId, status: 'PENDIENTE_PAGO', isOpenTab: true },
      }),
      this.categories.orderIndex(),
    ]);

    const categories = summarizeProductsSold(
      rows.map((r) => ({
        productId: r.productId,
        sizeId: r.sizeId,
        productName: r.product.name,
        sizeName: r.size?.name ?? null,
        category: r.product.category,
        quantity: r.quantity,
      })),
      categoryOrder,
    );
    return {
      shiftId: shift.id,
      shiftStatus: shift.status,
      openedAt: shift.openedAt,
      closedAt: shift.closedAt ?? null,
      cashierName: shift.cashierName ?? null,
      generatedAt: new Date().toISOString(),
      orderCount,
      totalQuantity: categories.reduce((acc, c) => acc + c.quantity, 0),
      openTabsPending,
      categories,
    };
  }

  /** El mismo resumen, como papel ESC/POS para el print-agent del mostrador. */
  async getTicket(shiftId: string): Promise<ShiftProductsSoldTicket> {
    const summary = await this.getSummary(shiftId);
    const bytes = renderProductsSoldEscPos({ ...summary, businessName: businessName() });
    return { escposBase64: bytes.toString('base64') };
  }
}
