import { BadRequestException } from '@nestjs/common';
import {
  INVOICE_BROWSE_MAX_LIMIT,
  INVOICE_BROWSE_PAGE_SIZE,
  InvoicePaymentFilterEnum,
  InvoiceStatusEnum,
} from '@pos-tercos/types';
import { z } from 'zod';
import { parseOptionalDateRange } from '../common/local-dates';
import type { InvoiceBrowseOptions } from './invoice-browse.service';

/** Un texto más largo que esto no es una búsqueda: es un pegado por error. */
const MAX_QUERY_LENGTH = 100;

export interface RawInvoiceBrowseQuery {
  status?: string;
  supplier_id?: string;
  q?: string;
  payment?: string;
  from?: string;
  to?: string;
  limit?: string;
}

const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === '' || v === undefined ? undefined : v), schema.optional());

const QuerySchema = z.object({
  status: optional(InvoiceStatusEnum),
  supplier_id: optional(z.string().uuid()),
  q: optional(z.string().max(MAX_QUERY_LENGTH)),
  payment: optional(InvoicePaymentFilterEnum),
  limit: optional(z.coerce.number().int().min(1).max(INVOICE_BROWSE_MAX_LIMIT)),
});

/** Valida los filtros del listado. Un filtro mal formado es 400, nunca "sin resultados". */
export function parseInvoiceBrowseQuery(raw: RawInvoiceBrowseQuery): InvoiceBrowseOptions {
  const parsed = QuerySchema.safeParse(raw);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    throw new BadRequestException(MENSAJES[String(field)] ?? 'Revisa los filtros del listado.');
  }
  const { status, supplier_id, q, payment, limit } = parsed.data;
  return {
    status,
    supplierId: supplier_id,
    q: q?.trim() || undefined,
    payment,
    limit: limit ?? INVOICE_BROWSE_PAGE_SIZE,
    ...parseOptionalDateRange(raw.from, raw.to),
  };
}

const MENSAJES: Record<string, string> = {
  status: 'Ese estado de factura no existe.',
  supplier_id: 'Ese proveedor no es válido.',
  q: `La búsqueda puede tener hasta ${MAX_QUERY_LENGTH} caracteres.`,
  payment: 'El filtro de pago no es válido.',
  limit: `Se pueden mostrar entre 1 y ${INVOICE_BROWSE_MAX_LIMIT} facturas.`,
};
