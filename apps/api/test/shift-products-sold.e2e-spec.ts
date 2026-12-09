/**
 * Resumen de productos vendidos del turno (2026-12-09): lo que salió en
 * unidades y sin plata ("Hamburguesa TERCOS x10"), para imprimirlo con el turno
 * abierto (corte parcial) o después del cierre.
 *
 * La regla que fija esta suite: entran EXACTAMENTE las ventas que cuenta el
 * arqueo. Una anulada no entra, una cuenta abierta sin cobrar tampoco (pero se
 * avisa), y cada variante es su propia línea.
 */
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import type { INestApplication } from '@nestjs/common';
import supertest from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { bootstrapApp, loginAs } from './helpers/app-bootstrap';
import { cleanDb } from './helpers/db-cleaner';

const APPROVAL_PIN = '314159';

describe('Productos vendidos del turno E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let request: ReturnType<typeof supertest>;
  let token: string;
  let otroToken: string;
  let shiftId: string;

  let hambId: string;
  let papasId: string;
  let mixtoId: string;
  let polloId: string;
  let cocaId: string;

  const auth = () => ({ Authorization: `Bearer ${token}` });
  const papel = (base64: string): string => Buffer.from(base64, 'base64').toString('latin1');

  const vender = async (items: object[], extra: object = {}) =>
    (
      await request
        .post('/sales')
        .set(auth())
        .set('Idempotency-Key', randomUUID())
        .send({ type: 'COUNTER', items, ...extra })
        .expect(201)
    ).body as { id: string; total: number };

  const cobrar = (sale: { id: string; total: number }) =>
    request
      .post(`/sales/${sale.id}/confirm-payment`)
      .set(auth())
      .send({ method: 'CASH', amountReceived: sale.total })
      .expect(201);

  const venderYCobrar = async (items: object[]) => {
    const sale = await vender(items);
    await cobrar(sale);
    return sale;
  };

  const resumen = async () =>
    (await request.get(`/shifts/${shiftId}/products-sold`).set(auth()).expect(200)).body as {
      shiftStatus: string;
      closedAt: string | null;
      orderCount: number;
      totalQuantity: number;
      openTabsPending: number;
      categories: Array<{ name: string; quantity: number; items: Array<{ name: string; quantity: number }> }>;
    };

  const ticket = async () => {
    const res = await request.get(`/shifts/${shiftId}/products-sold/escpos`).set(auth()).expect(200);
    return papel(res.body.escposBase64 as string);
  };

  const crearUsuario = async (email: string, role: string) =>
    prisma.user.create({
      data: {
        email,
        fullName: role === 'DUENO' ? 'Dueña Resumen' : 'Operativo Resumen',
        role: role as 'DUENO' | 'ADMIN_OPERATIVO',
        passwordHash: await bcrypt.hash('dev12345', 10),
        mustChangePwd: false,
        active: true,
      },
    });

  beforeAll(async () => {
    ({ app, prisma, request } = await bootstrapApp());
    await cleanDb(prisma);
    await crearUsuario('dueno-resumen@test.local', 'DUENO');
    await crearUsuario('operativo-resumen@test.local', 'ADMIN_OPERATIVO');
    token = await loginAs(request, 'dueno-resumen@test.local');
    otroToken = await loginAs(request, 'operativo-resumen@test.local');
    await request
      .post('/approvals/pin')
      .set(auth())
      .send({ pin: APPROVAL_PIN, password: 'dev12345' })
      .expect((res) => {
        if (res.status >= 300) throw new Error(`PIN: ${res.status} ${JSON.stringify(res.body)}`);
      });

    const panId = (
      await request
        .post('/ingredients')
        .set(auth())
        .send({ name: 'Pan PV', unitPurchase: 'paquete', unitRecipe: 'unidad', conversionFactor: 10 })
        .expect(201)
    ).body.id as string;
    await request
      .post('/inventory/movements')
      .set(auth())
      .send({ type: 'INITIAL', entityType: 'INGREDIENT', ingredientId: panId, delta: 1000, unitCost: 500 })
      .expect(201);
    const receta = { edges: [{ childType: 'ingredient', childId: panId, quantityNeta: 1 }] };

    const preparado = (name: string, extra: object = {}) =>
      request
        .post('/products')
        .set(auth())
        .send({ category: 'Comidas', name, basePrice: 20_000, directResale: false, isCombo: false, modifiersEnabled: false, ...extra })
        .expect(201);

    hambId = (await preparado('Hamburguesa PV')).body.id as string;
    await request.put(`/products/${hambId}/recipe`).set(auth()).send(receta).expect(200);

    const papas = await preparado('Papas PV', {
      sizes: [
        { name: 'Mixto', priceModifier: 0, sortOrder: 0 },
        { name: 'Pollo', priceModifier: 2000, sortOrder: 1 },
      ],
    });
    papasId = papas.body.id as string;
    const sizes = papas.body.sizes as Array<{ id: string; name: string }>;
    mixtoId = sizes.find((s) => s.name === 'Mixto')!.id;
    polloId = sizes.find((s) => s.name === 'Pollo')!.id;
    await request.put(`/products/${papasId}/recipe`).set(auth()).send(receta).expect(200);

    cocaId = (
      await request
        .post('/products')
        .set(auth())
        .send({
          category: 'Bebidas',
          name: 'Coca PV',
          basePrice: 5000,
          directResale: true,
          unitPurchase: 'caja',
          unitStock: 'unidad',
          conversionFactor: 24,
          modifiersEnabled: false,
        })
        .expect(201)
    ).body.id as string;
    await request
      .post('/inventory/movements')
      .set(auth())
      .send({ type: 'INITIAL', entityType: 'PRODUCT', productId: cocaId, delta: 200, unitCost: 1000 })
      .expect(201);

    shiftId = (await request.post('/shifts/open').set(auth()).send({ openingCash: 0 }).expect(201)).body
      .id as string;
  });

  afterAll(async () => {
    await cleanDb(prisma);
    await app.close();
  });

  it('un turno sin ventas devuelve el resumen vacío y el papel lo dice', async () => {
    const r = await resumen();
    expect(r).toMatchObject({ shiftStatus: 'OPEN', orderCount: 0, totalQuantity: 0, categories: [] });
    // El aviso se parte en dos renglones del papel: se compara sin los saltos.
    expect((await ticket()).replace(/\s+/g, ' ')).toContain('Todavía no hay productos vendidos');
  });

  it('suma por producto y variante, en el orden de categorías de la caja', async () => {
    await venderYCobrar([{ productId: hambId, quantity: 2 }, { productId: cocaId, quantity: 1 }]);
    await venderYCobrar([{ productId: hambId, quantity: 3 }]);
    await venderYCobrar([
      { productId: papasId, sizeId: mixtoId, quantity: 1 },
      { productId: papasId, sizeId: polloId, quantity: 4 },
      { productId: cocaId, quantity: 2 },
    ]);

    const r = await resumen();
    expect(r.orderCount).toBe(3);
    expect(r.totalQuantity).toBe(13);
    expect(r.categories.map((c) => c.name)).toEqual(['Comidas', 'Bebidas']);
    expect(r.categories[0]!.items.map((i) => [i.name, i.quantity])).toEqual([
      ['Hamburguesa PV', 5],
      ['Papas PV Pollo', 4],
      ['Papas PV Mixto', 1],
    ]);
    expect(r.categories[1]!.items.map((i) => [i.name, i.quantity])).toEqual([['Coca PV', 3]]);
  });

  it('una venta anulada no entra y una cuenta abierta sin cobrar solo se avisa', async () => {
    const anulada = await venderYCobrar([{ productId: hambId, quantity: 7 }]);
    await request
      .post(`/sales/${anulada.id}/void`)
      .set(auth())
      .set('X-Approval-Pin', APPROVAL_PIN)
      .send({ reason: 'Prueba del resumen de productos' })
      .expect((res) => {
        if (res.status >= 300) throw new Error(`void: ${res.status} ${JSON.stringify(res.body)}`);
      });
    await vender([{ productId: hambId, quantity: 9 }], { openTab: true, customerName: 'Mesa 4' });
    // Un cobro abandonado tampoco es venta (y no es una cuenta abierta).
    await vender([{ productId: cocaId, quantity: 4 }]);

    const r = await resumen();
    expect(r.orderCount).toBe(3);
    expect(r.totalQuantity).toBe(13);
    expect(r.openTabsPending).toBe(1);
    expect(r.categories[0]!.items[0]).toMatchObject({ name: 'Hamburguesa PV', quantity: 5 });
  });

  it('el papel del turno abierto es PARCIAL, lista las cantidades y no habla de plata', async () => {
    const texto = await ticket();
    expect(texto).toContain('PRODUCTOS VENDIDOS');
    expect(texto).toContain('TURNO EN CURSO - PARCIAL');
    expect(texto).toContain('COMIDAS');
    expect(texto).toMatch(/Hamburguesa PV +x5/);
    expect(texto).toMatch(/Papas PV Pollo +x4/);
    expect(texto).toMatch(/Coca PV +x3/);
    expect(texto).toMatch(/TOTAL PRODUCTOS +13/);
    expect(texto).toContain('No incluye 1 cuenta abierta');
    expect(texto).not.toContain('$');
  });

  it('nadie más que quien abrió la caja (o la dueña) puede verla', async () => {
    await request
      .get(`/shifts/${shiftId}/products-sold`)
      .set({ Authorization: `Bearer ${otroToken}` })
      .expect(403);
    await request
      .get(`/shifts/${shiftId}/products-sold/escpos`)
      .set({ Authorization: `Bearer ${otroToken}` })
      .expect(403);
  });

  it('un turno que no existe es 404', async () => {
    await request.get(`/shifts/${randomUUID()}/products-sold`).set(auth()).expect(404);
  });

  it('después del cierre el papel dice TURNO CERRADO y conserva lo vendido', async () => {
    const cuentas = await prisma.sale.findMany({ where: { shiftId, isOpenTab: true, status: 'PENDIENTE_PAGO' } });
    for (const cuenta of cuentas) {
      await request.post(`/sales/${cuenta.id}/cancel`).set(auth()).expect((res) => {
        if (res.status >= 300) throw new Error(`cancel: ${res.status} ${JSON.stringify(res.body)}`);
      });
    }
    const esperado = (await request.get(`/shifts/${shiftId}/expected-cash`).set(auth()).expect(200)).body
      .expectedCash as number;
    await request.post(`/shifts/${shiftId}/close`).set(auth()).send({ countedCash: esperado }).expect(201);

    const r = await resumen();
    expect(r.shiftStatus).toBe('CLOSED');
    expect(r.closedAt).not.toBeNull();
    expect(r.totalQuantity).toBe(13);
    expect(r.openTabsPending).toBe(0);
    const texto = await ticket();
    expect(texto).toContain('TURNO CERRADO');
    expect(texto).not.toContain('PARCIAL');
  });
});
