import {
  INVOICE_BROWSE_MAX_LIMIT,
  INVOICE_BROWSE_PAGE_SIZE,
  InvoicePaymentFilterEnum,
  InvoiceStatusEnum,
} from '@pos-tercos/types';

/**
 * Los filtros del listado de facturas viven en la URL: el SSR refetchea, el
 * filtro sobrevive a recargar y el enlace se puede compartir. Esto es lo único
 * que sabe leerlos y escribirlos — las pestañas, el buscador, el menú de
 * proveedor y "Ver más" pasan todos por acá para no pisarse entre sí.
 */
export interface InvoiceListParams {
  status?: string;
  from?: string;
  to?: string;
  q?: string;
  /** Id del proveedor. */
  proveedor?: string;
  pago?: string;
  /** Cuántas filas mostrar ("Ver más" suma una página). */
  mostrar?: string;
}

export type InvoiceListKey = keyof InvoiceListParams;
const KEYS: InvoiceListKey[] = ['status', 'from', 'to', 'q', 'proveedor', 'pago', 'mostrar'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readListParams(source: URLSearchParams | InvoiceListParams): InvoiceListParams {
  const get = (k: InvoiceListKey) =>
    source instanceof URLSearchParams ? (source.get(k) ?? undefined) : source[k];
  const out: InvoiceListParams = {};
  for (const k of KEYS) {
    const v = get(k);
    if (v) out[k] = v;
  }
  return out;
}

/**
 * Enlace al listado con `changes` aplicados (null = quitar). Cambiar un filtro
 * vuelve a la primera página: seguir mostrando 300 filas de un filtro que ya
 * no existe no tiene sentido.
 */
export function listHref(
  current: InvoiceListParams,
  changes: Partial<Record<InvoiceListKey, string | null>>,
): string {
  const next: InvoiceListParams = { ...current };
  if (!('mostrar' in changes)) delete next.mostrar;
  for (const [k, v] of Object.entries(changes) as [InvoiceListKey, string | null][]) {
    if (v) next[k] = v;
    else delete next[k];
  }
  const qs = new URLSearchParams();
  for (const k of KEYS) if (next[k]) qs.set(k, next[k]!);
  const s = qs.toString();
  return s ? `/invoices?${s}` : '/invoices';
}

/** Filas a mostrar: múltiplo de la página, entre 100 y el tope. */
export function shownLimit(mostrar: string | undefined): number {
  const n = Number(mostrar);
  if (!Number.isFinite(n) || n < INVOICE_BROWSE_PAGE_SIZE) return INVOICE_BROWSE_PAGE_SIZE;
  return Math.min(INVOICE_BROWSE_MAX_LIMIT, Math.ceil(n / INVOICE_BROWSE_PAGE_SIZE) * INVOICE_BROWSE_PAGE_SIZE);
}

export function nextLimit(mostrar: string | undefined): number | null {
  const current = shownLimit(mostrar);
  return current >= INVOICE_BROWSE_MAX_LIMIT ? null : current + INVOICE_BROWSE_PAGE_SIZE;
}

/** Proveedor elegido, solo si es un id válido (uno roto en la URL se ignora). */
export function selectedSupplierId(p: InvoiceListParams): string | null {
  return p.proveedor && UUID.test(p.proveedor) ? p.proveedor : null;
}

/**
 * Query de `GET /invoices/browse`. Un valor que no se reconoce en la URL (un
 * enlace viejo, un dedo) se ignora en vez de reventar la pantalla con un 400.
 */
export function browseQuery(p: InvoiceListParams): string {
  const qs = new URLSearchParams();
  if (p.status && InvoiceStatusEnum.safeParse(p.status).success) qs.set('status', p.status);
  const supplierId = selectedSupplierId(p);
  if (supplierId) qs.set('supplier_id', supplierId);
  const q = p.q?.trim().slice(0, 100);
  if (q) qs.set('q', q);
  if (p.pago && InvoicePaymentFilterEnum.safeParse(p.pago).success) qs.set('payment', p.pago);
  if (p.from) qs.set('from', p.from);
  if (p.to) qs.set('to', p.to);
  qs.set('limit', String(shownLimit(p.mostrar)));
  return qs.toString();
}

/** Hay algo filtrado además de la pestaña: cambia el mensaje de "sin resultados". */
export function hasActiveFilters(p: InvoiceListParams): boolean {
  return Boolean(p.q || p.proveedor || p.pago || p.from || p.to || p.status);
}
