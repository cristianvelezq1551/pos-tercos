'use client';

import type { FlowEntry } from '@pos-tercos/types';
import { Money, formatCop } from '@pos-tercos/ui';
import Link from 'next/link';
import { PocketBadge } from '../../../components/PocketBadge';
import { formatDate, formatNumber } from '../../../lib/format';

const LINK_LABEL: Record<FlowEntry['kind'], string> = {
  INVOICE: 'Abrir la factura',
  PAYROLL_WEEK: 'Ver en Nómina',
  PAYROLL_PERIOD: 'Ver en Nómina',
  FIXED_COST: 'Ver en Costos y gastos',
  ONE_TIME: 'Ver en Costos y gastos',
  PAYABLE: 'Ver en Compromisos',
};

/** Un pago del mes: quién, cuándo, cuánto y de qué bolsillo. */
export function FlowEntryItem({ entry, destination }: { entry: FlowEntry; destination?: string }) {
  const e = entry;
  const meta = [formatDate(e.at, 'short'), e.detail, destination].filter(Boolean).join(' · ');
  return (
    <li className="border-b border-border py-3 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-foreground">{e.title}</p>
          <p className="text-xs text-muted-foreground">{meta}</p>
          {e.note ? <p className="mt-0.5 text-xs text-muted-foreground">Nota: {e.note}</p> : null}
          {e.kind === 'PAYABLE' && e.isExpense === false ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              No es un gasto: devolución de plata que el negocio había recibido.
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <PocketBadge pago={{ cashAmount: e.cash, bankAmount: e.bank }} />
          <Money amount={e.total} size="sm" weight="semibold" />
        </div>
      </div>
      {e.lines ? <InvoiceLines entry={e} /> : null}
      {e.href ? (
        <Link
          href={e.href}
          className="mt-1 inline-flex min-h-[36px] items-center text-xs font-semibold text-primary hover:underline pointer-coarse:min-h-[44px]"
        >
          {LINK_LABEL[e.kind]} ›
        </Link>
      ) : null}
    </li>
  );
}

/** Qué se compró: los renglones de la factura, que suman exacto lo pagado. */
function InvoiceLines({ entry }: { entry: FlowEntry }) {
  const lines = entry.lines ?? [];
  const freight = entry.freight ?? 0;
  const rounding = entry.rounding ?? 0;
  return (
    <details className="mt-1 rounded-lg bg-muted/40 px-3 [&[open]]:pb-2">
      <summary className="flex min-h-[40px] cursor-pointer items-center text-xs font-semibold text-foreground pointer-coarse:min-h-[44px]">
        Qué se compró ({lines.length} {lines.length === 1 ? 'renglón' : 'renglones'})
      </summary>
      <ul className="space-y-1 text-xs">
        {lines.map((l, i) => (
          <li key={`${l.name}-${i}`} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 text-foreground">
              {l.name}{' '}
              <span className="text-muted-foreground">
                · {formatNumber(l.quantity, { maxDecimals: 2 })} {l.unit}
              </span>
            </span>
            <span className="shrink-0 tabular-nums">{formatCop(l.total)}</span>
          </li>
        ))}
        {freight !== 0 ? <Extra label="Domicilio del proveedor" value={freight} /> : null}
        {Math.abs(rounding) >= 0.01 ? <Extra label="Redondeo de la factura" value={rounding} /> : null}
        <li className="flex justify-between gap-3 border-t border-border pt-1 font-semibold">
          <span>Pagado</span>
          <span className="tabular-nums">{formatCop(entry.total)}</span>
        </li>
      </ul>
    </details>
  );
}

function Extra({ label, value }: { label: string; value: number }) {
  return (
    <li className="flex justify-between gap-3 text-muted-foreground">
      <span>{label}</span>
      <span className="tabular-nums">
        {value < 0 ? '−' : ''}
        {formatCop(Math.abs(value))}
      </span>
    </li>
  );
}
