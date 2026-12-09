// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Los papeles de la caja que no son de una venta (productos vendidos del turno)
 * salen por EXACTAMENTE el mismo camino que la factura: mismo print-agent,
 * mismo `/print`, mismo formato de cuerpo y las mismas impresoras. Si alguno de
 * los dos cambiara de forma, la terminal configurada para facturas dejaría de
 * imprimir uno de ellos.
 */
vi.mock('../../../lib/client-log', () => ({ logError: vi.fn(), logInfo: vi.fn() }));

import { printCashierDocument, printReceipt } from './print';

const AGENT = 'http://localhost:9120';
const fetchMock = vi.fn();

function configurarImpresoras(printers: Array<{ name: string; docs: string[] }>): void {
  window.localStorage.setItem('pos-tercos-printer-config', JSON.stringify({ printers }));
}

function respuesta(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Las llamadas que llegaron al print-agent: a dónde y con qué cuerpo. */
function enviosAlAgente(): Array<{ url: string; body: Record<string, unknown> }> {
  return fetchMock.mock.calls
    .filter(([url]) => String(url).startsWith(AGENT))
    .map(([url, init]) => ({
      url: String(url),
      body: JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>,
    }));
}

beforeEach(() => {
  window.localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) =>
    Promise.resolve(
      String(url).startsWith(AGENT)
        ? respuesta({ ok: true })
        : respuesta({ escposBase64: 'RkFDVFVSQQ==' }),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('printCashierDocument usa el mismo camino que la factura', () => {
  it('va a la impresora de FACTURA, con el mismo /print y la misma forma de cuerpo', async () => {
    configurarImpresoras([
      { name: 'CAJA', docs: ['factura'] },
      { name: 'COCINA', docs: ['comanda-cocina'] },
    ]);

    await printReceipt('venta-1');
    const factura = enviosAlAgente();
    fetchMock.mockClear();
    await printCashierDocument('UkVTVU1FTg==');
    const resumen = enviosAlAgente();

    expect(factura).toEqual([
      { url: `${AGENT}/print`, body: { escposBase64: 'RkFDVFVSQQ==', printer: 'CAJA' } },
    ]);
    expect(resumen).toEqual([
      { url: `${AGENT}/print`, body: { escposBase64: 'UkVTVU1FTg==', printer: 'CAJA' } },
    ]);
  });

  it('nunca sale por la impresora de cocina', async () => {
    configurarImpresoras([
      { name: 'CAJA', docs: ['factura'] },
      { name: 'COCINA', docs: ['comanda-cocina', 'comanda-completa'] },
    ]);
    await printCashierDocument('UkVTVU1FTg==');
    expect(enviosAlAgente().map((e) => e.body.printer)).toEqual(['CAJA']);
  });

  it('sin impresoras configuradas cae a la del agent, igual que la factura', async () => {
    await printReceipt('venta-1');
    const factura = enviosAlAgente();
    fetchMock.mockClear();
    await printCashierDocument('UkVTVU1FTg==');
    const resumen = enviosAlAgente();

    expect(factura[0]?.body).not.toHaveProperty('printer');
    expect(resumen).toEqual([{ url: `${AGENT}/print`, body: { escposBase64: 'UkVTVU1FTg==' } }]);
  });

  it('si el agent rechaza, avisa igual que con la factura', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response('sin papel', { status: 500 })),
    );
    await expect(printCashierDocument('UkVTVU1FTg==')).rejects.toThrow(
      /La impresora rechazó la impresión \(500\)/,
    );
  });
});
