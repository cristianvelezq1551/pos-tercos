'use client';

import { Button, cn } from '@pos-tercos/ui';
import { ListOrdered } from 'lucide-react';
import { useState } from 'react';
import { ProductsSoldDialog } from './ProductsSoldDialog';

/**
 * Abre lo vendido en el turno (en unidades) con la opción de imprimirlo. Va en
 * la caja abierta, en la confirmación del cierre y en el detalle de un arqueo.
 */
export function ProductsSoldButton({
  shiftId,
  className,
}: {
  shiftId: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        className={cn('min-h-[44px] gap-2', className)}
        onClick={() => setOpen(true)}
      >
        <ListOrdered className="h-4 w-4" aria-hidden />
        Productos vendidos
      </Button>
      <ProductsSoldDialog shiftId={shiftId} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
