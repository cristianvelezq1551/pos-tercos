/**
 * Búsqueda por texto de las listas del admin. Vive en `lib/` porque la usan
 * tanto el catálogo de la caja como las tablas de insumos, subproductos y
 * productos: una regla de búsqueda copiada en cada pantalla termina buscando
 * distinto en cada una.
 */

// El criterio vive en `@pos-tercos/domain` porque el buscador de facturas del
// API filtra en el servidor con la MISMA regla.
import { matchesQuery, normalizeForSearch } from '@pos-tercos/domain';

export { matchesQuery, normalizeForSearch, squashForSearch } from '@pos-tercos/domain';

/**
 * Filtra una lista por lo tecleado, CONSERVANDO el orden que traía. Una tabla
 * ya viene ordenada (alfabética) y reordenarla mientras se escribe hace que la
 * fila que se estaba mirando salte de lugar.
 */
export function filtrarPorTexto<T>(rows: T[], query: string, textoDe: (row: T) => string): T[] {
  if (normalizeForSearch(query).length === 0) return rows;
  return rows.filter((row) => matchesQuery(textoDe(row), query));
}
