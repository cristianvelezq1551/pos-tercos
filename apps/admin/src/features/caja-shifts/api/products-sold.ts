import {
  ShiftProductsSoldSchema,
  ShiftProductsSoldTicketSchema,
  type ShiftProductsSold,
} from '@pos-tercos/types';
import { printCashierDocument } from '../../sales';

/** Lo vendido en el turno, en unidades (con el turno abierto, hasta ahora). */
export async function getShiftProductsSold(shiftId: string): Promise<ShiftProductsSold> {
  const res = await fetch(`/api/shifts/${shiftId}/products-sold`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(await motivo(res, 'No se pudo cargar lo vendido en el turno.'));
  return ShiftProductsSoldSchema.parse(await res.json());
}

/**
 * Imprime el resumen en la impresora del mostrador. El papel se arma en el
 * servidor en el momento de imprimir: si entró una venta después de abrir la
 * ventana, sale en el papel (que dice hasta qué hora cuenta).
 */
export async function printShiftProductsSold(shiftId: string): Promise<void> {
  const res = await fetch(`/api/shifts/${shiftId}/products-sold/escpos`, {
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(await motivo(res, 'No se pudo armar el papel de lo vendido.'));
  const { escposBase64 } = ShiftProductsSoldTicketSchema.parse(await res.json());
  await printCashierDocument(escposBase64);
}

async function motivo(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
  return typeof body?.message === 'string' ? body.message : fallback;
}
