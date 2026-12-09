/**
 * Un chip seleccionado NO cambia al pasar el cursor. El hover del `Chip`
 * compartido (rojo sobre rosado, 2,7:1) en el teléfono se queda pegado
 * después de tocar, y justo el filtro recién elegido se lee lavado. Se
 * corrige solo en los filtros de facturas: el componente lo usan las 5 apps.
 */
export const SELECTED_NO_HOVER = 'hover:bg-red-50';
