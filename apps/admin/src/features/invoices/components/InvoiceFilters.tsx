'use client';

import { Chip, Label, Select } from '@pos-tercos/ui';
import type { InvoiceSupplierOption } from '@pos-tercos/types';
import { useInvoiceListNav } from '../hooks/useInvoiceListNav';
import { selectedSupplierId } from '../lib/filter-params';
import { SELECTED_NO_HOVER } from '../lib/chip-styles';
import { haceDias } from '../lib/hace-dias';
import { InvoiceSearchField } from './InvoiceSearchField';
import { SupplierPicker } from './SupplierPicker';

/** Cuántos proveedores recientes van como atajo. */
const RECENT_SUPPLIERS = 5;

const PAGO_LABEL: Record<string, string> = { pagadas: 'Pagadas', 'por-pagar': 'Por pagar' };

/**
 * Filtros del listado de facturas: texto, proveedor y pago. Las fechas siguen
 * en su propio recuadro (`InvoiceDateFilter`), igual que antes.
 */
export function InvoiceFilters({ suppliers }: { suppliers: InvoiceSupplierOption[] }) {
  const { params, go } = useInvoiceListNav();
  const supplierId = selectedSupplierId(params);
  const supplierName = suppliers.find((s) => s.supplierId === supplierId)?.name;
  const pills = [
    params.q ? { key: 'q' as const, text: `Texto: "${params.q}"` } : null,
    supplierId ? { key: 'proveedor' as const, text: `Proveedor: ${supplierName ?? 'elegido'}` } : null,
    params.pago && PAGO_LABEL[params.pago] ? { key: 'pago' as const, text: `Pago: ${PAGO_LABEL[params.pago]}` } : null,
  ].filter((p) => p !== null);

  return (
    <div className="mb-3 space-y-3 rounded-lg border border-border bg-card p-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-[2_1_16rem] space-y-1">
          <Label htmlFor="inv-search" className="text-xs">Buscar</Label>
          <InvoiceSearchField />
        </div>
        <div className="min-w-0 flex-[1_1_14rem] space-y-1">
          <Label htmlFor="inv-supplier" className="text-xs">Proveedor</Label>
          <SupplierPicker options={suppliers} />
        </div>
        <div className="w-full space-y-1 sm:w-44">
          <Label htmlFor="inv-pago" className="text-xs">Pago</Label>
          <Select
            id="inv-pago"
            value={params.pago && PAGO_LABEL[params.pago] ? params.pago : ''}
            onChange={(e) => go({ pago: e.target.value || null })}
            className="h-[44px]"
          >
            <option value="">Todas</option>
            <option value="pagadas">Pagadas</option>
            <option value="por-pagar">Por pagar</option>
          </Select>
        </div>
      </div>

      {suppliers.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {!supplierId ? (
            <p className="w-full text-xs text-muted-foreground">
              Elige un proveedor para ver cuánto le compras cada mes, cada cuánto le pides y qué precios te cambió.
            </p>
          ) : null}
          <span className="text-xs text-muted-foreground">Compraste hace poco a</span>
          {suppliers.slice(0, RECENT_SUPPLIERS).map((s) => {
            const active = s.supplierId === supplierId;
            return (
              <Chip
                key={s.supplierId}
                type="button"
                selected={active}
                onClick={() => go({ proveedor: active ? null : s.supplierId })}
                className={`min-h-[44px] sm:min-h-0 ${active ? SELECTED_NO_HOVER : ''}`}
              >
                <span className="font-medium">{s.name}</span>
                <span className={active ? 'ml-1.5 opacity-80' : 'ml-1.5 text-muted-foreground'}>
                  {haceDias(s.daysSinceLast)}
                </span>
              </Chip>
            );
          })}
        </div>
      ) : null}

      {pills.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <span className="text-xs text-muted-foreground">Filtrando por</span>
          {pills.map((p) => (
            <Chip
              key={p.key}
              type="button"
              selected
              aria-label={`Quitar filtro ${p.text}`}
              onClick={() => go({ [p.key]: null })}
              onRemove={() => go({ [p.key]: null })}
              className={`min-h-[44px] sm:min-h-0 ${SELECTED_NO_HOVER}`}
            >
              {p.text}
            </Chip>
          ))}
          <button
            type="button"
            onClick={() => go({ q: null, proveedor: null, pago: null })}
            className="min-h-[44px] px-2 text-sm font-medium text-foreground underline underline-offset-2 sm:min-h-0"
          >
            Limpiar filtros
          </button>
        </div>
      ) : null}
    </div>
  );
}
