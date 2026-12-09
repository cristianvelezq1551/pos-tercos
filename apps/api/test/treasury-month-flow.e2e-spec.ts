/**
 * treasury-month-flow.e2e-spec.ts — el flujo del mes cuadra con Tesorería.
 *
 * `GET /treasury/month-flow` reconstruye cómo se movió la plata en un mes
 * leyendo las mismas siete fuentes que `GET /treasury/summary`, pero por su
 * cuenta (el saldo de Tesorería no se tocó). Esta suite es la que impide que
 * las dos lecturas se separen:
 *
 *   - el cierre del mes en curso ES el saldo de Tesorería, peso a peso;
 *   - el cierre de un mes ES la apertura del siguiente;
 *   - cierre = apertura + ventas + ajustes − pagos ± traspasos, por bolsillo;
 *   - cada detalle suma exacto el total de su línea.
 */
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import type { INestApplication } from '@nestjs/common';
import type { TreasuryMonthFlow, TreasurySummary } from '@pos-tercos/types';
import supertest from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { bootstrapApp, loginAs } from './helpers/app-bootstrap';
import { cleanDb } from './helpers/db-cleaner';
import { hoyLocal } from './helpers/local-day';

const INICIAL_EFECTIVO = 500_000;
const INICIAL_CUENTA = 2_000_000;
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
    '0000000a49444154789c6360000002000100ffff03000006000557bfabd40000000049454e44ae426082',
  'hex',
);

const pad = (n: number): string => String(n).padStart(2, '0');
const HOY = new Date();
const CUR = { y: HOY.getFullYear(), m: HOY.getMonth() + 1 };
const PREV = CUR.m === 1 ? { y: CUR.y - 1, m: 12 } : { y: CUR.y, m: CUR.m - 1 };
const PREV2 = PREV.m === 1 ? { y: PREV.y - 1, m: 12 } : { y: PREV.y, m: PREV.m - 1 };
const NEXT = CUR.m === 12 ? { y: CUR.y + 1, m: 1 } : { y: CUR.y, m: CUR.m + 1 };
const prevYmd = (d: number): string => `${PREV.y}-${pad(PREV.m)}-${pad(d)}`;
const prevAt = (d: number): Date => new Date(PREV.y, PREV.m - 1, d, 12, 0, 0);

