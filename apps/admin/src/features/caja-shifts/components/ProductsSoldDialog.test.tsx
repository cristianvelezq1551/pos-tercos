// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ShiftProductsSold } from '@pos-tercos/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Lo vendido en el turno, en unidades: la ventana muestra lo mismo que sale en
 * el papel y no habla de plata. Con el turno abierto deja claro que es un corte.
 */
const getShiftProductsSold = vi.fn();
const printShiftProductsSold = vi.fn();
vi.mock('../api/products-sold', () => ({
  getShiftProductsSold: (...a: unknown[]) => getShiftProductsSold(...a),
  printShiftProductsSold: (...a: unknown[]) => printShiftProductsSold(...a),
}));

import { ProductsSoldDialog } from './ProductsSoldDialog';

const SHIFT = '11111111-1111-4111-8111-111111111111';

function resumen(over: Partial<ShiftProductsSold> = {}): ShiftProductsSold {
  return {
    shiftId: SHIFT,
    shiftStatus: 'OPEN',
    openedAt: '2026-12-08T21:35:00.000Z',
    closedAt: null,
    cashierName: 'Carolina',
    generatedAt: '2026-12-09T03:12:00.000Z',
    orderCount: 12,
    totalQuantity: 15,
    openTabsPending: 0,
    categories: [
      {
        name: 'Hamburguesas',
        quantity: 10,
        items: [
          { productId: '22222222-2222-4222-8222-222222222222', sizeId: null, name: 'Hamburguesa TERCOS', quantity: 10 },
        ],
      },
      {
        name: 'Bebidas',
        quantity: 5,
        items: [
          { productId: '33333333-3333-4333-8333-333333333333', sizeId: null, name: 'Coca-Cola 400ml', quantity: 5 },
        ],
      },
    ],
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ProductsSoldDialog', () => {
  it('lista cada producto con su cantidad, agrupado por categoría y sin plata', async () => {
    getShiftProductsSold.mockResolvedValue(resumen());
    const { container } = render(<ProductsSoldDialog shiftId={SHIFT} open onClose={vi.fn()} />);

    expect(await screen.findByText('Hamburguesa TERCOS')).toBeDefined();
    expect(screen.getByText('x10')).toBeDefined();
    expect(screen.getByText('Coca-Cola 400ml')).toBeDefined();
    expect(screen.getByText('Hamburguesas')).toBeDefined();
    expect(screen.getByText('15')).toBeDefined();
    expect(screen.getByText('12 pedidos cobrados')).toBeDefined();
    expect(screen.getByText(/Turno en curso/)).toBeDefined();
    expect(document.body.textContent ?? container.textContent).not.toContain('$');
    expect(getShiftProductsSold).toHaveBeenCalledWith(SHIFT);
  });

  it('avisa las cuentas abiertas que todavía no entran', async () => {
    getShiftProductsSold.mockResolvedValue(resumen({ openTabsPending: 2 }));
    render(<ProductsSoldDialog shiftId={SHIFT} open onClose={vi.fn()} />);
    expect(await screen.findByText(/No incluye 2 cuentas abiertas sin cobrar/)).toBeDefined();
  });

  it('un turno sin ventas lo dice', async () => {
    getShiftProductsSold.mockResolvedValue(resumen({ categories: [], totalQuantity: 0, orderCount: 0 }));
    render(<ProductsSoldDialog shiftId={SHIFT} open onClose={vi.fn()} />);
    expect(await screen.findByText('Todavía no hay productos vendidos en este turno.')).toBeDefined();
  });

  it('imprime y confirma que se mandó a la impresora', async () => {
    getShiftProductsSold.mockResolvedValue(resumen({ shiftStatus: 'CLOSED', closedAt: '2026-12-09T06:10:00.000Z' }));
    printShiftProductsSold.mockResolvedValue(undefined);
    render(<ProductsSoldDialog shiftId={SHIFT} open onClose={vi.fn()} />);

    await screen.findByText('Hamburguesa TERCOS');
    expect(screen.getByText(/Turno cerrado el/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Imprimir/ }));
    expect(await screen.findByText('Listo, se mandó a la impresora.')).toBeDefined();
    expect(printShiftProductsSold).toHaveBeenCalledWith(SHIFT);
  });

  it('si la impresora falla, lo dice sin cerrar la ventana', async () => {
    getShiftProductsSold.mockResolvedValue(resumen());
    printShiftProductsSold.mockRejectedValue(
      new Error('No se pudo contactar la impresora local (print-agent). ¿Está corriendo el agent en esta PC?'),
    );
    render(<ProductsSoldDialog shiftId={SHIFT} open onClose={vi.fn()} />);

    await screen.findByText('Hamburguesa TERCOS');
    fireEvent.click(screen.getByRole('button', { name: /Imprimir/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/impresora/));
    expect(screen.getByText('Hamburguesa TERCOS')).toBeDefined();
  });

  it('no consulta nada mientras está cerrada', () => {
    render(<ProductsSoldDialog shiftId={SHIFT} open={false} onClose={vi.fn()} />);
    expect(getShiftProductsSold).not.toHaveBeenCalled();
  });
});
