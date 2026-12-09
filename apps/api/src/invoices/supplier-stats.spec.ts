import {
  averageDaysBetween,
  computePriceChanges,
  daysSince,
  monthlySpend,
  topItems,
  type PurchaseLine,
} from './supplier-stats';

/** Mediodía local: lejos de la medianoche, el día no depende de la zona. */
const dia = (ymd: string, hora = 12): Date => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y!, m! - 1, d!, hora);
};

const linea = (over: Partial<PurchaseLine>): PurchaseLine => ({
  invoiceId: 'f1',
  invoiceAt: dia('2026-11-01'),
  key: 'I:uva',
  name: 'Uva 400ml',
  unitPurchase: 'unidad',
  conversionFactor: 1,
  delta: 10,
  unitCost: 1000,
  ...over,
});

describe('computePriceChanges', () => {
  it('compara la última factura contra la anterior, no contra la primera', () => {
    const { changes } = computePriceChanges([
      linea({ invoiceId: 'a', invoiceAt: dia('2026-10-01'), unitCost: 500 }),
      linea({ invoiceId: 'b', invoiceAt: dia('2026-11-01'), unitCost: 1000 }),
      linea({ invoiceId: 'c', invoiceAt: dia('2026-12-01'), unitCost: 1200 }),
    ]);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ previousCost: 1000, lastCost: 1200, changePct: 20, suspicious: false });
  });

  it('muestra el costo por unidad de COMPRA (factor de conversión)', () => {
    const { changes } = computePriceChanges([
      linea({ invoiceId: 'a', unitCost: 10, conversionFactor: 1000, unitPurchase: 'kg' }),
      linea({ invoiceId: 'b', invoiceAt: dia('2026-11-20'), unitCost: 11, conversionFactor: 1000, unitPurchase: 'kg' }),
    ]);
    expect(changes[0]).toMatchObject({ unit: 'kg', previousCost: 10000, lastCost: 11000, changePct: 10 });
  });

  it('promedia dos líneas del mismo producto en una factura, ponderado por cantidad', () => {
    const { changes } = computePriceChanges([
      linea({ invoiceId: 'a', unitCost: 1000 }),
      linea({ invoiceId: 'b', invoiceAt: dia('2026-11-20'), delta: 30, unitCost: 1000 }),
      linea({ invoiceId: 'b', invoiceAt: dia('2026-11-20'), delta: 10, unitCost: 1400 }),
    ]);
    expect(changes[0]!.lastCost).toBe(1100);
  });

  it('un cambio menor al 1 % cuenta como "sin cambio"', () => {
    const r = computePriceChanges([
      linea({ invoiceId: 'a', unitCost: 1000 }),
      linea({ invoiceId: 'b', invoiceAt: dia('2026-11-20'), unitCost: 1005 }),
    ]);
    expect(r.changes).toEqual([]);
    expect(r.unchangedCount).toBe(1);
  });

  it('un salto de más de 150 % se marca sospechoso y va al final', () => {
    const { changes } = computePriceChanges([
      linea({ key: 'I:serv', name: 'Servilleta', invoiceId: 'a', unitCost: 24 }),
      linea({ key: 'I:serv', name: 'Servilleta', invoiceId: 'b', invoiceAt: dia('2026-11-20'), unitCost: 6000 }),
      linea({ key: 'I:uva', invoiceId: 'a', unitCost: 1000 }),
      linea({ key: 'I:uva', invoiceId: 'b', invoiceAt: dia('2026-11-20'), unitCost: 900 }),
    ]);
    expect(changes.map((c) => [c.name, c.suspicious])).toEqual([
      ['Uva 400ml', false],
      ['Servilleta', true],
    ]);
  });

  it('un producto comprado una sola vez no tiene con qué compararse', () => {
    expect(computePriceChanges([linea({})])).toEqual({ changes: [], unchangedCount: 0 });
  });
});

describe('averageDaysBetween', () => {
  it('cuenta días de compra distintos: dos facturas el mismo día son una visita', () => {
    expect(averageDaysBetween([dia('2026-11-01', 9), dia('2026-11-01', 18), dia('2026-11-11')])).toBe(10);
  });

  it('con un solo día de compra no hay promedio', () => {
    expect(averageDaysBetween([dia('2026-11-01', 9), dia('2026-11-01', 18)])).toBeNull();
  });
});

describe('daysSince', () => {
  it('cuenta días calendario, no horas: anoche a las 23:00 fue "ayer"', () => {
    expect(daysSince(dia('2026-12-08', 23), dia('2026-12-09', 7))).toBe(1);
    expect(daysSince(dia('2026-12-09', 1), dia('2026-12-09', 23))).toBe(0);
  });
});

describe('monthlySpend', () => {
  it('trae los últimos meses con los que no tuvieron compra en cero', () => {
    const meses = monthlySpend(
      [
        { at: dia('2026-10-05'), total: 100 },
        { at: dia('2026-12-02'), total: 50 },
        { at: dia('2026-12-03'), total: 25 },
        { at: dia('2026-01-10'), total: 999 },
      ],
      dia('2026-12-09'),
      3,
    );
    expect(meses).toEqual([
      { month: '2026-10', total: 100 },
      { month: '2026-11', total: 0 },
      { month: '2026-12', total: 75 },
    ]);
  });
});

describe('topItems', () => {
  it('suma por producto y ordena de mayor a menor', () => {
    expect(
      topItems(
        [
          { key: 'a', name: 'Pan', total: 100 },
          { key: 'b', name: 'Papa', total: 300 },
          { key: 'a', name: 'Pan', total: 250 },
        ],
        5,
      ),
    ).toEqual([
      { name: 'Pan', total: 350 },
      { name: 'Papa', total: 300 },
    ]);
  });
});
