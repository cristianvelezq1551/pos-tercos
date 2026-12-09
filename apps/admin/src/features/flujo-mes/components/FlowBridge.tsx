'use client';

import type { TreasuryMonthFlow } from '@pos-tercos/types';
import { cn, formatCop } from '@pos-tercos/ui';
import {
  bridgeRows,
  bridgeScale,
  type BridgeRow,
  type BridgeTone,
  type FlowOpen,
} from '../lib/flow-model';

const BAR: Record<BridgeTone, string> = {
  base: 'bg-ink-400',
  in: 'bg-success',
  out: 'bg-destructive/80',
  end: 'bg-foreground/70',
  pending: 'bg-warning',
  free: 'bg-success/70',
};

/**
 * El puente de la plata: del saldo con que arrancó el mes al de hoy, sumando
 * lo que entró y restando cada destino. Cada tramo se abre con su detalle.
 */
export function FlowBridge({
  flow,
  onOpen,
}: {
  flow: TreasuryMonthFlow;
  onOpen: (open: FlowOpen) => void;
}) {
  const rows = bridgeRows(flow);
  if (rows.length === 0) return null;
  const pos = bridgeScale(rows);
  return (
    <ol className="space-y-1.5" aria-label="Cómo se movió la plata en el mes">
      {rows.map((r) => (
        <li key={r.id}>
          <BridgeLine row={r} pos={pos} onOpen={onOpen} />
        </li>
      ))}
    </ol>
  );
}

function BridgeLine({
  row,
  pos,
  onOpen,
}: {
  row: BridgeRow;
  pos: (v: number) => number;
  onOpen: (open: FlowOpen) => void;
}) {
  const left = pos(Math.min(row.start, row.end));
  const width = Math.max(0.6, Math.abs(pos(row.end) - pos(row.start)));
  const total = row.tone === 'base' || row.tone === 'end' || row.tone === 'free';
  const content = (
    <>
      <span
        className={cn('min-w-0 truncate text-sm', total ? 'font-semibold text-foreground' : 'text-foreground')}
        title={row.label}
      >
        {row.label}
      </span>
      {/* En celular la barra va en su propia línea: al lado del rótulo y el monto
          quedaba de 70 px y no se leía la proporción. */}
      <span
        className="relative order-last col-span-2 h-2.5 rounded-full bg-muted sm:order-none sm:col-span-1 sm:h-3"
        aria-hidden="true"
      >
        <span
          className={cn('absolute inset-y-0 rounded-full', BAR[row.tone])}
          style={{ left: `${left.toFixed(2)}%`, width: `${width.toFixed(2)}%` }}
        />
      </span>
      <span
        className={cn(
          'whitespace-nowrap text-right text-sm tabular-nums',
          total ? 'font-bold text-foreground' : 'font-medium',
          row.tone === 'out' && 'text-destructive',
          row.tone === 'in' && 'text-success',
        )}
      >
        {row.value < 0 ? '−' : ''}
        {formatCop(Math.abs(row.value))}
      </span>
    </>
  );
  const grid =
    'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 sm:grid-cols-[minmax(0,13rem)_minmax(4rem,1fr)_auto]';
  if (!row.open) return <div className={cn(grid, total && 'bg-muted/40')}>{content}</div>;
  const open = row.open;
  return (
    <button
      type="button"
      onClick={() => onOpen(open)}
      aria-label={`${row.label}: ${formatCop(Math.abs(row.value))}. Ver el detalle`}
      className={cn(
        grid,
        'min-h-[44px] text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      {content}
    </button>
  );
}
