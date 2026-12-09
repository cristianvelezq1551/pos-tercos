'use client';

import type { TreasuryMonthFlow } from '@pos-tercos/types';
import { Drawer, formatCop } from '@pos-tercos/ui';
import type { ReactNode } from 'react';
import { monthLabel } from '../../../lib/dates';
import { destinationIndex, type FlowOpen } from '../lib/flow-model';
import { FlowEntryList } from './FlowEntryList';
import { DrawerMovesList, SalesDaysList, TreasuryMovesList } from './FlowSimpleLists';

interface View {
  title: string;
  subtitle: string;
  body: ReactNode;
}

function describe(flow: TreasuryMonthFlow, open: FlowOpen): View | null {
  const mes = monthLabel(flow.year, flow.month);
  switch (open.kind) {
    case 'group': {
      const g = flow.outflows.groups.find((x) => x.key === open.key);
      if (!g) return null;
      return {
        title: g.label,
        subtitle: `${mes} · ${formatCop(g.total)} en ${g.entries.length} ${g.entries.length === 1 ? 'pago' : 'pagos'}`,
        body: <FlowEntryList key={g.key} entries={g.entries} kind={g.kind} />,
      };
    }
    case 'outflows': {
      const index = destinationIndex(flow.outflows.groups);
      const entries = flow.outflows.groups.flatMap((g) => g.entries);
      return {
        title: 'Todo lo que salió',
        subtitle: `${mes} · ${formatCop(flow.outflows.total)} en ${entries.length} pagos`,
        body: <FlowEntryList key="all" entries={entries} kind={null} destinationOf={(e) => index.get(e.id) ?? ''} />,
      };
    }
    case 'sales':
      return {
        title: 'Ventas por día',
        subtitle: `${mes} · ${formatCop(flow.income.total)} en ${flow.income.count} ventas`,
        body: <SalesDaysList days={flow.income.days} />,
      };
    case 'transfers':
      return {
        title: 'Traspasos entre bolsillos',
        subtitle: `${mes} · no cambian el total, solo dónde está la plata`,
        body: <TreasuryMovesList items={flow.transfers.items} />,
      };
    case 'adjustments':
      return {
        title: 'Ajustes de tesorería',
        subtitle: `${mes} · ${formatCop(flow.adjustments.total)} en total`,
        body: <TreasuryMovesList items={flow.adjustments.items} />,
      };
    case 'drawer':
      return {
        title: 'Movimientos a mano en Caja',
        subtitle: `${mes} · informativo`,
        body: <DrawerMovesList items={flow.drawer.items} />,
      };
  }
}

/** Panel lateral con el detalle de la línea que se tocó. */
export function FlowDetailPanel({
  flow,
  open,
  onClose,
}: {
  flow: TreasuryMonthFlow;
  open: FlowOpen | null;
  onClose: () => void;
}) {
  const view = open ? describe(flow, open) : null;
  return (
    <Drawer open={view !== null} onClose={onClose} width="max-w-2xl" label={view?.title ?? 'Detalle'}>
      {view ? (
        <>
          <Drawer.Header title={view.title} subtitle={view.subtitle} onClose={onClose} />
          <Drawer.Body>{view.body}</Drawer.Body>
        </>
      ) : null}
    </Drawer>
  );
}
