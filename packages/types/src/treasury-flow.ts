import { z } from 'zod';
import { CommitmentByResponsibleSchema, PocketEnum } from './treasury';

/**
 * Flujo del mes — cómo se movió la plata de los dos bolsillos de tesorería en
 * un mes: con cuánto arrancó, qué entró, en qué se fue y con cuánto cerró.
 *
 * Lee EXACTAMENTE las mismas fuentes que `GET /treasury/summary` (ventas por
 * pago netas del envío, pagos de facturas, costos fijos, nómina, compromisos y
 * movimientos manuales de tesorería), así que el cierre del mes en curso es el
 * mismo número que muestra Tesorería. Una prueba e2e lo exige.
 */

/** Un monto partido por bolsillo. `total = cash + bank`. */
export const PocketAmountsSchema = z.object({
  cash: z.number(),
  bank: z.number(),
  total: z.number(),
});
export type PocketAmounts = z.infer<typeof PocketAmountsSchema>;

/** Renglón de una factura (lo que se compró). */
export const FlowInvoiceLineSchema = z.object({
  name: z.string(),
  quantity: z.number(),
  unit: z.string(),
  total: z.number(),
});
export type FlowInvoiceLine = z.infer<typeof FlowInvoiceLineSchema>;

export const FlowEntryKindEnum = z.enum([
  'INVOICE',
  'PAYROLL_WEEK',
  'PAYROLL_PERIOD',
  'FIXED_COST',
  'ONE_TIME',
  'PAYABLE',
]);
export type FlowEntryKind = z.infer<typeof FlowEntryKindEnum>;

/** Un pago que salió de tesorería en el mes. */
export const FlowEntrySchema = PocketAmountsSchema.extend({
  id: z.string(),
  kind: FlowEntryKindEnum,
  /** Instante del pago (ISO). */
  at: z.string(),
  /** Proveedor, persona, nombre del costo o beneficiario. */
  title: z.string(),
  /** Número de factura, semana pagada, período o descripción. */
  detail: z.string().nullable(),
  /** Subgrupo dentro del destino (proveedor, persona, categoría). */
  group: z.string(),
  /** Pantalla donde vive el registro, si tiene una propia. */
  href: z.string().nullable(),
  note: z.string().nullable(),
  /** Solo facturas: lo que se compró. */
  lines: z.array(FlowInvoiceLineSchema).optional(),
  /** Solo facturas: domicilio del proveedor. */
  freight: z.number().optional(),
  /** Solo facturas: lo pagado que no explican los renglones ni el domicilio. */
  rounding: z.number().optional(),
  /** Solo compromisos: false si el pago no es un gasto del negocio. */
  isExpense: z.boolean().optional(),
});
export type FlowEntry = z.infer<typeof FlowEntrySchema>;

export const FlowOutflowKindEnum = z.enum(['INVENTORY', 'PAYROLL', 'FIXED', 'ONE_TIME', 'PAYABLES']);
export type FlowOutflowKind = z.infer<typeof FlowOutflowKindEnum>;

/** Un destino de la plata: inventario, nómina, cada categoría de costo fijo… */
export const FlowOutflowGroupSchema = PocketAmountsSchema.extend({
  key: z.string(),
  kind: FlowOutflowKindEnum,
  label: z.string(),
  entries: z.array(FlowEntrySchema),
});
export type FlowOutflowGroup = z.infer<typeof FlowOutflowGroupSchema>;

/** Ventas de un día (hora local), netas del envío. */
export const FlowSalesDaySchema = PocketAmountsSchema.extend({
  /** YYYY-MM-DD local. */
  date: z.string(),
  count: z.number().int(),
});
export type FlowSalesDay = z.infer<typeof FlowSalesDaySchema>;

/** Traspaso o ajuste manual de tesorería. */
export const FlowTreasuryMovementSchema = z.object({
  id: z.string(),
  kind: z.enum(['TRANSFER', 'ADJUSTMENT']),
  at: z.string(),
  fromPocket: PocketEnum.nullable(),
  toPocket: PocketEnum.nullable(),
  pocket: PocketEnum.nullable(),
  amount: z.number(),
  reason: z.string(),
  actorName: z.string().nullable(),
});
export type FlowTreasuryMovement = z.infer<typeof FlowTreasuryMovementSchema>;

/**
 * Movimiento registrado a mano en Caja. INFORMATIVO: tesorería nunca lee el
 * cajón del turno (§7.v17), así que estos montos NO entran en el saldo.
 */
export const FlowDrawerMovementSchema = z.object({
  id: z.string(),
  at: z.string(),
  type: z.enum(['IN', 'OUT']),
  method: z.string(),
  amount: z.number(),
  reason: z.string(),
  userName: z.string().nullable(),
});
export type FlowDrawerMovement = z.infer<typeof FlowDrawerMovementSchema>;

export const FlowMonthStatusEnum = z.enum(['FUTURE', 'IN_PROGRESS', 'CLOSED']);
export type FlowMonthStatus = z.infer<typeof FlowMonthStatusEnum>;

/**
 * - `FULL`: el mes entero cae después de la fecha de inicio de tesorería.
 * - `FROM_ANCHOR`: la fecha de inicio cae dentro del mes; arranca ese día.
 * - `BEFORE_ANCHOR`: el mes es anterior a la fecha de inicio; no hay saldos.
 */
export const FlowCoverageEnum = z.enum(['FULL', 'FROM_ANCHOR', 'BEFORE_ANCHOR']);
export type FlowCoverage = z.infer<typeof FlowCoverageEnum>;

export const TreasuryMonthFlowSchema = z.object({
  year: z.number().int(),
  month: z.number().int(),
  /** Ventana del mes (ISO, hora local del negocio). */
  from: z.string(),
  to: z.string(),
  asOf: z.string(),
  status: FlowMonthStatusEnum,
  anchorDate: z.string().nullable(),
  coverage: FlowCoverageEnum,
  /** Null solo con `BEFORE_ANCHOR`. */
  opening: PocketAmountsSchema.nullable(),
  closing: PocketAmountsSchema.nullable(),
  income: PocketAmountsSchema.extend({
    count: z.number().int(),
    days: z.array(FlowSalesDaySchema),
  }),
  adjustments: PocketAmountsSchema.extend({
    items: z.array(FlowTreasuryMovementSchema),
  }),
  transfers: z.object({
    cashToBank: z.number(),
    bankToCash: z.number(),
    items: z.array(FlowTreasuryMovementSchema),
  }),
  outflows: PocketAmountsSchema.extend({
    count: z.number().int(),
    groups: z.array(FlowOutflowGroupSchema),
  }),
  /** Solo el mes en curso: lo que hoy está por pagar (igual que Tesorería). */
  pending: z
    .object({
      total: z.number(),
      byResponsible: z.array(CommitmentByResponsibleSchema),
      /** Lo que quedaría al pagar todo lo pendiente. */
      freeAfter: z.number(),
    })
    .nullable(),
  drawer: z.object({
    inTotal: z.number(),
    outTotal: z.number(),
    items: z.array(FlowDrawerMovementSchema),
  }),
});
export type TreasuryMonthFlow = z.infer<typeof TreasuryMonthFlowSchema>;
