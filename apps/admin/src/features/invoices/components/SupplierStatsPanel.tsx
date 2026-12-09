import Link from 'next/link';
import { Badge } from '@pos-tercos/ui';
import type { SupplierPurchaseStats } from '@pos-tercos/types';
import { formatCop, formatDate } from '../../../lib/format';
import { haceDias } from '../lib/hace-dias';
import { SupplierMonthBars } from './SupplierMonthBars';
import { SupplierPriceChanges } from './SupplierPriceChanges';
import { SupplierTopItems } from './SupplierTopItems';

/** Sin pedirle en el doble de lo habitual, vale la pena notarlo. */
const LATE_FACTOR = 2;

interface Kpi {
  label: string;
  value: string;
  hint: string;
  warn?: boolean;
}

function kpisOf(s: SupplierPurchaseStats): Kpi[] {
  const late =
    s.averageDaysBetween !== null &&
    s.daysSinceLast !== null &&
    s.daysSinceLast > s.averageDaysBetween * LATE_FACTOR;
  const kpis: Kpi[] = [
    {
      label: 'Comprado en total',
      value: formatCop(s.confirmedTotal),
      hint: s.firstAt
        ? `${s.invoiceCount} ${s.invoiceCount === 1 ? 'factura' : 'facturas'} desde ${formatDate(s.firstAt)}`
        : 'Sin facturas confirmadas',
    },
    { label: 'Promedio por factura', value: s.averageTotal !== null ? formatCop(s.averageTotal) : '—', hint: 'Lo que cuesta cada pedido' },
    {
      label: 'Le compras cada',
      value: s.averageDaysBetween !== null ? `~${Math.max(1, Math.round(s.averageDaysBetween))} días` : '—',
      hint: s.averageDaysBetween !== null ? 'En promedio' : 'Le compraste un solo día',
    },
    {
      label: 'Última compra',
      value: s.daysSinceLast !== null ? haceDias(s.daysSinceLast) : '—',
      hint: late ? 'Más tiempo del usual sin pedirle' : s.lastAt ? formatDate(s.lastAt) : '',
      warn: late,
    },
    {
      label: 'Domicilio pagado',
      value: formatCop(s.freightTotal),
      hint: s.freightTotal > 0 ? 'Aparte de los productos' : 'Nunca cobró domicilio',
    },
  ];
  if (s.unpaidCount > 0) {
    kpis.push({
      label: 'Por pagar',
      value: `${s.unpaidCount} ${s.unpaidCount === 1 ? 'factura' : 'facturas'}`,
      hint: 'Confirmadas y sin pagar',
      warn: true,
    });
  }
  return kpis;
}

/**
 * Resumen de lo que se le compra al proveedor elegido. Solo lee: no cambia
 * nada de las facturas ni del costeo. Cuenta solo facturas confirmadas.
 */
export function SupplierStatsPanel({
  stats,
  isLatest,
}: {
  stats: SupplierPurchaseStats;
  isLatest: boolean;
}) {
  const kpis = kpisOf(stats);
  return (
    <section
      aria-labelledby="supplier-stats-title"
      className="mb-5 space-y-5 rounded-lg border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 id="supplier-stats-title" className="truncate text-lg font-semibold text-foreground">
            {stats.name}
          </h2>
          {isLatest ? (
            <Badge tone="neutral" size="sm">
              Tu último proveedor
            </Badge>
          ) : null}
        </div>
        <Link
          href={`/suppliers/${stats.supplierId}`}
          className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary hover:underline"
        >
          Abrir ficha del proveedor →
        </Link>
      </div>

      <dl className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${kpis.length > 5 ? 'xl:grid-cols-6' : 'xl:grid-cols-5'}`}>
        {kpis.map((k) => (
          <div key={k.label} className="min-w-0 rounded-md border border-border bg-background px-3 py-2.5">
            <dt className="text-xs text-muted-foreground">{k.label}</dt>
            <dd className="mt-0.5 truncate text-lg font-semibold tabular-nums text-foreground">{k.value}</dd>
            <dd className={k.warn ? 'text-xs text-warning' : 'text-xs text-muted-foreground'}>{k.hint}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-3">
        <SupplierMonthBars months={stats.months} />
        <SupplierPriceChanges changes={stats.priceChanges} unchangedCount={stats.unchangedCount} />
        <SupplierTopItems items={stats.topItems} />
      </div>
    </section>
  );
}
