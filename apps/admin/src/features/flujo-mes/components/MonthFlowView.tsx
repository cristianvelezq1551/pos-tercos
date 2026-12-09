'use client';

import type { TreasuryMonthFlow } from '@pos-tercos/types';
import { BUSINESS_TIME_ZONE, Card, Section, cn } from '@pos-tercos/ui';
import { useCallback, useRef, useState } from 'react';
import { MonthStepper } from '../../../components/MonthStepper';
import { formatDate } from '../../../lib/format';
import { getErrorMessage } from '../../../lib/errors';
import { fetchMonthFlow } from '../api/client';
import type { FlowOpen } from '../lib/flow-model';
import { FlowBridge } from './FlowBridge';
import { FlowDestinations } from './FlowDestinations';
import { FlowDetailPanel } from './FlowDetailPanel';
import { FlowDrawerNote } from './FlowDrawerNote';
import { FlowKpis } from './FlowKpis';
import { FlowPockets } from './FlowPockets';
import { FlowSideCard } from './FlowSideCard';

/**
 * Hora de 24 h a propósito: con "p. m." Node pone un espacio duro y Chrome uno
 * normal, y el texto armado en el servidor no coincide con el del navegador.
 */
function horaLocal(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-CO', {
    timeZone: BUSINESS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

function statusText(flow: TreasuryMonthFlow): string {
  if (flow.status === 'FUTURE') return 'Este mes todavía no empieza.';
  if (flow.status === 'IN_PROGRESS') {
    return `Mes en curso · datos al ${formatDate(flow.asOf, 'short')}, ${horaLocal(flow.asOf)}`;
  }
  return 'Mes cerrado';
}

/**
 * Flujo del mes. El mes se cambia en el cliente (sin navegar): la página se
 * arma una vez en el servidor y cada flecha pide solo los datos del mes.
 */
export function MonthFlowView({ initial }: { initial: TreasuryMonthFlow }) {
  const [flow, setFlow] = useState(initial);
  const [ym, setYm] = useState({ year: initial.year, month: initial.month });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<FlowOpen | null>(null);
  const seq = useRef(0);

  const changeMonth = useCallback(async (next: { year: number; month: number }) => {
    const mine = ++seq.current;
    setYm(next);
    setLoading(true);
    setError(null);
    setOpen(null);
    window.history.replaceState(null, '', `?year=${next.year}&month=${next.month}`);
    try {
      const data = await fetchMonthFlow(next.year, next.month);
      // Una flecha tocada dos veces rápido: gana la última respuesta pedida.
      if (mine === seq.current) setFlow(data);
    } catch (err) {
      if (mine === seq.current) setError(getErrorMessage(err, 'No se pudo cargar el mes.'));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  const shown = flow.year === ym.year && flow.month === ym.month;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthStepper year={ym.year} month={ym.month} onChange={(n) => void changeMonth(n)} />
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {loading ? 'Cargando…' : shown ? statusText(flow) : ''}
        </p>
      </div>
      {error ? (
        <Card tone="danger" className="px-5 py-3 text-sm text-foreground" role="alert">
          {error}
        </Card>
      ) : null}
      {shown ? (
        <div className={cn('space-y-6 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
          <FlowBody flow={flow} onOpen={setOpen} />
        </div>
      ) : null}
      <FlowDetailPanel flow={flow} open={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function FlowBody({ flow, onOpen }: { flow: TreasuryMonthFlow; onOpen: (o: FlowOpen) => void }) {
  if (flow.coverage === 'BEFORE_ANCHOR') {
    return (
      <Card variant="muted" className="px-5 py-6 text-sm">
        <p className="font-semibold text-foreground">Este mes es anterior al inicio de tesorería.</p>
        <p className="mt-1 text-muted-foreground">
          Tesorería cuenta la plata desde el {flow.anchorDate ? formatDate(`${flow.anchorDate}T12:00:00`, 'long') : 'día de inicio'}
          , con los saldos que contaste ese día. Lo anterior no se puede reconstruir.
        </p>
      </Card>
    );
  }
  return (
    <>
      <FlowKpis flow={flow} onOpen={onOpen} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card className="min-w-0 px-4 py-4 sm:px-5">
          <h3 className="font-display text-base font-bold text-foreground">Cómo se movió la plata</h3>
          <p className="mb-3 text-xs text-muted-foreground">Toca una línea para ver de dónde sale.</p>
          <FlowBridge flow={flow} onOpen={onOpen} />
        </Card>
        <div className="min-w-0 space-y-6">
          <FlowSideCard flow={flow} />
          <FlowPockets flow={flow} onOpen={onOpen} />
        </div>
      </div>
      <Section eyebrow="Salidas" title="En qué se fue la plata" size="md">
        <FlowDestinations flow={flow} onOpen={onOpen} />
      </Section>
      <FlowDrawerNote flow={flow} onOpen={onOpen} />
    </>
  );
}
