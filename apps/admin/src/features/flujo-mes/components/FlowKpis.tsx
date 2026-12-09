'use client';

import type { TreasuryMonthFlow } from '@pos-tercos/types';
import { Money, cn, formatCop } from '@pos-tercos/ui';
import { closingLabel, openingLabel, share, type FlowOpen } from '../lib/flow-model';

/** Las cuatro cifras de arriba: arrancó, entró, salió y con cuánto queda. */
export function FlowKpis({
  flow,
  onOpen,
}: {
  flow: TreasuryMonthFlow;
  onOpen: (open: FlowOpen) => void;
}) {
  if (!flow.opening || !flow.closing) return null;
  const delta = flow.closing.total - flow.opening.total;
  const pct = share(flow.outflows.total, flow.income.total);
  const adj = flow.adjustments.total;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Kpi
        label={openingLabel(flow)}
        amount={flow.opening.total}
        hint={`Efectivo ${formatCop(flow.opening.cash)} · cuenta ${formatCop(flow.opening.bank)}`}
      />
      <Kpi
        label="Entró por ventas"
        amount={flow.income.total}
        hint={`${flow.income.count} ${flow.income.count === 1 ? 'venta' : 'ventas'}${
          adj !== 0 ? ` · ajustes ${adj > 0 ? '+' : '−'}${formatCop(Math.abs(adj))}` : ''
        }`}
        onClick={() => onOpen({ kind: 'sales' })}
      />
      <Kpi
        label="Salió"
        amount={flow.outflows.total}
        hint={`${flow.outflows.count} ${flow.outflows.count === 1 ? 'pago' : 'pagos'}${
          pct !== null ? ` · ${pct} % de lo vendido` : ''
        }`}
        onClick={() => onOpen({ kind: 'outflows' })}
      />
      <Kpi
        label={closingLabel(flow)}
        amount={flow.closing.total}
        hint={`${delta >= 0 ? '+' : '−'}${formatCop(Math.abs(delta))} frente al inicio`}
        strong
      />
    </div>
  );
}

function Kpi({
  label,
  amount,
  hint,
  onClick,
  strong,
}: {
  label: string;
  amount: number;
  hint: string;
  onClick?: () => void;
  strong?: boolean;
}) {
  const body = (
    <>
      <span className="block text-xs font-semibold text-muted-foreground">{label}</span>
      <Money amount={amount} size="2xl" weight="bold" className="mt-1 block" />
      <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>
      {onClick ? <span className="mt-2 block text-xs font-semibold text-primary">Ver detalle ›</span> : null}
    </>
  );
  const base = cn(
    'min-w-0 rounded-2xl border border-border bg-card px-4 py-3 text-left shadow-xs',
    strong && 'border-success-border bg-success-bg/40',
  );
  if (!onClick) return <div className={base}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        base,
        'transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      {body}
    </button>
  );
}
