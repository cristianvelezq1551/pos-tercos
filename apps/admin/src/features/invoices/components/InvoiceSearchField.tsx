'use client';

import { SearchInput } from '@pos-tercos/ui';
import { useEffect, useState } from 'react';
import { useInvoiceListNav } from '../hooks/useInvoiceListNav';

/** Espera entre teclas antes de buscar: buscar en cada letra recarga la tabla de más. */
const DEBOUNCE_MS = 400;

/**
 * Busca por número de factura, proveedor o producto. El servidor busca en
 * TODAS las facturas, no solo en las que se ven, y con el mismo criterio que
 * el resto del admin: sin tildes ni mayúsculas, y cada palabra tiene que estar.
 */
export function InvoiceSearchField() {
  const { params, go } = useInvoiceListNav();
  const urlValue = params.q ?? '';
  const [value, setValue] = useState(urlValue);

  // La URL cambió por fuera (limpiar filtros, atrás): el campo la sigue. Si
  // coincide con lo tecleado no se toca, para no comerse el espacio final de
  // quien está escribiendo la segunda palabra.
  useEffect(() => {
    setValue((prev) => (prev.trim() === urlValue ? prev : urlValue));
  }, [urlValue]);

  useEffect(() => {
    if (value.trim() === urlValue) return;
    const t = setTimeout(() => go({ q: value.trim() || null }, 'replace'), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [value, urlValue, go]);

  return (
    <SearchInput
      id="inv-search"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onClear={() => {
        setValue('');
        go({ q: null }, 'replace');
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') go({ q: value.trim() || null }, 'replace');
        if (e.key === 'Escape' && value) {
          setValue('');
          go({ q: null }, 'replace');
        }
      }}
      placeholder="Número, proveedor o producto"
      // 44 px en píxeles y no `h-11` (en el admin da 43,2): el marco se estira y el toque cae en el <input>.
      className="h-[44px] w-full [&_input]:h-full"
    />
  );
}
