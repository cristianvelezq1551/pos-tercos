'use client';

import { SearchInput } from '@pos-tercos/ui';
import type { InvoiceSupplierOption } from '@pos-tercos/types';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { filtrarPorTexto } from '../../../lib/buscar';
import { useInvoiceListNav } from '../hooks/useInvoiceListNav';
import { selectedSupplierId } from '../lib/filter-params';
import { haceDias } from '../lib/hace-dias';

/**
 * Menú de proveedor con buscador. Va del que se le compró más reciente al más
 * viejo: casi siempre se busca al que acaba de traer mercancía.
 */
export function SupplierPicker({ options }: { options: InvoiceSupplierOption[] }) {
  const { params, go } = useInvoiceListNav();
  const selectedId = selectedSupplierId(params);
  const selected = options.find((o) => o.supplierId === selectedId);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (id: string | null) => {
    setOpen(false);
    setQuery('');
    go({ proveedor: id });
  };
  const visible = filtrarPorTexto(options, query, (o) => o.name);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        id="inv-supplier"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
        className="flex h-[44px] w-full items-center justify-between gap-2 rounded-md border border-input bg-card px-3 text-left text-base text-foreground hover:border-ink-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
      >
        <span className="truncate">{selected?.name ?? 'Todos los proveedores'}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Elegir proveedor"
          className="absolute left-0 top-full z-40 mt-1.5 w-full min-w-[18rem] rounded-xl border border-border bg-popover p-2 shadow-lg"
        >
          <SearchInput
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery('')}
            placeholder="Buscar proveedor"
            aria-label="Buscar proveedor"
            className="h-[44px] w-full [&_input]:h-full"
          />
          <p className="caps px-2 pb-1 pt-3 text-[0.625rem] text-muted-foreground">
            Del más reciente al más viejo
          </p>
          <ul className="max-h-72 overflow-y-auto">
            <li>
              <Option label="Todos los proveedores" active={!selectedId} onClick={() => pick(null)} />
            </li>
            {visible.map((o) => (
              <li key={o.supplierId}>
                <Option
                  label={o.name}
                  meta={`${haceDias(o.daysSinceLast)} · ${o.invoiceCount} ${o.invoiceCount === 1 ? 'factura' : 'facturas'}`}
                  active={o.supplierId === selectedId}
                  onClick={() => pick(o.supplierId)}
                />
              </li>
            ))}
          </ul>
          {visible.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">Ningún proveedor coincide con &ldquo;{query.trim()}&rdquo;.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Option({ label, meta, active, onClick }: { label: string; meta?: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-md px-2 text-left text-sm text-foreground hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
    >
      <span className="flex min-w-0 items-center gap-2">
        <Check className={active ? 'h-4 w-4 shrink-0 text-primary' : 'h-4 w-4 shrink-0 opacity-0'} aria-hidden />
        <span className="truncate font-medium">{label}</span>
      </span>
      {meta ? <span className="shrink-0 text-xs text-muted-foreground">{meta}</span> : null}
    </button>
  );
}
