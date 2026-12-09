import Link from 'next/link';
import { Button, Container, PageHeader } from '@pos-tercos/ui';
import { Receipt } from 'lucide-react';
import {
  InvoiceDateFilter,
  InvoiceFilters,
  InvoicesListFooter,
  InvoiceStatusTabs,
  InvoicesTable,
  PendingDraftsBanner,
  SupplierStatsPanel,
  hasActiveFilters,
  readListParams,
  selectedSupplierId,
} from '../../../features/invoices';
import {
  isLoadError,
  loadInvoiceBrowse,
  loadSupplierOptions,
  loadSupplierStats,
} from '../../../features/invoices/server';
import { PocketLegend } from '../../../components/PocketBadge';
import { serverFetchJson } from '../../../lib/api-server';
import { friendlyApiError } from '../../../lib/error-copy';
import type { Invoice } from '@pos-tercos/types';

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function loadInvoices(
  status?: string,
  from?: string,
  to?: string,
): Promise<Invoice[] | { error: string }> {
  try {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const qs = params.toString();
    return await serverFetchJson<Invoice[]>(`/invoices${qs ? `?${qs}` : ''}`);
  } catch (err) {
    return { error: friendlyApiError(err) };
  }
}

function toSearchParams(sp: Record<string, string | string[] | undefined>): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const value = Array.isArray(v) ? v[0] : v;
    if (value) out.set(k, value);
  }
  return out;
}

export default async function InvoicesPage({ searchParams }: PageProps) {
  const params = readListParams(toSearchParams(await searchParams));
  const supplierId = selectedSupplierId(params);
  // Los borradores se cuentan SIN filtro: uno de la semana pasada sigue siendo
  // mercancía que falta cargar, y el filtro elegido lo escondería.
  const [browse, drafts, suppliers, stats] = await Promise.all([
    loadInvoiceBrowse(params),
    loadInvoices('PENDING_REVIEW'),
    loadSupplierOptions(),
    supplierId ? loadSupplierStats(supplierId) : Promise.resolve(null),
  ]);
  const pendingDrafts = Array.isArray(drafts) ? drafts.length : 0;
  // Si el listado con filtros no responde (p. ej. el admin se desplegó antes
  // que el API), se muestra el listado de siempre en vez de una pantalla rota.
  const legacy = isLoadError(browse) ? await loadInvoices(params.status, params.from, params.to) : null;
  const rows = !isLoadError(browse) ? browse.rows : Array.isArray(legacy) ? legacy : null;
  const supplierList = isLoadError(suppliers) ? [] : suppliers;

  return (
    <>
      <PageHeader
        eyebrow="Compras"
        title="Facturas"
        description="Histórico de facturas de proveedor procesadas con IA. Sube una foto y la IA extrae los ítems para que los revises antes de confirmar."
        icon={<Receipt className="h-6 w-6" strokeWidth={1.75} />}
        actions={
          <Link href="/invoices/new">
            <Button>Nueva factura</Button>
          </Link>
        }
      />

      <Container size="7xl" padY="md">
        <InvoiceStatusTabs params={params} counts={isLoadError(browse) ? null : browse.statusCounts} />

        <InvoiceFilters suppliers={supplierList} />

        <div className="mb-5">
          <InvoiceDateFilter />
        </div>

        <PendingDraftsBanner count={pendingDrafts} />

        {stats && isLoadError(stats) ? (
          <p role="alert" className="mb-5 rounded-md border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
            No se pudo cargar el resumen de este proveedor. {stats.error}
          </p>
        ) : stats ? (
          <SupplierStatsPanel stats={stats} isLatest={supplierList[0]?.supplierId === supplierId} />
        ) : null}

        {rows ? (
          <div className="space-y-2">
            {/* La columna Pago marca el bolsillo con un icono; acá se dice cuál
                es cuál, para no repetir la palabra en cada una de las filas. */}
            <PocketLegend />
            <InvoicesTable rows={rows} filtered={hasActiveFilters(params)} />
            {!isLoadError(browse) ? (
              <InvoicesListFooter
                params={params}
                shown={browse.rows.length}
                total={browse.total}
                confirmedTotal={browse.confirmedTotal}
                confirmedFreight={browse.confirmedFreight}
              />
            ) : null}
          </div>
        ) : (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            No se pudieron cargar las facturas. {isLoadError(browse) ? browse.error : ''}
          </p>
        )}
      </Container>
    </>
  );
}
