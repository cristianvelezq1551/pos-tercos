'use client';

import type { FlowEntry, FlowOutflowKind } from '@pos-tercos/types';
import { formatCop } from '@pos-tercos/ui';
import { formatNumber } from '../../../lib/format';
import { itemsBought, subgroups, sumOf } from '../lib/flow-model';

/** Los pagos agrupados por proveedor, persona, concepto o destino. */
export function SubgroupList({
  entries,
  kind,
  destinationOf,
}: {
  entries: FlowEntry[];
  kind: FlowOutflowKind | null;
  destinationOf?: (e: FlowEntry) => string;
}) {
  return (
    <ul className="divide-y divide-border">
      {subgroups(entries, kind, destinationOf).map((s) => (
        <li key={s.name} className="flex items-baseline justify-between gap-3 py-2 text-sm">
          <span className="min-w-0 truncate text-foreground">
            {s.name}{' '}
            <span className="text-xs text-muted-foreground">
              · {s.count} {s.count === 1 ? 'pago' : 'pagos'}
            </span>
          </span>
          <span className="shrink-0 font-semibold tabular-nums">{formatCop(s.total)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Lo comprado por insumo, sumando todas las facturas. No incluye el domicilio
 * del proveedor ni los redondeos (no son de un insumo): por eso puede sumar
 * menos que lo pagado, y el pie lo dice.
 */
export function ItemsBoughtList({ entries }: { entries: FlowEntry[] }) {
  const items = itemsBought(entries);
  if (items.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Estas facturas no tienen renglones.</p>;
  }
  const extras = sumOf(entries, (e) => (e.freight ?? 0) + (e.rounding ?? 0));
  return (
    <div>
      <ul className="divide-y divide-border">
        {items.map((it) => (
          <li key={`${it.name}|${it.unit}`} className="flex items-baseline justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 text-foreground">
              {it.name}{' '}
              <span className="text-xs text-muted-foreground">
                · {formatNumber(it.quantity, { maxDecimals: 2 })} {it.unit} · {it.invoices}{' '}
                {it.invoices === 1 ? 'factura' : 'facturas'}
              </span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{formatCop(it.total)}</span>
          </li>
        ))}
      </ul>
      {Math.abs(extras) >= 0.01 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Además: {formatCop(extras)} de domicilios de proveedores y redondeos de las facturas.
        </p>
      ) : null}
    </div>
  );
}
