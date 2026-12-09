import { describe, expect, it } from 'vitest';
import { browseQuery, listHref, nextLimit, readListParams, selectedSupplierId, shownLimit } from './filter-params';

const ID = '3f2b1c4d-1111-4222-8333-444455556666';

describe('listHref', () => {
  it('conserva los demás filtros al cambiar uno', () => {
    expect(listHref({ status: 'CONFIRMED', from: '2026-12-01', q: 'pan' }, { proveedor: ID })).toBe(
      `/invoices?status=CONFIRMED&from=2026-12-01&q=pan&proveedor=${ID}`,
    );
  });

  it('cambiar un filtro vuelve a la primera página', () => {
    expect(listHref({ q: 'pan', mostrar: '300' }, { pago: 'por-pagar' })).toBe('/invoices?q=pan&pago=por-pagar');
  });

  it('"Ver más" sí conserva el resto', () => {
    expect(listHref({ q: 'pan' }, { mostrar: '200' })).toBe('/invoices?q=pan&mostrar=200');
  });

  it('null quita el filtro; sin nada queda el listado limpio', () => {
    expect(listHref({ q: 'pan' }, { q: null })).toBe('/invoices');
  });
});

describe('browseQuery', () => {
  it('traduce la URL a la consulta del API', () => {
    expect(browseQuery({ status: 'VOIDED', proveedor: ID, q: ' pan ', pago: 'pagadas', from: '2026-12-01' })).toBe(
      `status=VOIDED&supplier_id=${ID}&q=pan&payment=pagadas&from=2026-12-01&limit=100`,
    );
  });

  it('ignora lo que no reconoce en vez de mandar un 400', () => {
    expect(browseQuery({ status: 'OTRA', proveedor: 'abc', pago: 'todas' })).toBe('limit=100');
  });
});

describe('páginas', () => {
  it('muestra de a 100, con tope de 1000', () => {
    expect(shownLimit(undefined)).toBe(100);
    expect(shownLimit('250')).toBe(300);
    expect(shownLimit('99999')).toBe(1000);
    expect(shownLimit('basura')).toBe(100);
    expect(nextLimit('200')).toBe(300);
    expect(nextLimit('1000')).toBeNull();
  });
});

describe('readListParams / selectedSupplierId', () => {
  it('lee solo las claves conocidas', () => {
    expect(readListParams(new URLSearchParams('q=pan&otra=1&pago='))).toEqual({ q: 'pan' });
  });

  it('un proveedor que no es un id válido no filtra', () => {
    expect(selectedSupplierId({ proveedor: 'x' })).toBeNull();
    expect(selectedSupplierId({ proveedor: ID })).toBe(ID);
  });
});
