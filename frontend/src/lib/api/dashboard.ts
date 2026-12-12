import { apiRequest } from "../api-client";
import type { DashboardSummary } from "../types/dashboard";
import type { TodaySummary } from "../types/today";

/** Aggregated household dashboard: alerts, scores, activity, reminders. */
export function getDashboardSummary(): Promise<DashboardSummary> {
  return apiRequest<DashboardSummary>("/dashboard");
}

/** What needs doing today across the household. */
export function getToday(): Promise<TodaySummary> {
  return apiRequest<TodaySummary>("/dashboard/today");
}
