'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { listHref, readListParams, type InvoiceListKey } from '../lib/filter-params';

/**
 * Leer y cambiar los filtros del listado (viven en la URL). `replace` es para
 * lo que se teclea: que cada letra no deje una entrada en el "atrás".
 */
export function useInvoiceListNav() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const params = useMemo(() => readListParams(searchParams), [searchParams]);
  const go = useCallback(
    (changes: Partial<Record<InvoiceListKey, string | null>>, mode: 'push' | 'replace' = 'push') => {
      const href = listHref(params, changes);
      if (mode === 'replace') router.replace(href, { scroll: false });
      else router.push(href, { scroll: false });
    },
    [params, router],
  );
  return { params, go };
}
