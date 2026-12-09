import type { FlowEntry, TreasuryMonthFlow } from '@pos-tercos/types';
import { describe, expect, it } from 'vitest';
import {
  bridgeRows,
  bridgeScale,
  filterEntries,
  itemsBought,
  normalizeUnit,
  openingLabel,
  pocketRows,
  sortEntries,
  subgroups,
} from './flow-model';

const amounts = (cash: number, bank: number) => ({ cash, bank, total: cash + bank });

function entry(o: Partial<FlowEntry> & { id: string }): FlowEntry {
  return {
    kind: 'INVOICE',
    at: '2026-12-02T15:00:00.000Z',
    title: 'Proveedor',
    detail: null,
    href: null,
    note: null,
    cash: 0,
    bank: 0,
    total: 0,
    ...o,
    group: o.group ?? o.title ?? 'Proveedor',
  };
}

function flow(o: Partial<TreasuryMonthFlow> = {}): TreasuryMonthFlow {
  const inv = entry({ id: 'i1', title: 'Pollos SA', group: 'Pollos SA', cash: 100, bank: 400, total: 500 });
  const luz = entry({ id: 'f1', kind: 'FIXED_COST', title: 'Luz', group: 'Servicios', bank: 200, total: 200 });
  return {
    year: 2026,
    month: 12,
    from: '2026-12-01T05:00:00.000Z',
    to: '2027-01-01T04:59:59.999Z',
    asOf: '2026-12-09T15:00:00.000Z',
    status: 'IN_PROGRESS',
    anchorDate: '2026-09-01',
    coverage: 'FULL',
    opening: amounts(1_000, 2_000),
    closing: amounts(1_150, 2_400),
    income: { ...amounts(300, 1_000), count: 5, days: [] },
    adjustments: { ...amounts(-50, 0), items: [] },
    transfers: { cashToBank: 100, bankToCash: 100, items: [] },
    outflows: {
      ...amounts(100, 600),
      count: 2,
      groups: [
        { key: 'INVENTORY', kind: 'INVENTORY', label: 'Inventario', ...amounts(100, 400), entries: [inv] },
        { key: 'FIXED:Servicios', kind: 'FIXED', label: 'Servicios', ...amounts(0, 200), entries: [luz] },
      ],
    },
    pending: { total: 1_000, byResponsible: [{ responsible: 'Alquiler', total: 1_000 }], freeAfter: 2_550 },
    drawer: { inTotal: 0, outTotal: 0, items: [] },
    ...o,
  };
}

describe('bridgeRows', () => {
  it('va de la apertura al cierre sumando y restando, y el último tramo cae en el cierre', () => {
    const f = flow();
    const rows = bridgeRows(f);
    expect(rows.map((r) => r.id)).toEqual([
      'open',
      'sales',
      'adj',
      'g:INVENTORY',
      'g:FIXED:Servicios',
      'close',
      'pending',
      'free',
    ]);
    const lastStep = rows[rows.findIndex((r) => r.id === 'close') - 1]!;
    // 3000 + 1300 − 50 − 500 − 200 = 3550 = cierre: el puente cuadra solo.
    expect(lastStep.end).toBe(f.closing!.total);
    expect(rows.find((r) => r.id === 'adj')!.label).toBe('− Ajustes de tesorería');
    expect(rows.find((r) => r.id === 'free')!.value).toBe(2_550);
  });

  it('un mes cerrado no muestra lo pendiente; un mes sin saldos no tiene puente', () => {
    expect(bridgeRows(flow({ status: 'CLOSED', pending: null })).some((r) => r.tone === 'pending')).toBe(false);
    expect(bridgeRows(flow({ opening: null, closing: null }))).toEqual([]);
  });

  it('la escala incluye el cero y lo negativo', () => {
    const pos = bridgeScale([{ id: 'a', label: '', value: -10, tone: 'out', start: 0, end: -10 }, { id: 'b', label: '', value: 30, tone: 'in', start: 0, end: 30 }]);
    expect(pos(-10)).toBe(0);
    expect(pos(30)).toBe(100);
    expect(pos(0)).toBe(25);
  });
});

