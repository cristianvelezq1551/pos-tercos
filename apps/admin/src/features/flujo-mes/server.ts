import { TreasuryMonthFlowSchema, type TreasuryMonthFlow } from '@pos-tercos/types';
import { serverFetchJson } from '../../lib/api-server';

export function getMonthFlowServer(year: number, month: number): Promise<TreasuryMonthFlow> {
  return serverFetchJson<TreasuryMonthFlow>(
    `/treasury/month-flow?year=${year}&month=${month}`,
    undefined,
    TreasuryMonthFlowSchema,
  );
}
