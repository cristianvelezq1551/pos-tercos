import type { ProductSoldLine, ProductsSoldCategory } from '@pos-tercos/types';

/** Una línea de venta tal como sale de la base, antes de agrupar. */
export interface SoldItemRow {
  productId: string;
  sizeId: string | null;
  productName: string;
  sizeName: string | null;
  category: string | null;
  quantity: number;
}

/** Donde caen los productos que el dueño no puso en ninguna categoría. */
export const SIN_CATEGORIA = 'Sin categoría';

/**
 * Suma lo vendido por producto + variante y lo reparte por categoría.
 *
 * "Papas TERCOS Mixto" y "Papas TERCOS Pollo" son líneas distintas: en cocina
 * se arman distinto, y juntarlas escondería justo lo que se quiere contar.
 *
 * Las categorías van en el orden de la caja (`categoryOrder`, el que arma el
 * dueño en /categories) para que el papel se lea igual que la pantalla de
 * venta; las que no están en la tabla van después, por nombre, y "Sin
 * categoría" al final. Dentro de cada una, lo que más salió primero.
 */
export function summarizeProductsSold(
  rows: readonly SoldItemRow[],
  categoryOrder: ReadonlyMap<string, number>,
): ProductsSoldCategory[] {
  const porCategoria = new Map<string, Map<string, ProductSoldLine>>();
  for (const row of rows) {
    if (row.quantity <= 0) continue;
    const categoria = row.category?.trim() || SIN_CATEGORIA;
    const lineas = porCategoria.get(categoria) ?? new Map<string, ProductSoldLine>();
    porCategoria.set(categoria, lineas);
    const clave = `${row.productId}|${row.sizeId ?? ''}`;
    const previa = lineas.get(clave);
    if (previa) {
      previa.quantity += row.quantity;
    } else {
      lineas.set(clave, {
        productId: row.productId,
        sizeId: row.sizeId,
        name: row.sizeName ? `${row.productName} ${row.sizeName}` : row.productName,
        quantity: row.quantity,
      });
    }
  }

  return [...porCategoria.entries()]
    .map(([name, lineas]) => {
      const items = [...lineas.values()].sort(
        (a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, 'es'),
      );
      return { name, quantity: items.reduce((acc, i) => acc + i.quantity, 0), items };
    })
    .sort((a, b) => compararCategorias(a.name, b.name, categoryOrder));
}

function compararCategorias(
  a: string,
  b: string,
  orden: ReadonlyMap<string, number>,
): number {
  if (a === SIN_CATEGORIA || b === SIN_CATEGORIA) {
    return a === b ? 0 : a === SIN_CATEGORIA ? 1 : -1;
  }
  const pa = orden.get(a) ?? Number.POSITIVE_INFINITY;
  const pb = orden.get(b) ?? Number.POSITIVE_INFINITY;
  if (pa !== pb) return pa - pb;
  return a.localeCompare(b, 'es');
}