describe('Flujo del mes de tesorería E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let request: ReturnType<typeof supertest>;
  let token: string;
  let gaseosa: string;
  let agua: string;
  let shiftId: string;
  let ventaMesAnterior: string;

  const auth = (): { Authorization: string } => ({ Authorization: `Bearer ${token}` });
  const flujo = async (y: number, m: number): Promise<TreasuryMonthFlow> =>
    (await request.get(`/treasury/month-flow?year=${y}&month=${m}`).set(auth()).expect(200))
      .body as TreasuryMonthFlow;
  const resumen = async (): Promise<TreasurySummary> =>
    (await request.get('/treasury/summary').set(auth()).expect(200)).body as TreasurySummary;
  const grupo = (f: TreasuryMonthFlow, label: string) => f.outflows.groups.find((g) => g.label === label);

  const vender = async (partes: Array<{ method: string; amount: number }>): Promise<string> => {
    const creada = await request
      .post('/sales')
      .set(auth())
      .set('Idempotency-Key', randomUUID())
      .send({ type: 'COUNTER', items: [{ productId: gaseosa, quantity: 1 }] })
      .expect(201);
    const id = creada.body.id as string;
    const cuerpo =
      partes.length === 1
        ? { method: partes[0]!.method, amountReceived: partes[0]!.amount, digitalDoubleVerified: partes[0]!.method !== 'CASH' }
        : { payments: partes.map((p) => ({ ...p, digitalVerified: p.method !== 'CASH' })) };
    await request.post(`/sales/${id}/confirm-payment`).set(auth()).send(cuerpo).expect(201);
    return id;
  };

  const comprobante = async (): Promise<string> =>
    (
      await request
        .post('/invoices/upload-payment-proof')
        .set(auth())
        .attach('proof', PNG, 'comprobante.png')
        .expect(201)
    ).body.proofStorageKey as string;

  const facturaPagada = async (opts: {
    numero: string;
    items: Array<{ productId: string; quantity: number; unitPrice: number }>;
    freight: number;
    cash: number;
    bank: number;
    paidAt?: string;
  }): Promise<string> => {
    const items = opts.items.map((i) => ({
      entityType: 'PRODUCT',
      productId: i.productId,
      descriptionRaw: 'Compra flujo',
      quantity: i.quantity,
      unit: 'unidad',
      unitPrice: i.unitPrice,
      total: i.quantity * i.unitPrice,
    }));
    const total = items.reduce((a, i) => a + i.total, 0) + opts.freight;
    const res = await request
      .post('/invoices/manual')
      .set(auth())
      .send({
        supplierNit: '900111222',
        supplierName: 'Proveedor Flujo',
        invoiceNumber: opts.numero,
        total,
        freight: opts.freight,
        items,
        payment: {
          proofStorageKey: await comprobante(),
          cashAmount: opts.cash,
          bankAmount: opts.bank,
          ...(opts.paidAt ? { paidAt: opts.paidAt } : {}),
        },
      })
      .expect(201);
    return res.body.id as string;
  };

  const costoFijo = async (body: Record<string, unknown>): Promise<string> =>
    (await request.post('/fixed-costs').set(auth()).send(body).expect(201)).body.id as string;

  const pagarCostoFijo = async (
    id: string,
    period: { y: number; m: number },
    cash: number,
    bank: number,
    paidAt?: string,
  ): Promise<void> => {
    let r = request
      .post(`/fixed-costs/${id}/payment`)
      .set(auth())
      .field('periodYear', String(period.y))
      .field('periodMonth', String(period.m))
      .field('cashAmount', String(cash))
      .field('bankAmount', String(bank));
    if (paidAt) r = r.field('paidAt', paidAt);
    await r.attach('proof', PNG, 'recibo.png').expect(201);
  };

  const crearUsuario = async (email: string, role: 'DUENO' | 'ADMIN_OPERATIVO' | 'TRABAJADOR', fullName: string) =>
    prisma.user.create({
      data: {
        email,
        fullName,
        role,
        passwordHash: await bcrypt.hash('dev12345', 10),
        mustChangePwd: false,
        active: true,
      },
    });

  const producto = async (name: string): Promise<string> => {
    const id = (
      await request
        .post('/products')
        .set(auth())
        .send({
          category: 'Bebidas',
          name,
          basePrice: 10_000,
          directResale: true,
          unitPurchase: 'caja',
          unitStock: 'unidad',
          conversionFactor: 24,
          thresholdMin: 0,
          modifiersEnabled: false,
        })
        .expect(201)
    ).body.id as string;
    await request
      .post('/inventory/movements')
      .set(auth())
      .send({ entityType: 'PRODUCT', productId: id, delta: 500, type: 'INITIAL', unitCost: 3_000 })
      .expect(201);
    return id;
  };

  beforeAll(async () => {
    ({ app, prisma, request } = await bootstrapApp());
    await cleanDb(prisma);
    await crearUsuario('dueno-flujo@test.local', 'DUENO', 'Dueño Flujo');
    await crearUsuario('operativo-flujo@test.local', 'ADMIN_OPERATIVO', 'Operativo Flujo');
    token = await loginAs(request, 'dueno-flujo@test.local');

    // El ancla: el día 1 del mes ANTERIOR. Así hay un mes completo antes del
    // actual y se puede probar que el cierre de uno es la apertura del otro.
    await request
      .patch('/treasury/config')
      .set(auth())
      .send({ anchorDate: prevYmd(1), initialCash: INICIAL_EFECTIVO, initialBank: INICIAL_CUENTA })
      .expect(200);

    gaseosa = await producto('Gaseosa Flujo');
    agua = await producto('Agua Flujo');
    shiftId = (await request.post('/shifts/open').set(auth()).send({ openingCash: 0 }).expect(201)).body
      .id as string;

    await escenarioMesAnterior();
    await escenarioMesActual();
  });

  afterAll(async () => {
    await cleanDb(prisma);
    await app.close();
  });

  async function escenarioMesAnterior(): Promise<void> {
    // Una venta en efectivo que se pagó el día 10 del mes anterior.
    ventaMesAnterior = await vender([{ method: 'CASH', amount: 10_000 }]);
    await prisma.sale.update({ where: { id: ventaMesAnterior }, data: { paidAt: prevAt(10) } });
    // Una factura pagada mixta el día 12.
    await facturaPagada({
      numero: 'ANT-1',
      items: [{ productId: agua, quantity: 10, unitPrice: 5_000 }],
      freight: 0,
      cash: 20_000,
      bank: 30_000,
      paidAt: prevYmd(12),
    });
    // El arriendo de ese mes.
    const arriendo = await costoFijo({ name: 'Arriendo local', amount: 900_000, frequency: 'MONTHLY', category: 'Alquiler' });
    await pagarCostoFijo(arriendo, PREV, 0, 900_000, prevYmd(5));
    // Un ajuste en la cuenta el día 15.
    await request
      .post('/treasury/adjustment')
      .set(auth())
      .send({ pocket: 'CUENTA', amount: 7_000, reason: 'Intereses del banco', occurredAt: prevAt(15).toISOString() })
      .expect(201);
  }

  async function escenarioMesActual(): Promise<void> {
    await vender([{ method: 'CASH', amount: 10_000 }]);
    await vender([{ method: 'TRANSFER', amount: 10_000 }]);
    await vender([
      { method: 'CASH', amount: 4_000 },
      { method: 'TRANSFER', amount: 6_000 },
    ]);
    await domicilio();
    // Una venta que se anuló después de cobrada: no es plata del negocio.
    const anulada = await vender([{ method: 'CASH', amount: 10_000 }]);
    await prisma.sale.update({ where: { id: anulada }, data: { status: 'VOID' } });
    // Una venta que nunca se cobró.
    await request
      .post('/sales')
      .set(auth())
      .set('Idempotency-Key', randomUUID())
      .send({ type: 'COUNTER', items: [{ productId: gaseosa, quantity: 1 }] })
      .expect(201);

    await facturaPagada({
      numero: 'ACT-1',
      items: [
        { productId: gaseosa, quantity: 15, unitPrice: 4_000 },
        { productId: agua, quantity: 5, unitPrice: 3_400 },
      ],
      freight: 3_000,
      cash: 30_000,
      bank: 50_000,
    });
    const luz = await costoFijo({ name: 'Luz', amount: 200_000, frequency: 'MONTHLY', category: 'Servicios' });
    await pagarCostoFijo(luz, CUR, 50_000, 150_000);
    const aceite = await costoFijo({
      name: 'Aceite',
      amount: 120_000,
      frequency: 'ONE_TIME',
      category: 'Otros',
      startedAt: hoyLocal(),
      notes: 'Bidón de 18 L',
    });
    await pagarCostoFijo(aceite, CUR, 120_000, 0);
    await nomina();
    await compromisos();

    await request
      .post('/treasury/transfer')
      .set(auth())
      .send({ fromPocket: 'EFECTIVO', toPocket: 'CUENTA', amount: 120_000, reason: 'Consignación' })
      .expect(201);
    await request
      .post('/treasury/transfer')
      .set(auth())
      .send({ fromPocket: 'CUENTA', toPocket: 'EFECTIVO', amount: 20_000, reason: 'Retiro para base' })
      .expect(201);
    await request
      .post('/treasury/adjustment')
      .set(auth())
      .send({ pocket: 'EFECTIVO', amount: -15_000, reason: 'Faltante al contar' })
      .expect(201);
    const anulado = await request
      .post('/treasury/adjustment')
      .set(auth())
      .send({ pocket: 'CUENTA', amount: 40_000, reason: 'Ajuste que se anula' })
      .expect(201);
    await request.post(`/treasury/movements/${anulado.body.id}/void`).set(auth()).send({}).expect(201);

    // Salida a mano del cajón: informativa, NO baja el saldo de tesorería.
    await request
      .post(`/shifts/${shiftId}/cash-movements`)
      .set(auth())
      .send({ type: 'OUT', method: 'CASH', amount: 37_700, reason: 'Bolsas de basura' })
      .expect(201);
  }

  async function domicilio(): Promise<void> {
    const creada = await request
      .post('/sales')
      .set(auth())
      .set('Idempotency-Key', randomUUID())
      .send({
        type: 'WEB_DELIVERY',
        items: [{ productId: gaseosa, quantity: 1 }],
        customerName: 'Cliente Flujo',
        customerPhone: '+573001112233',
        deliveryAddress: 'Calle 50 # 10-20, Bogotá',
      })
      .expect(201);
    const id = creada.body.id as string;
    await request.patch(`/sales/${id}/delivery-fee`).set(auth()).send({ fee: 5_000 }).expect(200);
    await request
      .post(`/sales/${id}/confirm-payment`)
      .set(auth())
      .send({ method: 'TRANSFER', amountReceived: 15_000, digitalDoubleVerified: true })
      .expect(201);
  }

  async function nomina(): Promise<void> {
    const ana = await crearUsuario('ana-flujo@test.local', 'TRABAJADOR', 'Ana Flujo');
    await prisma.payrollWeekPayment.create({
      data: {
        userId: ana.id,
        weekStart: new Date(Date.UTC(CUR.y, CUR.m - 1, 1)),
        paidDays: [],
        amount: 300_000,
        cashAmount: 300_000,
        bankAmount: 0,
        status: 'PAID',
        paidAt: new Date(),
      },
    });
    // Un abono anulado no cuenta.
    await prisma.payrollWeekPayment.create({
      data: {
        userId: ana.id,
        weekStart: new Date(Date.UTC(CUR.y, CUR.m - 1, 1)),
        paidDays: [],
        amount: 99_000,
        cashAmount: 99_000,
        bankAmount: 0,
        status: 'VOIDED',
        paidAt: new Date(),
      },
    });
    await prisma.payrollPayment.create({
      data: {
        userId: ana.id,
        periodStart: new Date(Date.UTC(CUR.y, CUR.m - 1, 1)),
        status: 'PAID',
        amount: 100_000,
        cashAmount: 0,
        bankAmount: 100_000,
        resolvedAt: new Date(),
        // La DB exige comprobante en un pago PAGADO de nómina por período.
        proofImageKey: 'payroll-proofs/flujo-test.png',
      },
    });
  }

  async function compromisos(): Promise<void> {
    const prestamo = await request
      .post('/payables')
      .set(auth())
      .send({ beneficiary: 'Socio', description: 'Devolución de préstamo', amount: 200_000, isExpense: false })
      .expect(201);
    await request
      .post(`/payables/${prestamo.body.id}/pay`)
      .set(auth())
      .field('payload', JSON.stringify({ cashAmount: 0, bankAmount: 200_000 }))
      .expect(201);
    // Uno que queda pendiente: entra en "por pagar", no en lo que salió.
    await request
      .post('/payables')
      .set(auth())
      .send({ beneficiary: 'Técnico', description: 'Arreglo del horno', amount: 80_000 })
      .expect(201);
  }

  it('LEY: el cierre del mes en curso ES el saldo de Tesorería', async () => {
    const [f, s] = await Promise.all([flujo(CUR.y, CUR.m), resumen()]);
    expect(f.status).toBe('IN_PROGRESS');
    expect(f.closing!.cash).toBeCloseTo(s.cash.balance, 2);
    expect(f.closing!.bank).toBeCloseTo(s.bank.balance, 2);
    expect(f.closing!.total).toBeCloseTo(s.total, 2);
  });

  it('LEY: el cierre de un mes es la apertura del siguiente', async () => {
    const [ant, act] = await Promise.all([flujo(PREV.y, PREV.m), flujo(CUR.y, CUR.m)]);
    expect(ant.coverage).toBe('FULL');
    expect(ant.status).toBe('CLOSED');
    expect(ant.opening).toEqual({
      cash: INICIAL_EFECTIVO,
      bank: INICIAL_CUENTA,
      total: INICIAL_EFECTIVO + INICIAL_CUENTA,
    });
    expect(act.opening).toEqual(ant.closing);
  });

  it('LEY: cierre = apertura + ventas + ajustes − pagos ± traspasos, en cada bolsillo', async () => {
    for (const [y, m] of [
      [PREV.y, PREV.m],
      [CUR.y, CUR.m],
    ] as const) {
      const f = await flujo(y, m);
      const t = f.transfers;
      expect(f.closing!.cash).toBeCloseTo(
        f.opening!.cash + f.income.cash + f.adjustments.cash - f.outflows.cash - t.cashToBank + t.bankToCash,
        2,
      );
      expect(f.closing!.bank).toBeCloseTo(
        f.opening!.bank + f.income.bank + f.adjustments.bank - f.outflows.bank + t.cashToBank - t.bankToCash,
        2,
      );
    }
  });

  it('el mes anterior muestra lo que se movió ese mes y nada más', async () => {
    const f = await flujo(PREV.y, PREV.m);
    expect(f.income).toMatchObject({ cash: 10_000, bank: 0, total: 10_000, count: 1 });
    expect(grupo(f, 'Inventario')).toMatchObject({ cash: 20_000, bank: 30_000, total: 50_000 });
    expect(grupo(f, 'Alquiler')).toMatchObject({ total: 900_000 });
    expect(f.adjustments).toMatchObject({ cash: 0, bank: 7_000 });
    expect(f.outflows.total).toBe(950_000);
    expect(f.pending).toBeNull();
  });

  it('las ventas del mes van netas del envío; anuladas y sin cobrar no cuentan', async () => {
    const f = await flujo(CUR.y, CUR.m);
    // Efectivo: 10.000 + 4.000. Cuenta: 10.000 + 6.000 + (15.000 − 5.000 de envío).
    expect(f.income).toMatchObject({ cash: 14_000, bank: 26_000, total: 40_000, count: 4 });
    const dias = f.income.days.reduce((a, d) => a + d.total, 0);
    expect(dias).toBeCloseTo(f.income.total, 2);
    expect(f.income.days.reduce((a, d) => a + d.count, 0)).toBe(f.income.count);
  });

  it('cada pago cae en su destino y los destinos suman todo lo que salió', async () => {
    const f = await flujo(CUR.y, CUR.m);
    expect(grupo(f, 'Inventario')).toMatchObject({ cash: 30_000, bank: 50_000, total: 80_000 });
    expect(grupo(f, 'Servicios')).toMatchObject({ cash: 50_000, bank: 150_000, total: 200_000 });
    expect(grupo(f, 'Gastos únicos')).toMatchObject({ cash: 120_000, total: 120_000 });
    // El abono anulado ($99.000) no está.
    expect(grupo(f, 'Nómina')).toMatchObject({ cash: 300_000, bank: 100_000, total: 400_000 });
    expect(grupo(f, 'Compromisos pagados')).toMatchObject({ bank: 200_000, total: 200_000 });
    // El arriendo de ESTE mes no se ha pagado: no aparece como salida.
    expect(grupo(f, 'Alquiler')).toBeUndefined();
    expect(f.outflows).toMatchObject({ cash: 500_000, bank: 500_000, total: 1_000_000, count: 6 });

    const suma = f.outflows.groups.reduce((a, g) => a + g.total, 0);
    expect(suma).toBeCloseTo(f.outflows.total, 2);
    for (const g of f.outflows.groups) {
      expect(g.entries.reduce((a, e) => a + e.total, 0)).toBeCloseTo(g.total, 2);
      expect(g.entries.reduce((a, e) => a + e.cash, 0)).toBeCloseTo(g.cash, 2);
    }
  });

  it('el detalle de una factura suma exacto lo que se pagó y enlaza a ella', async () => {
    const f = await flujo(CUR.y, CUR.m);
    const factura = grupo(f, 'Inventario')!.entries[0]!;
    expect(factura).toMatchObject({ kind: 'INVOICE', title: 'Proveedor Flujo', detail: 'Factura ACT-1', freight: 3_000 });
    expect(factura.href).toMatch(/^\/invoices\/[0-9a-f-]{36}$/);
    expect(factura.lines!.map((l) => [l.name, l.total])).toEqual([
      ['Gaseosa Flujo', 60_000],
      ['Agua Flujo', 17_000],
    ]);
    const lineas = factura.lines!.reduce((a, l) => a + l.total, 0);
    expect(lineas + factura.freight! + factura.rounding!).toBeCloseTo(factura.total, 2);
    expect(factura.rounding).toBe(0);

    const aceite = grupo(f, 'Gastos únicos')!.entries[0]!;
    expect(aceite).toMatchObject({ title: 'Aceite', group: 'Otros', note: 'Bidón de 18 L' });
    const prestamo = grupo(f, 'Compromisos pagados')!.entries[0]!;
    expect(prestamo).toMatchObject({ title: 'Socio', isExpense: false });
  });

  it('traspasos y ajustes: lo anulado no cuenta y un traspaso no cambia el total', async () => {
    const f = await flujo(CUR.y, CUR.m);
    expect(f.transfers).toMatchObject({ cashToBank: 120_000, bankToCash: 20_000 });
    expect(f.transfers.items).toHaveLength(2);
    expect(f.adjustments).toMatchObject({ cash: -15_000, bank: 0, total: -15_000 });
    expect(f.adjustments.items).toHaveLength(1);
    expect(f.adjustments.items[0]!.actorName).toBe('Dueño Flujo');
  });

  it('una salida a mano del cajón se informa pero NO baja el saldo (§7.v17)', async () => {
    const f = await flujo(CUR.y, CUR.m);
    expect(f.drawer.outTotal).toBe(37_700);
    expect(f.drawer.items[0]).toMatchObject({ type: 'OUT', reason: 'Bolsas de basura', userName: 'Dueño Flujo' });
    // El cierre sigue siendo el saldo de Tesorería, que no lee el cajón.
    const s = await resumen();
    expect(f.closing!.total).toBeCloseTo(s.total, 2);
  });

  it('lo pendiente del mes en curso es lo mismo que muestra Tesorería', async () => {
    const [f, s] = await Promise.all([flujo(CUR.y, CUR.m), resumen()]);
    expect(f.pending).not.toBeNull();
    expect(f.pending!.total).toBeCloseTo(s.commitmentsTotal, 2);
    expect(f.pending!.byResponsible).toEqual(s.commitmentsByResponsible);
    expect(f.pending!.total).toBeGreaterThanOrEqual(80_000);
    expect(f.pending!.freeAfter).toBeCloseTo(f.closing!.total - f.pending!.total, 2);
  });

  it('un mes anterior al inicio de tesorería no inventa saldos; uno futuro se marca', async () => {
    const antes = await flujo(PREV2.y, PREV2.m);
    expect(antes).toMatchObject({ coverage: 'BEFORE_ANCHOR', opening: null, closing: null });
    expect(antes.outflows.groups).toEqual([]);
    const futuro = await flujo(NEXT.y, NEXT.m);
    expect(futuro.status).toBe('FUTURE');
  });

  it('solo el dueño lo ve, y un mes inválido se rechaza', async () => {
    const operativo = await loginAs(request, 'operativo-flujo@test.local');
    await request
      .get(`/treasury/month-flow?year=${CUR.y}&month=${CUR.m}`)
      .set({ Authorization: `Bearer ${operativo}` })
      .expect(403);
    await request.get(`/treasury/month-flow?year=${CUR.y}&month=13`).set(auth()).expect(400);
    await request.get('/treasury/month-flow?year=abc&month=2').set(auth()).expect(400);
  });

  it('con el inicio de tesorería a mitad de mes, el mes arranca ese día (va de último: mueve el ancla)', async () => {
    await request
      .patch('/treasury/config')
      .set(auth())
      .send({ anchorDate: prevYmd(11), initialCash: INICIAL_EFECTIVO, initialBank: INICIAL_CUENTA })
      .expect(200);
    const [ant, act, s] = await Promise.all([flujo(PREV.y, PREV.m), flujo(CUR.y, CUR.m), resumen()]);
    expect(ant.coverage).toBe('FROM_ANCHOR');
    expect(ant.opening!.total).toBe(INICIAL_EFECTIVO + INICIAL_CUENTA);
    // La venta del día 10 quedó antes del inicio: está implícita en lo contado.
    expect(ant.income.total).toBe(0);
    // La factura del 12 y el ajuste del 15 sí; el arriendo del 5 no.
    expect(grupo(ant, 'Inventario')!.total).toBe(50_000);
    expect(grupo(ant, 'Alquiler')).toBeUndefined();
    expect(act.opening).toEqual(ant.closing);
    expect(act.closing!.total).toBeCloseTo(s.total, 2);
  });
});
