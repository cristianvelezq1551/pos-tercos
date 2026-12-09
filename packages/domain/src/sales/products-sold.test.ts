import { describe, expect, it } from 'vitest';
import { SIN_CATEGORIA, summarizeProductsSold, type SoldItemRow } from './products-sold';

const P_HAMB = '11111111-1111-4111-8111-111111111111';
const P_PAPAS = '22222222-2222-4222-8222-222222222222';
const P_COCA = '33333333-3333-4333-8333-333333333333';
const P_SUELTO = '44444444-4444-4444-8444-444444444444';
const S_MIXTO = '55555555-5555-4555-8555-555555555555';
const S_POLLO = '66666666-6666-4666-8666-666666666666';

function fila(over: Partial<SoldItemRow>): SoldItemRow {
  return {
    productId: P_HAMB,
    sizeId: null,
    productName: 'Hamburguesa TERCOS',
    sizeName: null,
    category: 'Hamburguesas',
    quantity: 1,
    ...over,
  };
}

const ORDEN = new Map([
  ['Hamburguesas', 0],
  ['Papas', 1],
  ['Bebidas', 2],
]);

describe('summarizeProductsSold', () => {
  it('suma el mismo producto aunque venga en varios pedidos', () => {
    const out = summarizeProductsSold(
      [fila({ quantity: 2 }), fila({ quantity: 3 }), fila({ quantity: 5 })],
      ORDEN,
    );
    expect(out).toEqual([
      {
        name: 'Hamburguesas',
        quantity: 10,
        items: [{ productId: P_HAMB, sizeId: null, name: 'Hamburguesa TERCOS', quantity: 10 }],
      },
    ]);
  });

  it('cada variante es su propia línea, con el nombre de la variante', () => {
    const out = summarizeProductsSold(
      [
        fila({ productId: P_PAPAS, productName: 'Papas TERCOS', category: 'Papas', sizeId: S_MIXTO, sizeName: 'Mixto', quantity: 2 }),
        fila({ productId: P_PAPAS, productName: 'Papas TERCOS', category: 'Papas', sizeId: S_POLLO, sizeName: 'Pollo', quantity: 5 }),
        fila({ productId: P_PAPAS, productName: 'Papas TERCOS', category: 'Papas', sizeId: S_MIXTO, sizeName: 'Mixto', quantity: 1 }),
      ],
      ORDEN,
    );
    expect(out[0]?.items.map((i) => [i.name, i.quantity])).toEqual([
      ['Papas TERCOS Pollo', 5],
      ['Papas TERCOS Mixto', 3],
    ]);
    expect(out[0]?.quantity).toBe(8);
  });

  it('ordena las categorías como la caja y deja lo desconocido y lo sin categoría al final', () => {
    const out = summarizeProductsSold(
      [
        fila({ productId: P_SUELTO, productName: 'Salsa', category: null }),
        fila({ productId: P_COCA, productName: 'Coca-Cola', category: 'Bebidas' }),
        fila({ productId: P_PAPAS, productName: 'Papas', category: 'Antojos' }),
        fila({}),
      ],
      ORDEN,
    );
    expect(out.map((c) => c.name)).toEqual(['Hamburguesas', 'Bebidas', 'Antojos', SIN_CATEGORIA]);
  });

  it('dentro de la categoría, lo que más salió primero y luego por nombre', () => {
    const out = summarizeProductsSold(
      [
        fila({ productId: P_COCA, productName: 'Coca-Cola', category: 'Bebidas', quantity: 2 }),
        fila({ productId: P_SUELTO, productName: 'Agua', category: 'Bebidas', quantity: 2 }),
        fila({ productId: P_PAPAS, productName: 'Limonada', category: 'Bebidas', quantity: 7 }),
      ],
      ORDEN,
    );
    expect(out[0]?.items.map((i) => i.name)).toEqual(['Limonada', 'Agua', 'Coca-Cola']);
  });

  it('una categoría en blanco cae en "Sin categoría" y las cantidades no positivas no cuentan', () => {
    const out = summarizeProductsSold(
      [fila({ category: '   ', quantity: 2 }), fila({ category: '   ', quantity: 0 })],
      ORDEN,
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.name).toBe(SIN_CATEGORIA);
    expect(out[0]?.quantity).toBe(2);
  });

  it('sin ventas devuelve una lista vacía', () => {
    expect(summarizeProductsSold([], ORDEN)).toEqual([]);
  });
});
