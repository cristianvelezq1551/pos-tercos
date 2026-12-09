'use client';

import type { FlowOutflowGroup, TreasuryMonthFlow } from '@pos-tercos/types';
import { Money } from '@pos-tercos/ui';
import { ChevronRight } from 'lucide-react';
import { share, type FlowOpen } from '../lib/flow-model';

const UNIDAD: Record<FlowOutflowGroup['kind'], [string, string]> = {
  INVENTORY: ['factura', 'facturas'],
  PAYROLL: ['abono', 'abonos'],
  FIXED: ['pago', 'pagos'],
  ONE_TIME: ['gasto', 'gastos'],
  PAYABLES: ['pago', 'pagos'],
};

/** En qué se fue la plata: un renglón por destino, de mayor a menor. */
export function FlowDestinations({
  flow,
  onOpen,
}: {
  flow: TreasuryMonthFlow;
  onOpen: (open: FlowOpen) => void;
}) {
  const groups = flow.outflows.groups;
  if (groups.length === 0) {
    return <p className="text-sm text-muted-foreground">En este mes no salió plata de tesorería.</p>;
  }
  const max = Math.max(...groups.map((g) => g.total));
  return (
    <ul className="grid gap-2 md:grid-cols-2">
      {groups.map((g) => {
        const pct = share(g.total, flow.outflows.total);
        const [uno, varios] = UNIDAD[g.kind];
        return (
          <li key={g.key}>
            <button
              type="button"
              onClick={() => onOpen({ kind: 'group', key: g.key })}
              className="flex min-h-[44px] w-full flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3 text-left shadow-xs transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex w-full items-baseline justify-between gap-3">
                <span className="min-w-0 truncate font-semibold text-foreground">{g.label}</span>
                <Money amount={g.total} size="md" weight="bold" />
              </span>
              <span className="h-1.5 w-full rounded-full bg-muted" aria-hidden="true">
                <span
                  className="block h-full rounded-full bg-destructive/70"
                  style={{ width: `${((g.total / max) * 100).toFixed(1)}%` }}
                />
              </span>
              <span className="flex w-full items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{pct === null ? '' : pct === 0 ? 'Menos del 1 % de lo que salió' : `${pct} % de lo que salió`}</span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-primary">
                  {g.entries.length} {g.entries.length === 1 ? uno : varios}
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
