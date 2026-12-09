import Link from 'next/link';
import { Money } from '@pos-tercos/ui';
import { listHref, nextLimit, type InvoiceListParams } from '../lib/filter-params';

/**
 * Pie del listado: cuántas se ven de cuántas hay y lo confirmado del filtro.
 * Antes la lista se cortaba en 100 sin decirlo y lo de más atrás no se podía
 * ver sin poner fechas: "Ver más" trae la siguiente página.
 */
export function InvoicesListFooter({
  params,
  shown,
  total,
  confirmedTotal,
  confirmedFreight,
}: {
  params: InvoiceListParams;
  shown: number;
  total: number;
  confirmedTotal: number;
  confirmedFreight: number;
}) {
  if (total === 0) return null;
  const more = shown < total ? nextLimit(params.mostrar) : null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 pt-1 text-sm text-muted-foreground">
      <p className="tabular-nums">
        {shown < total ? (
          <>
            Mostrando <span className="font-semibold text-foreground">{shown}</span> de {total} facturas
          </>
        ) : (
          <>
            {total} {total === 1 ? 'factura' : 'facturas'}
          </>
        )}
        <span aria-hidden> · </span>
        Confirmado <Money amount={confirmedTotal} weight="semibold" className="text-foreground" />
        {confirmedFreight > 0 ? (
          <>
            <span aria-hidden> · </span>
            Domicilio <Money amount={confirmedFreight} className="text-foreground" />
          </>
        ) : null}
      </p>
      {more ? (
        <Link
          href={listHref(params, { mostrar: String(more) })}
          scroll={false}
          className="inline-flex min-h-[44px] items-center rounded-md border border-border px-4 font-medium text-foreground hover:bg-muted"
        >
          Ver más
        </Link>
      ) : null}
    </div>
  );
}
