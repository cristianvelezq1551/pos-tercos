import Link from 'next/link';
import { Chip } from '@pos-tercos/ui';
import type { InvoiceStatusCounts } from '@pos-tercos/types';
import { listHref, type InvoiceListParams } from '../lib/filter-params';
import { SELECTED_NO_HOVER } from '../lib/chip-styles';

const TABS: { value: string; label: string; count: keyof InvoiceStatusCounts }[] = [
  { value: '', label: 'Todas', count: 'all' },
  { value: 'PENDING_REVIEW', label: 'Pendientes', count: 'PENDING_REVIEW' },
  { value: 'CONFIRMED', label: 'Confirmadas', count: 'CONFIRMED' },
  { value: 'REJECTED', label: 'Rechazadas', count: 'REJECTED' },
  { value: 'VOIDED', label: 'Anuladas', count: 'VOIDED' },
];

/**
 * Pestañas por estado. Cambiar de pestaña conserva los demás filtros (fechas,
 * proveedor, texto): perderlos obligaría a elegirlos otra vez cada vez.
 * Sin conteos (el API no los dio) se ven como siempre, solo con el nombre.
 */
export function InvoiceStatusTabs({
  params,
  counts,
}: {
  params: InvoiceListParams;
  counts: InvoiceStatusCounts | null;
}) {
  return (
    <nav aria-label="Estado de la factura" className="mb-2 flex flex-wrap gap-x-2">
      {TABS.map((tab) => {
        const active = (params.status ?? '') === tab.value;
        return (
          // El Link es el área de toque (44 px, el piso del proyecto); el chip
          // conserva su tamaño de siempre adentro.
          <Link
            key={tab.value}
            href={listHref(params, { status: tab.value || null })}
            aria-current={active ? 'page' : undefined}
            className="inline-flex min-h-[44px] items-center"
          >
            <Chip selected={active} type="button" tabIndex={-1} className={active ? SELECTED_NO_HOVER : undefined}>
              {tab.label}
              {counts ? <span className="ml-1.5 tabular-nums opacity-70">{counts[tab.count]}</span> : null}
            </Chip>
          </Link>
        );
      })}
    </nav>
  );
}
