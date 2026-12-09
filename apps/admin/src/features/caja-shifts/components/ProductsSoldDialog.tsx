'use client';

import type { ShiftProductsSold } from '@pos-tercos/types';
import { Button, Dialog, LoadingSkeleton, formatDate } from '@pos-tercos/ui';
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getShiftProductsSold, printShiftProductsSold } from '../api/products-sold';
import { getErrorMessage } from '../../../lib/errors';
import { ProductsSoldList } from './ProductsSoldList';

type PrintState = { kind: 'idle' } | { kind: 'printing' } | { kind: 'done' } | { kind: 'error'; message: string };

/**
 * Lo vendido en el turno, en unidades, con el botón para imprimirlo. Con el
 * turno abierto es un corte: cuenta lo cobrado hasta el momento de abrir la
 * ventana (y el papel, hasta el momento de imprimir).
 */
export function ProductsSoldDialog({
  shiftId,
  open,
  onClose,
}: {
  shiftId: string;
  open: boolean;
  onClose: () => void;
}) {
  const [data, setData] = useState<ShiftProductsSold | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [print, setPrint] = useState<PrintState>({ kind: 'idle' });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setData(null);
    setError(null);
    setPrint({ kind: 'idle' });
    getShiftProductsSold(shiftId)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(getErrorMessage(e, 'No se pudo cargar lo vendido en el turno.'));
      });
    return () => {
      cancelled = true;
    };
  }, [open, shiftId]);

  const imprimir = async () => {
    setPrint({ kind: 'printing' });
    try {
      await printShiftProductsSold(shiftId);
      setPrint({ kind: 'done' });
    } catch (e) {
      setPrint({ kind: 'error', message: getErrorMessage(e, 'No se pudo imprimir.') });
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Productos vendidos"
      description={descripcion(data)}
      maxWidth="max-w-md"
      footer={
        <div className="flex w-full flex-col gap-2">
          <PrintFeedback state={print} />
          <div className="flex justify-end">
            <Button
              className="min-h-[44px] gap-2"
              disabled={!data || print.kind === 'printing'}
              onClick={() => void imprimir()}
            >
              <Printer className="h-4 w-4" aria-hidden />
              {print.kind === 'printing' ? 'Imprimiendo…' : 'Imprimir'}
            </Button>
          </div>
        </div>
      }
    >
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : !data ? (
        <LoadingSkeleton shape="text" count={5} />
      ) : (
        <div className="space-y-4">
          <ProductsSoldList data={data} />
          <Resumen data={data} />
        </div>
      )}
    </Dialog>
  );
}

function descripcion(data: ShiftProductsSold | null): string | undefined {
  if (!data) return undefined;
  if (data.shiftStatus === 'OPEN') {
    return `Turno en curso: lo cobrado hasta las ${formatDate(data.generatedAt, 'time-short')}.`;
  }
  return data.closedAt ? `Turno cerrado el ${formatDate(data.closedAt, 'datetime')}.` : 'Turno cerrado.';
}

function Resumen({ data }: { data: ShiftProductsSold }) {
  const pedidos = data.orderCount === 1 ? '1 pedido cobrado' : `${data.orderCount} pedidos cobrados`;
  return (
    <div className="space-y-1 border-t border-border pt-3">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-semibold text-foreground">Total productos</span>
        <span className="font-display text-lg font-bold tabular-nums text-foreground">
          {data.totalQuantity}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{pedidos}</p>
      {data.openTabsPending > 0 ? (
        <p className="text-xs text-warning">
          {data.openTabsPending === 1
            ? 'No incluye 1 cuenta abierta sin cobrar: entra cuando se cobre.'
            : `No incluye ${data.openTabsPending} cuentas abiertas sin cobrar: entran cuando se cobren.`}
        </p>
      ) : null}
    </div>
  );
}

function PrintFeedback({ state }: { state: PrintState }) {
  if (state.kind === 'done') {
    return <p className="text-sm text-success">Listo, se mandó a la impresora.</p>;
  }
  if (state.kind === 'error') {
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.message}
      </p>
    );
  }
  return null;
}
