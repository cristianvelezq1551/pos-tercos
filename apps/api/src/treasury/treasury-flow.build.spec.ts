import type { FlowEntry, FlowTreasuryMovement } from '@pos-tercos/types';
import {
  applyDelta,
  fixedEntry,
  groupOutflows,
  invoiceEntry,
  monthDelta,
  payableEntry,
  payrollWeekEntry,
  pocketAmounts,
  salesByDay,
  splitTreasuryMovements,
} from './treasury-flow.build';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h, 0, 0);

describe('salesByDay', () => {
  it('agrupa por día LOCAL y reparte por bolsillo según el método', () => {
    const r = salesByDay([
      { saleId: 'a', paidAt: at(2026, 12, 1, 9), method: 'CASH', amount: 10_000, saleTotal: 10_000, deliveryFee: 0 },
      { saleId: 'b', paidAt: at(2026, 12, 1, 23), method: 'TRANSFER', amount: 20_000, saleTotal: 20_000, deliveryFee: 0 },
      { saleId: 'c', paidAt: at(2026, 12, 2, 0), method: 'NEQUI', amount: 5_000, saleTotal: 5_000, deliveryFee: 0 },
    ]);
    expect(r).toMatchObject({ cash: 10_000, bank: 25_000, total: 35_000, count: 3 });
    expect(r.days.map((d) => [d.date, d.total, d.count])).toEqual([
      ['2026-12-01', 30_000, 2],
      ['2026-12-02', 5_000, 1],
    ]);
  });

  it('el envío no entra: cada pago va neto de su parte (§7.v30)', () => {
    // Cuenta dividida 50/50 de una venta de $30.000 con $10.000 de envío.
    const r = salesByDay([
      { saleId: 'a', paidAt: at(2026, 12, 3), method: 'CASH', amount: 15_000, saleTotal: 30_000, deliveryFee: 10_000 },
      { saleId: 'a', paidAt: at(2026, 12, 3), method: 'TRANSFER', amount: 15_000, saleTotal: 30_000, deliveryFee: 10_000 },
    ]);
    expect(r).toMatchObject({ cash: 10_000, bank: 10_000, total: 20_000, count: 1 });
    expect(r.days[0]).toMatchObject({ count: 1, total: 20_000 });
  });
});

describe('invoiceEntry', () => {
  it('el detalle suma exacto lo pagado: renglones + domicilio + redondeo', () => {
    const e = invoiceEntry({
      id: 'inv-1',
      paidAt: at(2026, 12, 4),
      cash: 0,
      bank: 50_400,
      note: null,
      supplierName: 'Distribuidora',
      invoiceNumber: 'F-9',
      freight: 3_000,
      lines: [
        { name: 'Pan', quantity: 10, unit: 'und', total: 20_000 },
        { name: 'Queso', quantity: 2, unit: 'kg', total: 27_000 },
      ],
    });
    expect(e).toMatchObject({ kind: 'INVOICE', total: 50_400, freight: 3_000, rounding: 400 });
    expect(e.href).toBe('/invoices/inv-1');
    expect(e.detail).toBe('Factura F-9');
    const linesTotal = e.lines!.reduce((a, l) => a + l.total, 0);
    expect(linesTotal + e.freight! + e.rounding!).toBe(e.total);
  });

  it('sin proveedor no queda un título vacío', () => {
    const e = invoiceEntry({
      id: 'x', paidAt: at(2026, 12, 4), cash: 1_000, bank: 0, note: null,
      supplierName: null, invoiceNumber: null, freight: 0, lines: [],
    });
    expect(e.title).toBe('Sin proveedor');
    expect(e.detail).toBeNull();
  });
});

describe('fixedEntry', () => {
  const base = {
    id: 'p', paidAt: at(2026, 12, 5), cash: 0, bank: 1_682_000, note: null,
    periodYear: 2026, periodMonth: 12, costNote: null,
  };
  it('un costo recurrente es su categoría, con el período pagado', () => {
    const e = fixedEntry({ ...base, name: 'Arriendo local', category: 'Alquiler', frequency: 'MONTHLY' });
    expect(e).toMatchObject({ kind: 'FIXED_COST', group: 'Alquiler', detail: 'Mes de dic 2026' });
  });
  it('un gasto único usa la nota del gasto si el pago no trae una', () => {
    const e = fixedEntry({
      ...base, name: 'Aceite', category: 'Otros', frequency: 'ONE_TIME', costNote: 'Bidón 18 L',
    });
    expect(e).toMatchObject({ kind: 'ONE_TIME', detail: null, note: 'Bidón 18 L' });
  });
  it('categoría vacía cae en Otros', () => {
    expect(fixedEntry({ ...base, name: 'x', category: '  ', frequency: 'MONTHLY' }).group).toBe('Otros');
  });
});

