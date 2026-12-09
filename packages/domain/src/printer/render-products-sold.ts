/**
 * Papel con lo que se VENDIÓ en el turno, en unidades y sin plata
 * ("Hamburguesa TERCOS   x10"). Sirve para contar contra la cocina y la
 * bodega; la plata la cuenta el arqueo y repetirla acá solo invita a
 * confundir los dos papeles.
 *
 * 58 mm, 32 caracteres, misma codificación latin1 que el recibo y la comanda.
 * Pura: datos → Buffer. El navegador del mostrador lo manda al print-agent.
 */

import { BUSINESS_TIME_ZONE, type ShiftProductsSold } from '@pos-tercos/types';
import { truncate, twoCol, wrap } from './escpos-text';

export interface ProductsSoldTicketData extends ShiftProductsSold {
  /** Pie del papel: marca el final para cortar a mano. */
  businessName: string;
}

const ANCHO = 32;
/** Sangría de la segunda línea de un nombre largo: se lee como el mismo ítem. */
const SANGRIA = '  ';
/** Columna mínima de la cantidad: "x999" más un espacio de separación. */
const COLUMNA_CANTIDAD = 5;

export function renderProductsSoldEscPos(data: ProductsSoldTicketData): Buffer {
  const out: Buffer[] = [ESC_INIT, ...encabezado(data), SEPARATOR];

  if (data.categories.length === 0) {
    for (const linea of wrap('Todavía no hay productos vendidos en este turno.', ANCHO)) {
      out.push(latin1(linea), LF);
    }
  }
  data.categories.forEach((categoria, i) => {
    if (i > 0) out.push(LF);
    out.push(BOLD_ON);
    for (const linea of wrap(categoria.name.toLocaleUpperCase('es-CO'), ANCHO)) {
      out.push(latin1(linea), LF);
    }
    out.push(BOLD_OFF);
    for (const item of categoria.items) {
      for (const linea of lineasDelProducto(item.name, item.quantity)) {
        out.push(latin1(linea), LF);
      }
    }
  });

  out.push(SEPARATOR, SIZE_2H, BOLD_ON);
  out.push(latin1(twoCol('TOTAL PRODUCTOS', String(data.totalQuantity), ANCHO)), LF);
  out.push(BOLD_OFF, SIZE_NORMAL);
  if (data.openTabsPending > 0) {
    for (const linea of wrap(notaCuentasAbiertas(data.openTabsPending), ANCHO)) {
      out.push(latin1(linea), LF);
    }
  }
  out.push(latin1(`Impreso: ${hora(data.generatedAt)}`), LF);

  // Pie + margen de corte: estas impresoras no tienen cuchilla.
  out.push(LF, ALIGN_CENTER, BOLD_ON);
  out.push(latin1(truncate(data.businessName.trim() || 'TERCOS', ANCHO)));
  out.push(BOLD_OFF, ALIGN_LEFT, FEED_TEAR_MARGIN, CUT_PARTIAL);
  return Buffer.concat(out);
}

/**
 * Con el turno abierto el papel es un CORTE: lo dice arriba, en grande, para
 * que nadie lo archive como el cierre del día.
 */
function encabezado(data: ProductsSoldTicketData): Buffer[] {
  const abierto = data.shiftStatus === 'OPEN';
  const out: Buffer[] = [ALIGN_CENTER, BOLD_ON, SIZE_2H];
  out.push(latin1('PRODUCTOS VENDIDOS'), LF, SIZE_NORMAL);
  out.push(latin1(abierto ? 'TURNO EN CURSO - PARCIAL' : 'TURNO CERRADO'), LF);
  out.push(BOLD_OFF, ALIGN_LEFT);
  out.push(latin1(`Apertura: ${hora(data.openedAt)}`), LF);
  const fin = abierto ? `Hasta:    ${hora(data.generatedAt)}` : `Cierre:   ${hora(data.closedAt)}`;
  out.push(latin1(fin), LF);
  if (data.cashierName) {
    out.push(latin1(truncate(`Cajero: ${data.cashierName}`, ANCHO)), LF);
  }
  out.push(latin1(`Pedidos cobrados: ${data.orderCount}`), LF);
  return out;
}

/**
 * El nombre se PARTE por palabras, nunca se corta: la variante va al final
 * ("Papas TERCOS Pollo y Miel ahumada") y es justo lo que distingue una línea
 * de otra. La cantidad va a la derecha de la primera línea.
 */
function lineasDelProducto(nombre: string, cantidad: number): string[] {
  const textoCantidad = `x${cantidad}`;
  const columna = Math.max(COLUMNA_CANTIDAD, textoCantidad.length + 1);
  const lineas = wrap(nombre, ANCHO - columna);
  if (lineas.length === 0) return [twoCol('', textoCantidad, ANCHO)];
  return lineas.map((linea, i) =>
    i === 0 ? twoCol(linea, textoCantidad, ANCHO) : `${SANGRIA}${linea}`,
  );
}

function notaCuentasAbiertas(n: number): string {
  return n === 1
    ? 'No incluye 1 cuenta abierta sin cobrar.'
    : `No incluye ${n} cuentas abiertas sin cobrar.`;
}

function hora(iso: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('es-CO', {
    timeZone: BUSINESS_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Constantes ESC/POS (mismas del recibo y la comanda: cada render es
// autocontenido y el set es estable por hardware).
const ESC_INIT = Buffer.from([0x1b, 0x40]);
const LF = Buffer.from([0x0a]);
const ALIGN_LEFT = Buffer.from([0x1b, 0x61, 0x00]);
const ALIGN_CENTER = Buffer.from([0x1b, 0x61, 0x01]);
const BOLD_ON = Buffer.from([0x1b, 0x45, 0x01]);
const BOLD_OFF = Buffer.from([0x1b, 0x45, 0x00]);
const SIZE_NORMAL = Buffer.from([0x1d, 0x21, 0x00]);
const SIZE_2H = Buffer.from([0x1d, 0x21, 0x01]);
const CUT_PARTIAL = Buffer.from([0x1d, 0x56, 0x01]);
const SEPARATOR = Buffer.from('-'.repeat(ANCHO) + '\n', 'latin1');
/** Margen inferior para cortar a mano sin dañar el texto. */
const FEED_TEAR_MARGIN = Buffer.from('\n'.repeat(6), 'latin1');

function latin1(s: string): Buffer {
  return Buffer.from(s, 'latin1');
}
