/** Household "Today" card (GET /dashboard/today). */

export interface TodayDose {
  member_id: string;
  member_name: string;
  medication_id: string;
  medicine: string;
  dosage: string | null;
  slot: string;
  dose_count: number;
  /** Naive local-clock ISO datetime, e.g. `2026-11-04T08:30:00`. */
  scheduled_time: string;
  annotation: string | null;
}

export interface TodayAppointment {
  id: string;
  member_id: string;
  member_name: string;
  title: string;
  scheduled_at: string;
  location: string | null;
}

export interface TodayReminder {
  id: string;
  member_id: string;
  member_name: string;
  title: string;
  remind_at: string;
  overdue: boolean;
}

export interface TodaySummary {
  date: string;
  doses: TodayDose[];
  appointments: TodayAppointment[];
  reminders: TodayReminder[];
}