describe('groupOutflows', () => {
  const pay = (over: Partial<FlowEntry>): FlowEntry =>
    payableEntry({
      id: over.id ?? 'pa', paidAt: at(2026, 12, 6), cash: over.cash ?? 0, bank: over.bank ?? 0,
      note: null, beneficiary: 'Socio', description: 'Retiro', isExpense: false,
    });

  it('cada categoría de costo fijo es su propio destino y todos suman lo que salió', () => {
    const entries: FlowEntry[] = [
      fixedEntry({ id: '1', paidAt: at(2026, 12, 2), cash: 0, bank: 300, note: null, name: 'Luz', category: 'Servicios', frequency: 'MONTHLY', periodYear: 2026, periodMonth: 12, costNote: null }),
      fixedEntry({ id: '2', paidAt: at(2026, 12, 1), cash: 0, bank: 200, note: null, name: 'Agua', category: 'Servicios', frequency: 'MONTHLY', periodYear: 2026, periodMonth: 12, costNote: null }),
      fixedEntry({ id: '3', paidAt: at(2026, 12, 1), cash: 0, bank: 900, note: null, name: 'Local', category: 'Alquiler', frequency: 'MONTHLY', periodYear: 2026, periodMonth: 12, costNote: null }),
      payrollWeekEntry({ id: '4', paidAt: at(2026, 12, 3), cash: 100, bank: 50, note: null, personName: 'Ana', periodStart: new Date(Date.UTC(2026, 11, 1)) }),
      pay({ id: '5', cash: 70 }),
    ];
    const groups = groupOutflows(entries);
    expect(groups.map((g) => [g.label, g.total])).toEqual([
      ['Alquiler', 900],
      ['Servicios', 500],
      ['Nómina', 150],
      ['Compromisos pagados', 70],
    ]);
    // Los pagos de un destino van por fecha.
    expect(groups[1]!.entries.map((e) => e.id)).toEqual(['2', '1']);
    const total = groups.reduce((a, g) => a + g.total, 0);
    expect(total).toBe(entries.reduce((a, e) => a + e.total, 0));
  });

  it('la semana de nómina se rotula con su fecha-solo sin correrse de día', () => {
    const e = payrollWeekEntry({
      id: 'w', paidAt: at(2026, 12, 8), cash: 1, bank: 0, note: null, personName: 'Ana',
      periodStart: new Date(Date.UTC(2026, 11, 1)),
    });
    expect(e.detail).toBe('Semana del 1 dic');
  });
});

describe('splitTreasuryMovements + saldos', () => {
  const mv = (o: Partial<FlowTreasuryMovement>): FlowTreasuryMovement => ({
    id: 'm', kind: 'TRANSFER', at: '', fromPocket: null, toPocket: null, pocket: null,
    amount: 0, reason: '', actorName: null, ...o,
  });

  it('un traspaso no cambia el total; un ajuste sí', () => {
    const s = splitTreasuryMovements([
      mv({ kind: 'TRANSFER', fromPocket: 'EFECTIVO', toPocket: 'CUENTA', amount: 300 }),
      mv({ kind: 'TRANSFER', fromPocket: 'CUENTA', toPocket: 'EFECTIVO', amount: 100 }),
      mv({ kind: 'ADJUSTMENT', pocket: 'EFECTIVO', amount: -50 }),
      mv({ kind: 'ADJUSTMENT', pocket: 'CUENTA', amount: 20 }),
    ]);
    expect(s.transfers).toMatchObject({ cashToBank: 300, bankToCash: 100 });
    expect(s.adjustments).toMatchObject({ cash: -50, bank: 20, total: -30 });

    const opening = pocketAmounts(1_000, 2_000);
    const delta = monthDelta(pocketAmounts(400, 600), s.adjustments, pocketAmounts(100, 200), s.transfers);
    const closing = applyDelta(opening, delta);
    // Efectivo: 1000 + 400 − 50 − 100 − 300 + 100 = 1050. Cuenta: 2000 + 600 + 20 − 200 + 300 − 100 = 2620.
    expect(closing).toEqual({ cash: 1_050, bank: 2_620, total: 3_670 });
  });
});
