import { describe, expect, it } from 'vitest';
import { renderProductsSoldEscPos, type ProductsSoldTicketData } from './render-products-sold';
import { lineasVisibles } from './lineas-visibles.test-util';

const BASE: ProductsSoldTicketData = {
  shiftId: '11111111-1111-4111-8111-111111111111',
  shiftStatus: 'CLOSED',
  openedAt: '2026-12-08T21:35:00.000Z',
  closedAt: '2026-12-09T06:10:00.000Z',
  cashierName: 'Carolina',
  generatedAt: '2026-12-09T06:12:00.000Z',
  orderCount: 12,
  totalQuantity: 19,
  openTabsPending: 0,
  categories: [
    {
      name: 'Hamburguesas',
      quantity: 14,
      items: [
        { productId: '22222222-2222-4222-8222-222222222222', sizeId: null, name: 'Hamburguesa TERCOS', quantity: 10 },
        { productId: '33333333-3333-4333-8333-333333333333', sizeId: null, name: 'Double smash', quantity: 4 },
      ],
    },
    {
      name: 'Bebidas',
      quantity: 5,
      items: [
        { productId: '44444444-4444-4444-8444-444444444444', sizeId: null, name: 'Coca-Cola 400ml', quantity: 5 },
      ],
    },
  ],
  businessName: 'Tercos',
};

const papel = (data: ProductsSoldTicketData): string =>
  renderProductsSoldEscPos(data).toString('latin1');

describe('renderProductsSoldEscPos', () => {
  it('arranca con ESC @ y termina con el corte', () => {
    const out = renderProductsSoldEscPos(BASE);
    expect([out[0], out[1]]).toEqual([0x1b, 0x40]);
    expect([...out.subarray(out.length - 3)]).toEqual([0x1d, 0x56, 0x01]);
  });

  it('lista cada producto con su cantidad a la derecha, agrupado por categoría', () => {
    const lineas = lineasVisibles(papel(BASE));
    expect(lineas).toContain('HAMBURGUESAS');
    expect(lineas).toContain('BEBIDAS');
    expect(lineas).toContain(`Hamburguesa TERCOS${' '.repeat(11)}x10`);
    expect(lineas).toContain(`Coca-Cola 400ml${' '.repeat(15)}x5`);
    expect(lineas).toContain(`TOTAL PRODUCTOS${' '.repeat(15)}19`);
    expect(lineas).toContain('Pedidos cobrados: 12');
  });

  it('NUNCA abre el cajón: no lleva el pulso del cajón monedero (ESC p)', () => {
    // La factura de una venta en efectivo sí lo lleva y el print-agent manda
    // los bytes tal cual: si este papel lo tuviera, imprimirlo abriría el cajón.
    const bytes = renderProductsSoldEscPos({ ...BASE, openTabsPending: 2 });
    expect(bytes.includes(Buffer.from([0x1b, 0x70]))).toBe(false);
  });

  it('no habla de plata', () => {
    expect(papel(BASE)).not.toContain('$');
  });

  it('un turno cerrado lo dice y muestra la hora del cierre', () => {
    const texto = lineasVisibles(papel(BASE)).join('\n');
    expect(texto).toContain('TURNO CERRADO');
    expect(texto).toMatch(/Cierre: {3}\S/);
    expect(texto).not.toContain('PARCIAL');
  });

  it('con el turno abierto se marca PARCIAL y dice hasta qué hora cuenta', () => {
    const texto = lineasVisibles(
      papel({ ...BASE, shiftStatus: 'OPEN', closedAt: null }),
    ).join('\n');
    expect(texto).toContain('TURNO EN CURSO - PARCIAL');
    expect(texto).toMatch(/Hasta: {4}\S/);
    expect(texto).not.toContain('Cierre:');
  });

  it('avisa las cuentas abiertas que quedaron por fuera, en singular y en plural', () => {
    const singular = lineasVisibles(papel({ ...BASE, openTabsPending: 1 })).join(' ');
    expect(singular).toContain('No incluye 1 cuenta abierta sin cobrar.');
    const plural = lineasVisibles(papel({ ...BASE, openTabsPending: 3 })).join(' ');
    expect(plural).toContain('No incluye 3 cuentas abiertas sin cobrar.');
    expect(papel(BASE)).not.toContain('No incluye');
  });

  it('parte un nombre largo por palabras sin pasarse del ancho ni perder la variante', () => {
    const largo = {
      ...BASE,
      categories: [
        {
          name: 'Papas',
          quantity: 120,
          items: [
            {
              productId: '55555555-5555-4555-8555-555555555555',
              sizeId: '66666666-6666-4666-8666-666666666666',
              name: 'Papas TERCOS Pollo y Miel ahumada',
              quantity: 120,
            },
          ],
        },
      ],
    };
    const lineas = lineasVisibles(papel(largo));
    expect(lineas.every((l) => l.length <= 32)).toBe(true);
    const i = lineas.findIndex((l) => l.startsWith('Papas TERCOS'));
    expect(lineas[i]?.endsWith('x120')).toBe(true);
    expect(lineas.slice(i, i + 3).join(' ')).toContain('ahumada');
  });

  it('sin ventas lo dice en vez de dejar el papel en blanco', () => {
    const texto = lineasVisibles(
      papel({ ...BASE, categories: [], totalQuantity: 0, orderCount: 0 }),
    ).join(' ');
    expect(texto).toContain('Todavía no hay productos vendidos en este turno.');
    expect(texto).toContain('TOTAL PRODUCTOS');
  });

  it('ninguna línea del papel pasa de 32 caracteres', () => {
    expect(lineasVisibles(papel({ ...BASE, openTabsPending: 7 })).every((l) => l.length <= 32)).toBe(true);
  });
});
