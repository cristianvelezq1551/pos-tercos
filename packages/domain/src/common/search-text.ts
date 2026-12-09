/**
 * Criterio ÚNICO de búsqueda por texto: lo usan las listas del admin (que
 * filtran en el navegador) y el buscador de facturas del API (que filtra en el
 * servidor). Si cada lado tuviera su copia, "pina" encontraría "Piña" en una
 * pantalla y no en la otra.
 */

/**
 * Normaliza para comparar: minúsculas y sin tildes. Se teclea rápido y sin
 * acentos ("pina" tiene que encontrar "Piña").
 */
export function normalizeForSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Sin separadores: "cocacola" encuentra "Coca-Cola" y "7up" encuentra "7 Up". */
export function squashForSearch(value: string): string {
  return normalizeForSearch(value).replace(/[^a-z0-9]/g, '');
}

/**
 * Todos los términos tecleados deben aparecer en el texto: "coca 400" no trae
 * toda la gaseosa. Sin texto tecleado, todo coincide.
 */
export function matchesQuery(haystack: string, query: string): boolean {
  const tokens = normalizeForSearch(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  const text = normalizeForSearch(haystack);
  const squashed = squashForSearch(haystack);
  return tokens.every((t) => text.includes(t) || squashed.includes(squashForSearch(t)));
}
