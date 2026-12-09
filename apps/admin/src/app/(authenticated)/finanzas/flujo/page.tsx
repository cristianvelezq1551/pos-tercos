import { businessWallClock } from '@pos-tercos/types';
import { Container, PageHeader } from '@pos-tercos/ui';
import { ArrowRightLeft } from 'lucide-react';
import { MonthFlowView } from '../../../../features/flujo-mes';
import { getMonthFlowServer } from '../../../../features/flujo-mes/server';
import { requireRole } from '../../../../lib/guards';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams: Promise<{ year?: string; month?: string }>;
}

/** Mes pedido en la URL, o el mes en curso del LOCAL (el server corre en UTC). */
function pickMonth(sp: { year?: string; month?: string }): { year: number; month: number } {
  const now = businessWallClock();
  const year = Number(sp.year);
  const month = Number(sp.month);
  if (Number.isInteger(year) && year >= 2020 && year <= 2100 && Number.isInteger(month) && month >= 1 && month <= 12) {
    return { year, month };
  }
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

export default async function MonthFlowPage({ searchParams }: PageProps) {
  await requireRole(['DUENO']);
  const { year, month } = pickMonth(await searchParams);
  const flow = await getMonthFlowServer(year, month);

  return (
    <>
      <PageHeader
        eyebrow="Finanzas"
        title="Flujo del mes"
        description="Con cuánto arrancó el mes, qué entró, en qué se fue la plata y con cuánto quedas. Sale de los mismos registros que Tesorería: el saldo de hoy es el mismo."
        icon={<ArrowRightLeft className="h-6 w-6" strokeWidth={1.75} />}
      />
      <Container size="7xl" padY="md">
        <MonthFlowView initial={flow} />
      </Container>
    </>
  );
}
