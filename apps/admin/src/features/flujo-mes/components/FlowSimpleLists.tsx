'use client';

import {
  POCKET_LABELS,
  paymentMethodLabel,
  type FlowDrawerMovement,
  type FlowSalesDay,
  type FlowTreasuryMovement,
} from '@pos-tercos/types';
import { formatCop } from '@pos-tercos/ui';
import { formatDate } from '../../../lib/format';
import { sumOf } from '../lib/flow-model';

/** "lun 3 dic" a partir de una fecha-solo YYYY-MM-DD (sin correrse de día). */
function dayLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString('es-CO', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

const signed = (v: number) => `${v < 0 ? '−' : ''}${formatCop(Math.abs(v))}`;

/** Ventas por día, ya netas del envío, partidas por bolsillo. */
export function SalesDaysList({ days }: { days: FlowSalesDay[] }) {
  if (days.length === 0) return <Empty text="En este mes no hubo ventas cobradas." />;
  return (
    <div>
      <ul className="divide-y divide-border">
        {days.map((d) => (
          <li key={d.date} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="font-semibold capitalize text-foreground">{dayLabel(d.date)}</p>
              <p className="text-xs text-muted-foreground">
                {d.count} {d.count === 1 ? 'venta' : 'ventas'} · efectivo {formatCop(d.cash)} · cuenta{' '}
                {formatCop(d.bank)}
              </p>
            </div>
            <span className="shrink-0 font-semibold tabular-nums">{formatCop(d.total)}</span>
          </li>
        ))}
      </ul>
      <Footer text={`Suman ${formatCop(sumOf(days, (d) => d.total))}`} />
      <p className="mt-2 text-xs text-muted-foreground">
        Sin los domicilios: esa plata es del domiciliario y no entra a los bolsillos.
      </p>
    </div>
  );
}

/** Traspasos entre bolsillos o ajustes manuales de tesorería. */
export function TreasuryMovesList({ items }: { items: FlowTreasuryMovement[] }) {
  if (items.length === 0) return <Empty text="No hay movimientos en este mes." />;
  return (
    <ul className="divide-y divide-border">
      {items.map((m) => (
        <li key={m.id} className="flex items-start justify-between gap-3 py-2">
          <div className="min-w-0">
            <p className="font-semibold text-foreground">{m.reason}</p>
            <p className="text-xs text-muted-foreground">
              {formatDate(m.at, 'short')} ·{' '}
              {m.kind === 'TRANSFER'
                ? `${POCKET_LABELS[m.fromPocket ?? 'CUENTA']} → ${POCKET_LABELS[m.toPocket ?? 'CUENTA']}`
                : POCKET_LABELS[m.pocket ?? 'CUENTA']}
              {m.actorName ? ` · ${m.actorName}` : ''}
            </p>
          </div>
          <span className="shrink-0 font-semibold tabular-nums">
            {m.kind === 'TRANSFER' ? formatCop(m.amount) : signed(m.amount)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Movimientos hechos a mano en Caja: informativos, no cambian el saldo. */
export function DrawerMovesList({ items }: { items: FlowDrawerMovement[] }) {
  if (items.length === 0) return <Empty text="No hay movimientos de Caja en este mes." />;
  return (
    <div>
      <p className="mb-2 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        Tesorería no lee el cajón del turno, así que estos montos no cambian las cifras del flujo.
      </p>
      <ul className="divide-y divide-border">
        {items.map((m) => (
          <li key={m.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="font-semibold text-foreground">{m.reason}</p>
              <p className="text-xs text-muted-foreground">
                {formatDate(m.at, 'datetime')} · {m.type === 'OUT' ? 'Salida' : 'Entrada'} ·{' '}
                {paymentMethodLabel(m.method)}
                {m.userName ? ` · ${m.userName}` : ''}
              </p>
            </div>
            <span className="shrink-0 font-semibold tabular-nums">{signed(m.type === 'OUT' ? -m.amount : m.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{text}</p>;
}

function Footer({ text }: { text: string }) {
  return <p className="mt-3 border-t border-border pt-2 text-right text-sm font-semibold text-foreground">{text}</p>;
}
