'use client';

import type { FlowEntry, FlowOutflowKind } from '@pos-tercos/types';
import { Chip, formatCop } from '@pos-tercos/ui';
import { useMemo, useState } from 'react';
import { ListSearch } from '../../../components/ListSearch';
import { filterEntries, sortEntries, subgroupNoun, sumOf, type PocketFilter } from '../lib/flow-model';
import { ItemsBoughtList, SubgroupList } from './FlowEntryGroups';
import { FlowEntryItem } from './FlowEntryItem';

type ListView = 'date' | 'amount' | 'group' | 'items';

/** 44 px en dedo (§7.v18): el chip compartido mide 32. */
const CHIP = 'pointer-coarse:h-11';

const POCKET_CHIPS: Array<{ value: PocketFilter; label: string }> = [
  { value: 'all', label: 'Todo' },
  { value: 'EFECTIVO', label: 'Efectivo' },
  { value: 'CUENTA', label: 'Cuenta' },
];

/**
 * Los pagos de un destino (o de todos): buscar, filtrar por bolsillo, ordenar
 * y agrupar. El pie dice cuánto suma lo que se ve, para poder cuadrarlo.
 */
export function FlowEntryList({
  entries,
  kind,
  destinationOf,
}: {
  entries: FlowEntry[];
  /** null = "todo lo que salió" (mezcla destinos). */
  kind: FlowOutflowKind | null;
  destinationOf?: (e: FlowEntry) => string;
}) {
  const [query, setQuery] = useState('');
  const [pocket, setPocket] = useState<PocketFilter>('all');
  const [view, setView] = useState<ListView>('date');
  const filtered = useMemo(
    () => sortEntries(filterEntries(entries, query, pocket), view === 'amount' ? 'amount' : 'date'),
    [entries, query, pocket, view],
  );
  const noun = subgroupNoun(kind);
  const total = sumOf(filtered, (e) => e.total);
  const all = sumOf(entries, (e) => e.total);
  const narrowed = filtered.length !== entries.length;

  return (
    <div>
      <ListSearch
        value={query}
        onChange={setQuery}
        placeholder="Buscar proveedor, persona, producto o nota"
        label="Buscar en los pagos"
        visibleCount={filtered.length}
        totalCount={entries.length}
        noun={['pago', 'pagos']}
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {POCKET_CHIPS.map((c) => (
          <Chip className={CHIP} key={c.value} selected={pocket === c.value} onClick={() => setPocket(c.value)}>
            {c.label}
          </Chip>
        ))}
        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        <Chip className={CHIP} selected={view === 'date'} onClick={() => setView('date')}>
          Por fecha
        </Chip>
        <Chip className={CHIP} selected={view === 'amount'} onClick={() => setView('amount')}>
          Por monto
        </Chip>
        <Chip className={CHIP} selected={view === 'group'} onClick={() => setView('group')}>
          Por {noun}
        </Chip>
        {kind === 'INVENTORY' ? (
          <Chip className={CHIP} selected={view === 'items'} onClick={() => setView('items')}>
            Por insumo
          </Chip>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Ningún pago coincide con la búsqueda.</p>
      ) : view === 'group' ? (
        <SubgroupList entries={filtered} kind={kind} destinationOf={destinationOf} />
      ) : view === 'items' ? (
        <ItemsBoughtList entries={filtered} />
      ) : (
        <ul>
          {filtered.map((e) => (
            <FlowEntryItem key={`${e.kind}:${e.id}`} entry={e} destination={destinationOf?.(e)} />
          ))}
        </ul>
      )}

      <p className="mt-3 border-t border-border pt-2 text-right text-sm font-semibold text-foreground">
        {narrowed ? `Lo que se ve suma ${formatCop(total)} de ${formatCop(all)}` : `Suman ${formatCop(total)}`}
      </p>
    </div>
  );
}
