import type { Invoice, InvoiceStatus } from '@pos-tercos/types';
import {
  Badge,
  Button,
  DataTable,
  DateTimeCell,
  EmptyState,
  Money,
  StatusBadge,
  type DataTableColumn,
  type StatusMapping,
} from '@pos-tercos/ui';
import { LineArtIllustration } from '@pos-tercos/brand';
import { PocketBadge } from '../../../components/PocketBadge';
import { CheckCircle2 } from 'lucide-react';
import Link from 'next/link';

interface InvoicesTableProps {
  rows: Invoice[];
  /** Hay filtros puestos: "sin resultados" no es "no hay facturas cargadas". */
  filtered?: boolean;
}

/** Cuántos productos se nombran en la fila antes del "+N". */
const ITEMS_NAMED = 2;

function itemsSummary(inv: Invoice): string | null {
  const names = (inv.items ?? []).map((it) => it.itemName ?? it.descriptionRaw).filter(Boolean);
  if (names.length === 0) return null;
  const rest = names.length - ITEMS_NAMED;
  return names.slice(0, ITEMS_NAMED).join(', ') + (rest > 0 ? ` +${rest}` : '');
}

const STATUS_MAPPING: StatusMapping<InvoiceStatus> = {
  PENDING_REVIEW: { label: 'Pendiente revisión', tone: 'warning', pulse: true },
  CONFIRMED: { label: 'Confirmada', tone: 'success' },
  REJECTED: { label: 'Rechazada', tone: 'danger' },
  VOIDED: { label: 'Anulada', tone: 'danger' },
};

export function InvoicesTable({ rows, filtered = false }: InvoicesTableProps) {
  const columns: DataTableColumn<Invoice>[] = [
    {
      key: 'date',
      header: 'Fecha',
      cell: (inv) => (
        <DateTimeCell value={inv.createdAt} />
      ),
    },
    {
      key: 'supplier',
      header: 'Proveedor',
      cell: (inv) => {
        // Qué trajo va DEBAJO del proveedor y no en una columna propia: una
        // columna más empujaba "Subido por" y "Ver detalle" fuera de la pantalla.
        const summary = itemsSummary(inv);
        return (
          <span className="block min-w-0">
            <span className="font-medium text-foreground">
              {inv.supplierName ?? <span className="text-ink-400">— sin proveedor —</span>}
            </span>
            {summary ? (
              <span className="block max-w-[15rem] truncate text-xs text-muted-foreground" title={summary}>
                {summary}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      key: 'number',
      header: 'Número',
      hideOnMobile: true,
      cell: (inv) => inv.invoiceNumber ?? <span className="text-ink-400">—</span>,
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      numeric: true,
      cell: (inv) =>
        inv.total !== null ? (
          <Money amount={inv.total} weight="semibold" />
        ) : (
          <span className="text-ink-400">—</span>
        ),
    },
    {
      key: 'freight',
      header: 'Domicilio',
      align: 'right',
      numeric: true,
      hideOnMobile: true,
      // "—" y no "$0": la mayoría de las facturas no cobra domicilio, y una
      // columna llena de ceros esconde justo las que sí.
      cell: (inv) =>
        inv.freightAmount > 0 ? (
          <Money amount={inv.freightAmount} weight="semibold" />
        ) : (
          <span className="text-ink-400">—</span>
        ),
    },
    {
      key: 'status',
      header: 'Estado',
      cell: (inv) => <StatusBadge status={inv.status} mapping={STATUS_MAPPING} size="sm" />,
    },
    {
      key: 'payment',
      header: 'Pago',
      cell: (inv) => {
        if (inv.status !== 'CONFIRMED') {
          return <span className="text-ink-400">—</span>;
        }
        if (inv.paymentStatus === 'PAID') {
          return (
            <span className="inline-flex items-center gap-1.5">
              <Badge tone="success" size="sm">
                <CheckCircle2 className="mr-1 h-3 w-3" /> Pagada
              </Badge>
              <PocketBadge
                pago={{ cashAmount: inv.paymentCashAmount, bankAmount: inv.paymentBankAmount }}
              />
            </span>
          );
        }
        return <Badge tone="warning" size="sm">Por pagar</Badge>;
      },
    },
    {
      key: 'uploadedBy',
      header: 'Subido por',
      hideOnMobile: true,
      cell: (inv) => <span className="text-muted-foreground">{inv.uploadedByName ?? '—'}</span>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      cell: (inv) => (
        <Link
          href={`/invoices/${inv.id}`}
          className="text-sm font-medium text-primary hover:underline"
        >
          Ver detalle
        </Link>
      ),
    },
  ];

  return (
    <DataTable
      rows={rows}
      rowKey={(inv) => inv.id}
      columns={columns}
      emptyState={
        filtered ? (
          <EmptyState
            illustration={<LineArtIllustration name="empty-cart" />}
            title="Ninguna factura coincide"
            description="Revisa lo que escribiste o quita algún filtro."
            action={
              <Link href="/invoices">
                <Button variant="outline">Limpiar filtros</Button>
              </Link>
            }
          />
        ) : (
        <EmptyState
          illustration={<LineArtIllustration name="empty-cart" />}
          title="Aún no hay facturas cargadas"
          description="Sube una foto de factura y la IA extrae los ítems para que los revises."
          action={
            <Link href="/invoices/new">
              <Button>Subir primera factura</Button>
            </Link>
          }
        />
        )
      }
    />
  );
}
