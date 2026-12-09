/** "hoy", "ayer", "hace 5 días": cómo se dice en el local cuándo fue algo. */
export function haceDias(dias: number): string {
  if (dias <= 0) return 'hoy';
  if (dias === 1) return 'ayer';
  return `hace ${dias} días`;
}
