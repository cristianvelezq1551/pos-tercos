import { z } from 'zod';
import { InvoiceSchema } from './invoices';

/**
 * Búsqueda y estadísticas del listado de facturas.
 *
 * Vive APARTE de `GET /invoices` a propósito: ese endpoint lo usan otras
 * pantallas (la ficha del proveedor pide sus últimas 10) y su respuesta —un
 * arreglo plano, cortado en 100— no cambia. Esto es lo nuevo del listado:
 * filtros que buscan en TODAS las facturas, no solo en las 100 más recientes.
 */

/** Cuántas facturas trae la primera página: las mismas 100 de siempre. */
export const INVOICE_BROWSE_PAGE_SIZE = 100;
/** Tope de "Ver más": una página de miles de filas no se lee y pesa. */
export const INVOICE_BROWSE_MAX_LIMIT = 1000;

/** Filtro de pago del listado. Solo una factura CONFIRMADA tiene pago. */
export const InvoicePaymentFilterEnum = z.enum(['pagadas', 'por-pagar']);
export type InvoicePaymentFilter = z.infer<typeof InvoicePaymentFilterEnum>;

export const InvoiceStatusCountsSchema = z.object({
  all: z.number().int().nonnegative(),
  PENDING_REVIEW: z.number().int().nonnegative(),
  CONFIRMED: z.number().int().nonnegative(),
  REJECTED: z.number().int().nonnegative(),
  VOIDED: z.number().int().nonnegative(),
});
export type InvoiceStatusCounts = z.infer<typeof InvoiceStatusCountsSchema>;

export const InvoiceBrowseResultSchema = z.object({
  rows: z.array(InvoiceSchema),
  /** Cuántas facturas cumplen TODOS los filtros (no solo las que se ven). */
  total: z.number().int().nonnegative(),
  /** Conteo por estado con los demás filtros aplicados: alimenta las pestañas. */
  statusCounts: InvoiceStatusCountsSchema,
  /** Suma de las CONFIRMADAS del filtro. Un borrador o una anulada no son plata
   *  comprometida: sumarlas inflaría lo que se le compró al proveedor. */
  confirmedTotal: z.number(),
  confirmedFreight: z.number(),
});
export type InvoiceBrowseResult = z.infer<typeof InvoiceBrowseResultSchema>;

/** Un proveedor del menú del filtro: solo los que tienen facturas. */
export const InvoiceSupplierOptionSchema = z.object({
  supplierId: z.string().uuid(),
  name: z.string(),
  invoiceCount: z.number().int().nonnegative(),
  /** Última factura registrada (cualquier estado). Ordena el menú. */
  lastAt: z.string().datetime(),
  daysSinceLast: z.number().int().nonnegative(),
});
export type InvoiceSupplierOption = z.infer<typeof InvoiceSupplierOptionSchema>;

export const SupplierMonthSpendSchema = z.object({
  /** YYYY-MM, mes calendario local. */
  month: z.string(),
  total: z.number(),
});
export type SupplierMonthSpend = z.infer<typeof SupplierMonthSpendSchema>;

export const SupplierTopItemSchema = z.object({
  name: z.string(),
  total: z.number(),
});
export type SupplierTopItem = z.infer<typeof SupplierTopItemSchema>;

/**
 * Lo que costó un producto en la última factura de ese proveedor contra la
 * anterior. El costo es por unidad de COMPRA y sale del movimiento de
 * inventario (ya convertido), no del precio crudo de la factura: ese cambia de
 * unidad entre facturas (paquete una vez, unidad la otra) y daba saltos de
 * miles por ciento que no eran alzas.
 */
export const SupplierPriceChangeSchema = z.object({
  name: z.string(),
  unit: z.string(),
  previousCost: z.number(),
  lastCost: z.number(),
  /** Variación en %, con signo. */
  changePct: z.number(),
  lastAt: z.string().datetime(),
  /** Un salto tan grande casi siempre es una unidad mal cargada, no un alza. */
  suspicious: z.boolean(),
});
export type SupplierPriceChange = z.infer<typeof SupplierPriceChangeSchema>;

export const SupplierPurchaseStatsSchema = z.object({
  supplierId: z.string().uuid(),
  name: z.string(),
  /** Solo facturas CONFIRMADAS: un borrador o una anulada no fueron compra. */
  invoiceCount: z.number().int().nonnegative(),
  confirmedTotal: z.number(),
  averageTotal: z.number().nullable(),
  /** Días promedio entre un día de compra y el siguiente. Null con menos de 2. */
  averageDaysBetween: z.number().nullable(),
  firstAt: z.string().datetime().nullable(),
  lastAt: z.string().datetime().nullable(),
  daysSinceLast: z.number().int().nonnegative().nullable(),
  freightTotal: z.number(),
  unpaidCount: z.number().int().nonnegative(),
  /** Últimos meses, el más viejo primero, terminando en el mes en curso. */
  months: z.array(SupplierMonthSpendSchema),
  topItems: z.array(SupplierTopItemSchema),
  priceChanges: z.array(SupplierPriceChangeSchema),
  /** Productos comprados al menos dos veces cuyo costo no se movió. */
  unchangedCount: z.number().int().nonnegative(),
});
export type SupplierPurchaseStats = z.infer<typeof SupplierPurchaseStatsSchema>;
