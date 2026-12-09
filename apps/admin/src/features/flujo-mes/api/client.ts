import { TreasuryMonthFlowSchema, type TreasuryMonthFlow } from '@pos-tercos/types';
import { request } from '../../../lib/api-client';

/** Flujo de un mes (solo dueño). `month` va de 1 a 12. */
export function fetchMonthFlow(year: number, month: number): Promise<TreasuryMonthFlow> {
  return request(`/treasury/month-flow?year=${year}&month=${month}`, { method: 'GET' }, TreasuryMonthFlowSchema);
}
