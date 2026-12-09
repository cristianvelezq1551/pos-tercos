import type { SupplierMonthSpend } from '@pos-tercos/types';
import { formatCop } from '../../../lib/format';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** Alto de la barra más alta, en px. */
const MAX_BAR_PX = 96;

function mesCorto(ym: string): string {
  return MESES[Number(ym.slice(5, 7)) - 1] ?? ym;
}

/** "$1,4 M" / "$893 mil": cabe encima de una barra angosta. */
function montoCorto(n: number): string {
  if (n >= 1_000_000) {
    return `$${(n / 1_000_000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M`;
  }
  if (n >= 1_000) return `$${Math.round(n / 1_000)} mil`;
  return n > 0 ? formatCop(n) : '—';
}

/** Lo comprado por mes. El mes en curso va resaltado: todavía no terminó. */
export function SupplierMonthBars({ months }: { months: SupplierMonthSpend[] }) {
  const max = Math.max(1, ...months.map((m) => m.total));
  return (
    <div className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold text-foreground">Cuánto le compras por mes</h3>
      <ol className="flex h-36 items-end gap-2 border-b border-border pb-0.5" aria-label="Compras por mes">
        {months.map((m, i) => {
          const current = i === months.length - 1;
          return (
            <li key={m.month} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
              <span className="whitespace-nowrap text-[0.6875rem] tabular-nums text-ink-200">
                {montoCorto(m.total)}
              </span>
              <span
                aria-hidden
                className={
                  current ? 'w-full max-w-12 rounded-t bg-primary' : 'w-full max-w-12 rounded-t bg-ink-500'
                }
                style={{ height: `${Math.max(2, Math.round((m.total / max) * MAX_BAR_PX))}px` }}
              />
              <span className="sr-only">
                {mesCorto(m.month)}: {formatCop(m.total)}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="flex gap-2" aria-hidden>
        {months.map((m) => (
          <span key={m.month} className="flex-1 text-center text-xs capitalize text-muted-foreground">
            {mesCorto(m.month)}
          </span>
        ))}
      </div>
    </div>
  );
}
