import { Badge } from '@pos-tercos/ui';
import type { SupplierPriceChange } from '@pos-tercos/types';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { formatCop, formatDate } from '../../../lib/format';

/** Cuántos cambios se listan: más que esto ya no es un vistazo. */
const SHOWN = 6;

function pct(n: number): string {
  const abs = Math.abs(n).toLocaleString('es-CO', { maximumFractionDigits: 1 });
  return `${n > 0 ? '+' : '−'}${abs} %`;
}

/**
 * Qué productos le cambió de precio, última factura contra la anterior. Un
 * salto enorme se muestra como "Revisa la unidad": casi siempre es una factura
 * cargada por paquete y otra por unidad, no un alza.
 */
export function SupplierPriceChanges({
  changes,
  unchangedCount,
}: {
  changes: SupplierPriceChange[];
  unchangedCount: number;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold text-foreground">Precios que te cambió</h3>
      {changes.length === 0 ? (
        <p className="rounded-md bg-background px-3 py-3 text-sm text-muted-foreground">
          {unchangedCount > 0
            ? 'Sin cambios: lo que le compras seguido cuesta lo mismo que la vez anterior.'
            : 'Todavía no le has comprado un mismo producto dos veces.'}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {changes.slice(0, SHOWN).map((c) => (
            <li
              key={c.name}
              className="flex items-center justify-between gap-3 rounded-md bg-background px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{c.name}</p>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {formatCop(c.previousCost)} → {formatCop(c.lastCost)} por {c.unit.toLowerCase()} ·{' '}
                  {formatDate(c.lastAt, 'short')}
                </p>
              </div>
              <ChangeBadge change={c} />
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Costo por unidad de compra, última factura contra la anterior.
        {unchangedCount > 0 && changes.length > 0
          ? ` ${unchangedCount} ${unchangedCount === 1 ? 'producto sigue' : 'productos siguen'} igual.`
          : ''}
      </p>
    </div>
  );
}

function ChangeBadge({ change }: { change: SupplierPriceChange }) {
  if (change.suspicious) {
    return (
      <Badge
        tone="neutral"
        size="sm"
        className="shrink-0"
        title="El salto es tan grande que probablemente una de las dos facturas se cargó en otra unidad."
      >
        Revisa la unidad
      </Badge>
    );
  }
  const up = change.changePct > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <Badge tone={up ? 'warning' : 'success'} size="sm" className="shrink-0 tabular-nums">
      <Icon className="mr-0.5 h-3 w-3" aria-hidden />
      <span className="sr-only">{up ? 'Subió ' : 'Bajó '}</span>
      {pct(change.changePct)}
    </Badge>
  );
}
