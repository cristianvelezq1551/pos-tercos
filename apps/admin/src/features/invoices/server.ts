import {
  InvoiceBrowseResultSchema,
  InvoiceSupplierOptionSchema,
  SupplierPurchaseStatsSchema,
  type InvoiceBrowseResult,
  type InvoiceSupplierOption,
  type SupplierPurchaseStats,
} from '@pos-tercos/types';
import { z } from 'zod';
import { serverFetchJson } from '../../lib/api-server';
import { friendlyApiError } from '../../lib/error-copy';
import { browseQuery, type InvoiceListParams } from './lib/filter-params';

/**
 * Helpers SSR del listado de facturas. Se importan desde `features/invoices/server`
 * y NO desde el barril: el barril lo usan componentes cliente y un helper de
 * servidor colgado ahí rompe el build.
 */

export type Loaded<T> = T | { error: string };

async function load<T>(fn: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return await fn();
  } catch (err) {
    return { error: friendlyApiError(err) };
  }
}

export function loadInvoiceBrowse(params: InvoiceListParams): Promise<Loaded<InvoiceBrowseResult>> {
  return load(() =>
    serverFetchJson<InvoiceBrowseResult>(`/invoices/browse?${browseQuery(params)}`, undefined, InvoiceBrowseResultSchema),
  );
}

export function loadSupplierOptions(): Promise<Loaded<InvoiceSupplierOption[]>> {
  return load(() =>
    serverFetchJson<InvoiceSupplierOption[]>(
      '/invoices/supplier-options',
      undefined,
      z.array(InvoiceSupplierOptionSchema),
    ),
  );
}

export function loadSupplierStats(supplierId: string): Promise<Loaded<SupplierPurchaseStats>> {
  return load(() =>
    serverFetchJson<SupplierPurchaseStats>(
      `/invoices/supplier-stats/${supplierId}`,
      undefined,
      SupplierPurchaseStatsSchema,
    ),
  );
}

export function isLoadError<T>(v: Loaded<T>): v is { error: string } {
  return typeof v === 'object' && v !== null && 'error' in v && !Array.isArray(v);
}
