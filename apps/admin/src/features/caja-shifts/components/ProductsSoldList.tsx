import type { ShiftProductsSold } from '@pos-tercos/types';

/**
 * Lo vendido en el turno, agrupado como la caja: categoría y debajo cada
 * producto con su cantidad. Sin plata a propósito (eso lo cuenta el arqueo).
 */
export function ProductsSoldList({ data }: { data: ShiftProductsSold }) {
  if (data.categories.length === 0) {
    return (
      <p className="rounded-lg bg-muted/40 px-3 py-6 text-center text-sm text-muted-foreground">
        Todavía no hay productos vendidos en este turno.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {data.categories.map((categoria) => (
        <section key={categoria.name}>
          <h3 className="mb-1 flex items-baseline justify-between gap-2 border-b border-border pb-1">
            <span className="caps text-xs font-semibold text-muted-foreground">
              {categoria.name}
            </span>
            <span className="text-xs tabular-nums text-muted-foreground">
              {categoria.quantity}
            </span>
          </h3>
          <ul className="divide-y divide-border/60">
            {categoria.items.map((item) => (
              <li
                key={`${item.productId}-${item.sizeId ?? ''}`}
                className="flex items-baseline justify-between gap-3 py-1.5 text-sm"
              >
                <span className="min-w-0 text-foreground">{item.name}</span>
                <span className="shrink-0 font-semibold tabular-nums text-foreground">
                  x{item.quantity}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
