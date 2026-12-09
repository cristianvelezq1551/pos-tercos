'use client';

import type { TreasuryMonthFlow } from '@pos-tercos/types';
import { Card, cn, formatCop } from '@pos-tercos/ui';
import { pocketRows, type FlowOpen, type PocketRow } from '../lib/flow-model';

const signed = (v: number) => `${v < 0 ? '−' : ''}${formatCop(Math.abs(v))}`;

/** Columnas de ancho FIJO: con `auto` cada fila mediría distinto y no alinearían. */
const COLS = 'grid grid-cols-[minmax(0,1fr)_6.25rem_6.25rem] gap-x-3 sm:grid-cols-[minmax(0,1fr)_7.25rem_7.25rem]';

/** Las mismas cuentas del puente, en dos columnas: efectivo y cuenta. */
export function FlowPockets({
  flow,
  onOpen,
}: {
  flow: TreasuryMonthFlow;
  onOpen: (open: FlowOpen) => void;
}) {
  const rows = pocketRows(flow);
  if (rows.length === 0) return null;
  return (
    <Card className="px-5 py-4">
      <h3 className="font-display text-base font-bold text-foreground">Por bolsillo</h3>
      <div className={cn(COLS, 'mt-2 px-1 text-xs font-semibold text-muted-foreground')}>
        <span />
        <span className="text-right">Efectivo</span>
        <span className="text-right">Cuenta</span>
      </div>
      <ul className="mt-1 text-xs sm:text-sm">
        {rows.map((r) => (
          <li key={r.label} className={cn(r.strong && 'mt-1 border-t border-border pt-1')}>
            <PocketLine row={r} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function PocketLine({ row, onOpen }: { row: PocketRow; onOpen: (open: FlowOpen) => void }) {
  const cells = (
    <>
      <span className={cn('min-w-0 truncate', row.strong ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
        {row.label}
      </span>
      {[row.cash, row.bank].map((v, i) => (
        <span
          key={i}
          className={cn('whitespace-nowrap text-right tabular-nums', row.strong ? 'font-bold text-foreground' : 'text-foreground')}
        >
          {signed(v)}
        </span>
      ))}
    </>
  );
  const grid = cn(COLS, 'min-h-[36px] w-full items-center rounded-md px-1');
  const open = row.open;
  if (!open) return <div className={grid}>{cells}</div>;
  return (
    <button
      type="button"
      onClick={() => onOpen(open)}
      aria-label={`${row.label}: efectivo ${signed(row.cash)}, cuenta ${signed(row.bank)}. Ver el detalle`}
      className={cn(
        grid,
        'text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]',
      )}
    >
      {cells}
    </button>
  );
}
