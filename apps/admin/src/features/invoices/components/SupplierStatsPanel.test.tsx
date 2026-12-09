// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import type { SupplierPurchaseStats } from '@pos-tercos/types';
import { describe, expect, it } from 'vitest';
import { InvoicesListFooter } from './InvoicesListFooter';
import { SupplierStatsPanel } from './SupplierStatsPanel';

const base: SupplierPurchaseStats = {
  supplierId: '3f2b1c4d-1111-4222-8333-444455556666',
  name: 'POSTOBON S.A',
  invoiceCount: 6,
  confirmedTotal: 1392669,
  averageTotal: 232112,
  averageDaysBetween: 19,
  firstAt: '2026-09-02T07:10:00.000Z',
  lastAt: '2026-12-06T05:48:58.000Z',
  daysSinceLast: 3,
  freightTotal: 0,
  unpaidCount: 0,
  months: [
    { month: '2026-07', total: 0 },
    { month: '2026-08', total: 0 },
    { month: '2026-09', total: 893408 },
    { month: '2026-10', total: 212400 },
    { month: '2026-11', total: 157511 },
    { month: '2026-12', total: 129350 },
  ],
  topItems: [{ name: 'Agua manzana brisa', total: 333677 }],
  priceChanges: [
    { name: 'Uva 400ml', unit: 'Unidad', previousCost: 1736, lastCost: 2083, changePct: 20, lastAt: '2026-12-06T05:48:58.000Z', suspicious: false },
    { name: 'Colombiana 400 ml', unit: 'Unidad', previousCost: 2083, lastCost: 1736, changePct: -16.7, lastAt: '2026-11-11T22:07:00.000Z', suspicious: false },
    { name: 'Servilleta', unit: 'Paquete', previousCost: 24, lastCost: 6000, changePct: 24900, lastAt: '2026-09-16T12:00:00.000Z', suspicious: true },
  ],
  unchangedCount: 4,
};

describe('SupplierStatsPanel', () => {
  it('dice si subió o bajó, y un salto absurdo lo manda a revisar la unidad', () => {
    render(<SupplierStatsPanel stats={base} isLatest />);
    expect(screen.getByText('Tu último proveedor')).toBeTruthy();
    expect(screen.getByText(/Subió/).parentElement?.textContent).toContain('+20 %');
    expect(screen.getByText(/Bajó/).parentElement?.textContent).toContain('−16,7 %');
    expect(screen.getByText('Revisa la unidad')).toBeTruthy();
    expect(screen.queryByText(/24\.900/)).toBeNull();
    expect(screen.getByText(/4 productos siguen igual/)).toBeTruthy();
  });

  it('avisa cuando lleva más del doble de lo usual sin pedirle', () => {
    render(<SupplierStatsPanel stats={{ ...base, daysSinceLast: 45 }} isLatest={false} />);
    expect(screen.getByText('Más tiempo del usual sin pedirle')).toBeTruthy();
    expect(screen.queryByText('Tu último proveedor')).toBeNull();
  });

  it('las facturas por pagar solo aparecen cuando hay', () => {
    const { rerender } = render(<SupplierStatsPanel stats={base} isLatest />);
    expect(screen.queryByText('Por pagar')).toBeNull();
    rerender(<SupplierStatsPanel stats={{ ...base, unpaidCount: 2 }} isLatest />);
    expect(screen.getByText('2 facturas')).toBeTruthy();
  });
});

describe('InvoicesListFooter', () => {
  it('dice cuántas se ven de cuántas hay y ofrece la página siguiente', () => {
    render(
      <InvoicesListFooter params={{ q: 'pan' }} shown={100} total={279} confirmedTotal={41632466} confirmedFreight={0} />,
    );
    expect(screen.getByText(/Mostrando/).textContent).toContain('100');
    expect(screen.getByText(/de 279 facturas/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver más' }).getAttribute('href')).toBe('/invoices?q=pan&mostrar=200');
  });

  it('cuando se ve todo no ofrece "Ver más"', () => {
    render(<InvoicesListFooter params={{}} shown={6} total={6} confirmedTotal={10} confirmedFreight={0} />);
    expect(screen.queryByRole('link', { name: 'Ver más' })).toBeNull();
  });
});