describe('pocketRows', () => {
  it('cada bolsillo cuadra solo: arrancó + ventas − pagos ± traspasos ± ajustes = cierre', () => {
    const rows = pocketRows(flow());
    const last = rows[rows.length - 1]!;
    const body = rows.slice(0, -1);
    expect(body.reduce((a, r) => a + r.cash, 0)).toBe(last.cash);
    expect(body.reduce((a, r) => a + r.bank, 0)).toBe(last.bank);
    expect(rows.map((r) => r.label)).toEqual(['Arrancó', '+ Ventas', '− Pagos', '± Traspasos', '± Ajustes', 'Tienes hoy']);
  });
});

describe('openingLabel', () => {
  it('si tesorería empezó a mitad de mes, lo dice', () => {
    expect(openingLabel(flow({ coverage: 'FROM_ANCHOR', anchorDate: '2026-12-15' }))).toBe(
      'Arrancó el 15 (inicio de tesorería)',
    );
    expect(openingLabel(flow())).toBe('Arrancó el mes');
  });
});

describe('detalle', () => {
  const entries = [
    entry({ id: 'a', title: 'Distribuidora', cash: 50, total: 50, at: '2026-12-03T10:00:00Z', lines: [{ name: 'Pechuga', quantity: 1, unit: 'kg', total: 50 }] }),
    entry({ id: 'b', title: 'Panadería', bank: 80, total: 80, at: '2026-12-01T10:00:00Z' }),
    entry({ id: 'c', title: 'Distribuidora', cash: 10, bank: 10, total: 20, at: '2026-12-02T10:00:00Z' }),
  ];

  it('busca también en lo que se compró y filtra por bolsillo', () => {
    expect(filterEntries(entries, 'pechuga', 'all').map((e) => e.id)).toEqual(['a']);
    expect(filterEntries(entries, '', 'EFECTIVO').map((e) => e.id)).toEqual(['a', 'c']);
    expect(filterEntries(entries, '', 'CUENTA').map((e) => e.id)).toEqual(['b', 'c']);
  });

  it('ordena por fecha o por monto', () => {
    expect(sortEntries(entries, 'date').map((e) => e.id)).toEqual(['b', 'c', 'a']);
    expect(sortEntries(entries, 'amount').map((e) => e.id)).toEqual(['b', 'a', 'c']);
  });

  it('agrupa y los grupos suman lo mismo que los pagos', () => {
    const g = subgroups(entries, 'INVENTORY');
    expect(g.map((s) => [s.name, s.total, s.count])).toEqual([
      ['Panadería', 80, 1],
      ['Distribuidora', 70, 2],
    ]);
  });
});

describe('itemsBought', () => {
  it('suma un insumo a través de facturas aunque la unidad venga escrita distinto', () => {
    const items = itemsBought([
      entry({ id: 'x', lines: [{ name: 'Pan', quantity: 10, unit: 'Unidades', total: 20_000 }, { name: 'Queso', quantity: 2, unit: 'kg', total: 30_000 }] }),
      entry({ id: 'y', lines: [{ name: 'Pan', quantity: 5, unit: 'und', total: 10_000 }] }),
    ]);
    expect(items.map((i) => [i.name, i.quantity, i.total, i.invoices])).toEqual([
      ['Pan', 15, 30_000, 2],
      ['Queso', 2, 30_000, 1],
    ]);
  });

  it('normaliza las unidades comunes', () => {
    expect(['Unidades', 'unidad', 'und', 'UN'].map(normalizeUnit)).toEqual(['unidad', 'unidad', 'unidad', 'unidad']);
    expect(['Gramos', 'gr', 'kg', 'Litros'].map(normalizeUnit)).toEqual(['gramo', 'gr', 'kg', 'litro']);
  });
});
