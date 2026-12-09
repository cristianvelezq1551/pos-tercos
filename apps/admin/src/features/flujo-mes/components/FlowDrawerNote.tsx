'use client';

import type { TreasuryMonthFlow } from '@pos-tercos/types';
import { Card, formatCop } from '@pos-tercos/ui';
import { Info } from 'lucide-react';
import type { FlowOpen } from '../lib/flow-model';

/**
 * Lo registrado a mano en Caja en el mes. Tesorería no lo lee (§7.v17): se
 * muestra para que una salida del cajón que nunca se cargó como gasto no pase
 * desapercibida.
 */
export function FlowDrawerNote({
  flow,
  onOpen,
}: {
  flow: TreasuryMonthFlow;
  onOpen: (open: FlowOpen) => void;
}) {
  const d = flow.drawer;
  if (d.items.length === 0) return null;
  const n = d.items.length;
  return (
    <Card variant="muted" className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start">
      <Info className="h-5 w-5 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-foreground">
          En Caja se registraron {n} {n === 1 ? 'movimiento' : 'movimientos'} a mano: salieron{' '}
          {formatCop(d.outTotal)}
          {d.inTotal > 0 ? ` y entraron ${formatCop(d.inTotal)}` : ''}.
        </p>
        <p className="mt-1 text-muted-foreground">
          Esos movimientos no cambian las cifras de arriba. Si alguno fue un gasto del negocio que no
          cargaste en Costos y gastos o en Compras, la plata real es menor que la que ves aquí.
        </p>
      </div>
      <button
        type="button"
        onClick={() => onOpen({ kind: 'drawer' })}
        className="min-h-[44px] shrink-0 self-start rounded-lg px-3 text-sm font-semibold text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Ver movimientos ›
      </button>
    </Card>
  );
}
