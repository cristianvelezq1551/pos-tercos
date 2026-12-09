/**
 * invoice-browse.e2e-spec.ts
 *
 * El listado de facturas con filtros (`GET /invoices/browse`), el menú de
 * proveedores y el resumen de compras de un proveedor.
 *
 * Dos leyes ordenan la suite:
 *  1. Un filtro busca en TODAS las facturas, no solo en la página que se ve:
 *     antes el listado se cortaba en 100 y lo de más atrás no existía.
 *  2. `GET /invoices` responde EXACTAMENTE como antes: otras pantallas lo usan.
 */

import * as bcrypt from 'bcrypt';
import type { INestApplication } from '@nestjs/common';
import supertest from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service';
import { bootstrapApp, loginAs } from './helpers/app-bootstrap';
import { cleanDb } from './helpers/db-cleaner';

const PIN = '135790';

describe('Facturas — listado con filtros y resumen del proveedor', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let request: ReturnType<typeof supertest>;
  let duenoToken: string;
  let cocineroToken: string;
  let pinaId: string;
  let carneId: string;
  const ids: Record<string, string> = {};

  const auth = (req: supertest.Test, token = duenoToken) => req.set('Authorization', `Bearer ${token}`);

  const crearInsumo = async (name: string, unitPurchase: string, conversionFactor: number) => {
    const res = await auth(request.post('/ingredients'))
      .send({ name, unitPurchase, unitRecipe: 'g', conversionFactor, thresholdMin: 0, isActive: true })
      .expect(201);
    return res.body.id as string;
  };

  /** Factura confirmada con UNA línea; `dias` atrás para ordenar la historia. */
  const facturar = async (
    clave: string,
    proveedor: { nit: string; name: string },
    numero: string,
    ingredientId: string,
    qty: number,
    unitPrice: number,
    dias: number,
  ) => {
    const res = await auth(request.post('/invoices/manual'))
      .send({
        supplierNit: proveedor.nit,
        supplierName: proveedor.name,
        invoiceNumber: numero,
        total: qty * unitPrice,
        items: [
          { entityType: 'INGREDIENT', ingredientId, descriptionRaw: 'línea', quantity: qty, unit: 'kg', unitPrice, total: qty * unitPrice },
        ],
      })
      .expect(201);
    const createdAt = new Date(Date.now() - dias * 86_400_000);
    await prisma.invoice.update({ where: { id: res.body.id }, data: { createdAt } });
    ids[clave] = res.body.id as string;
  };

  const FRUTAS = { nit: '900111222-1', name: 'Frutas del Valle' };
  const CARNES = { nit: '900333444-1', name: 'Carnes La Fama' };

  beforeAll(async () => {
    ({ app, prisma, request } = await bootstrapApp());
    const hash = await bcrypt.hash('dev12345', 10);
    for (const [email, role] of [
      ['dueno-browse@test.local', 'DUENO'],
      ['cocina-browse@test.local', 'COCINERO'],
    ] as const) {
      await prisma.user.create({
        data: { email, fullName: email, role, passwordHash: hash, mustChangePwd: false, active: true },
      });
    }
    duenoToken = await loginAs(request, 'dueno-browse@test.local');
    cocineroToken = await loginAs(request, 'cocina-browse@test.local');
    await auth(request.post('/approvals/pin')).send({ pin: PIN, password: 'dev12345' }).expect(201);

    pinaId = await crearInsumo('Piña oro', 'kg', 1000);
    carneId = await crearInsumo('Carne molida', 'kg', 1000);

    // De la más vieja a la más nueva: Frutas F-1, Carnes C-1, Frutas F-2, Frutas F-3.
    await facturar('f1', FRUTAS, 'F-1', pinaId, 10, 5000, 40);
    await facturar('c1', CARNES, 'C-1', carneId, 5, 20000, 30);
    await facturar('f2', FRUTAS, 'F-2', pinaId, 10, 6000, 20);
    await facturar('f3', FRUTAS, 'F-3', pinaId, 2, 100000, 1);
    // F-3 se cargó mal (por kg puso el bulto): se anula. No es compra.
    await auth(request.post(`/invoices/${ids.f3}/void`))
      .set('X-Approval-Pin', PIN)
      .send({ reason: 'Precio mal cargado' })
      .expect(201);
  });

  afterAll(async () => {
    await cleanDb(prisma);
    await app.close();
  });

  it('sin filtros trae todo, de la más nueva a la más vieja, con conteos por estado', async () => {
    const res = await auth(request.get('/invoices/browse')).expect(200);
    expect(res.body.rows.map((r: { invoiceNumber: string }) => r.invoiceNumber)).toEqual(['F-3', 'F-2', 'C-1', 'F-1']);
    expect(res.body.total).toBe(4);
    expect(res.body.statusCounts).toEqual({ all: 4, PENDING_REVIEW: 0, CONFIRMED: 3, REJECTED: 0, VOIDED: 1 });
    // Solo suman las confirmadas: la anulada no fue compra.
    expect(res.body.confirmedTotal).toBe(50000 + 100000 + 60000);
  });

  it('el texto busca en TODAS las facturas aunque la página sea de una sola', async () => {
    const res = await auth(request.get('/invoices/browse?q=C-1&limit=1')).expect(200);
    expect(res.body.rows).toHaveLength(1);
    expect(res.body.rows[0].invoiceNumber).toBe('C-1');
    expect(res.body.total).toBe(1);
  });

  it('busca por producto sin tildes ni mayúsculas ("PINA" encuentra "Piña oro")', async () => {
    const res = await auth(request.get('/invoices/browse?q=PINA')).expect(200);
    expect(res.body.rows.map((r: { invoiceNumber: string }) => r.invoiceNumber)).toEqual(['F-3', 'F-2', 'F-1']);
  });

  it('cada término tecleado tiene que aparecer: "frutas carne" no trae nada', async () => {
    const res = await auth(request.get('/invoices/browse?q=frutas%20carne')).expect(200);
    expect(res.body.total).toBe(0);
  });

  it('por proveedor + estado: las pestañas cuentan dentro del proveedor', async () => {
    const supplierId = (await prisma.supplier.findFirstOrThrow({ where: { name: FRUTAS.name } })).id;
    const res = await auth(request.get(`/invoices/browse?supplier_id=${supplierId}&status=CONFIRMED`)).expect(200);
    expect(res.body.rows.map((r: { invoiceNumber: string }) => r.invoiceNumber)).toEqual(['F-2', 'F-1']);
    expect(res.body.statusCounts).toMatchObject({ all: 3, CONFIRMED: 2, VOIDED: 1 });
  });

  it('el límite corta la página pero el total dice cuántas hay', async () => {
    const res = await auth(request.get('/invoices/browse?limit=2')).expect(200);
    expect(res.body.rows).toHaveLength(2);
    expect(res.body.total).toBe(4);
  });

  it('por pagar = confirmadas sin pagar; una anulada no es deuda con nadie', async () => {
    const res = await auth(request.get('/invoices/browse?payment=por-pagar')).expect(200);
    expect(res.body.total).toBe(3);
    const pagadas = await auth(request.get('/invoices/browse?payment=pagadas')).expect(200);
    expect(pagadas.body.total).toBe(0);
  });

  it('un filtro mal formado es 400 con un mensaje que se entiende', async () => {
    const malos: [string, string][] = [
      ['status=CUALQUIERA', 'Ese estado de factura no existe.'],
      ['supplier_id=abc', 'Ese proveedor no es válido.'],
      ['payment=todas', 'El filtro de pago no es válido.'],
      ['limit=0', 'Se pueden mostrar entre 1 y 1000 facturas.'],
    ];
    for (const [qs, msg] of malos) {
      const res = await auth(request.get(`/invoices/browse?${qs}`)).expect(400);
      expect(res.body.message).toBe(msg);
    }
  });

  it('el menú de proveedores va del que compraste más reciente al más viejo', async () => {
    const res = await auth(request.get('/invoices/supplier-options')).expect(200);
    expect(res.body.map((s: { name: string; invoiceCount: number }) => [s.name, s.invoiceCount])).toEqual([
      [FRUTAS.name, 3],
      [CARNES.name, 1],
    ]);
    expect(res.body[0].daysSinceLast).toBe(1);
  });

  it('el resumen del proveedor cuenta solo lo confirmado y compara precios por unidad de compra', async () => {
    const supplierId = (await prisma.supplier.findFirstOrThrow({ where: { name: FRUTAS.name } })).id;
    const res = await auth(request.get(`/invoices/supplier-stats/${supplierId}`)).expect(200);
    expect(res.body).toMatchObject({
      name: FRUTAS.name,
      invoiceCount: 2,
      confirmedTotal: 110000,
      averageTotal: 55000,
      averageDaysBetween: 20,
      unpaidCount: 2,
    });
    // La anulada (100.000 por kg) NO es el último precio: la compara F-2 contra F-1.
    expect(res.body.priceChanges).toEqual([
      expect.objectContaining({ name: 'Piña oro', unit: 'kg', previousCost: 5000, lastCost: 6000, changePct: 20, suspicious: false }),
    ]);
    expect(res.body.topItems).toEqual([{ name: 'Piña oro', total: 110000 }]);
    expect(res.body.months).toHaveLength(6);
    expect(res.body.months.reduce((a: number, m: { total: number }) => a + m.total, 0)).toBe(110000);
  });

  it('un proveedor que no existe es 404', async () => {
    await auth(request.get('/invoices/supplier-stats/00000000-0000-4000-8000-000000000000')).expect(404);
  });

  it('la cocina no ve compras: los tres endpoints son solo de administración', async () => {
    await auth(request.get('/invoices/browse'), cocineroToken).expect(403);
    await auth(request.get('/invoices/supplier-options'), cocineroToken).expect(403);
    await auth(request.get(`/invoices/supplier-stats/${carneId}`), cocineroToken).expect(403);
  });

  it('GET /invoices sigue respondiendo igual: un arreglo, sin conteos', async () => {
    const res = await auth(request.get('/invoices')).expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(4);
    const supplierId = (await prisma.supplier.findFirstOrThrow({ where: { name: CARNES.name } })).id;
    const porProveedor = await auth(request.get(`/invoices?supplier_id=${supplierId}&limit=10`)).expect(200);
    expect(porProveedor.body.map((r: { invoiceNumber: string }) => r.invoiceNumber)).toEqual(['C-1']);
  });
});
