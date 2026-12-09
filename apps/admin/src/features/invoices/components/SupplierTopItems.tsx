import type { SupplierTopItem } from '@pos-tercos/types';
import { formatCop } from '../../../lib/format';

/** En qué se le deja la plata a ese proveedor. */
export function SupplierTopItems({ items }: { items: SupplierTopItem[] }) {
  const max = Math.max(1, ...items.map((i) => i.total));
  return (
    <div className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold text-foreground">Lo que más le compras</h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin compras confirmadas todavía.</p>
      ) : (
        <ul className="space-y-2.5">
          {items.map((it) => (
            <li key={it.name} className="space-y-1">
              <div className="flex justify-between gap-3 text-sm">
                <span className="truncate text-foreground">{it.name}</span>
                <span className="shrink-0 tabular-nums text-ink-200">{formatCop(it.total)}</span>
              </div>
              <div className="h-1.5 rounded-full bg-background" aria-hidden>
                <div
                  className="h-1.5 rounded-full bg-ink-300"
                  style={{ width: `${Math.round((it.total / max) * 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Suma de lo facturado en todas sus compras, sin domicilio.
      </p>
    </div>
  );
}
