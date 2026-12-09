'use client';

import type { TreasuryMonthFlow } from '@pos-tercos/types';
import { Card, Money, cn, formatCop } from '@pos-tercos/ui';

/**
 * Mes en curso: lo que hoy está por pagar (lo mismo que muestra Tesorería) y
 * lo que quedaría libre. Mes cerrado: el resultado de caja (entró − salió).
 */
export function FlowSideCard({ flow }: { flow: TreasuryMonthFlow }) {
  if (!flow.closing) return null;
  if (flow.pending) return <PendingCard flow={flow} />;
  const net = flow.income.total + flow.adjustments.total - flow.outflows.total;
  return (
    <Card className="px-5 py-4">
      <h3 className="font-display text-base font-bold text-foreground">Resultado de caja del mes</h3>
      <p className={cn('mt-2 font-display text-3xl font-bold tabular-nums', net < 0 ? 'text-destructive' : 'text-success')}>
        {net < 0 ? '−' : '+'}
        {formatCop(Math.abs(net))}
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        Lo que entró menos lo que salió de tesorería. Es plata, no utilidad: una compra de inventario
        sale hoy aunque se venda el mes siguiente. La utilidad está en el estado financiero.
      </p>
    </Card>
  );
}

function PendingCard({ flow }: { flow: TreasuryMonthFlow }) {
  const pending = flow.pending!;
  return (
    <Card className="px-5 py-4">
      <h3 className="font-display text-base font-bold text-foreground">Por pagar hoy</h3>
      {pending.byResponsible.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No hay nada pendiente por pagar.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border text-sm">
          {pending.byResponsible.map((c) => (
            <li key={c.responsible} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate text-foreground">{c.responsible}</span>
              <Money amount={c.total} size="sm" weight="semibold" />
            </li>
          ))}
          <li className="flex items-center justify-between gap-3 py-1.5 font-semibold">
            <span>Total por pagar</span>
            <Money amount={pending.total} size="sm" weight="bold" />
          </li>
        </ul>
      )}
      <div className="mt-3 rounded-xl bg-muted/50 px-3 py-2">
        <span className="block text-xs text-muted-foreground">Si pagas todo, te quedaría</span>
        <Money
          amount={pending.freeAfter}
          size="xl"
          weight="bold"
          className={cn('block', pending.freeAfter < 0 && 'text-destructive')}
        />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Facturas sin pagar, costos fijos del mes, nómina y compromisos: lo mismo que suma Tesorería.
        Un costo fijo cuenta con el monto configurado; el recibo real puede variar.
      </p>
    </Card>
  );
}
