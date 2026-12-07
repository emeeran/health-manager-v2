import { apiRequest } from "../api-client";
import type { ConditionOverview, TrendSeries } from "../types/lab-trend";

export function getLabTrends(memberId: string): Promise<TrendSeries[]> {
  return apiRequest<TrendSeries[]>(
    `/members/${encodeURIComponent(memberId)}/labs/trends`,
  );
}

export function getConditionOverview(
  memberId: string,
  conditionId: string,
): Promise<ConditionOverview> {
  return apiRequest<ConditionOverview>(
    `/members/${encodeURIComponent(memberId)}/conditions/${encodeURIComponent(conditionId)}/overview`,
  );
}
