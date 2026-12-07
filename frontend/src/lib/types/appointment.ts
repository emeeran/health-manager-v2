export type AppointmentStatus = "scheduled" | "completed" | "cancelled";

export interface Appointment {
  id: string;
  member_id: string;
  member_name: string | null;
  title: string;
  scheduled_at: string;
  provider_id: string | null;
  provider_name: string | null;
  location: string | null;
  notes: string | null;
  status: AppointmentStatus;
  record_id: string | null;
  created_at: string;
}

export interface AppointmentCreate {
  title: string;
  scheduled_at: string;
  provider_id?: string | null;
  location?: string | null;
  notes?: string | null;
}

export interface AppointmentUpdate extends Partial<AppointmentCreate> {
  status?: AppointmentStatus;
  record_id?: string | null;
}
