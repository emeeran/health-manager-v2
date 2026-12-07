import { apiRequest } from "../api-client";
import type {
  Appointment,
  AppointmentCreate,
  AppointmentUpdate,
} from "../types/appointment";

function base(memberId: string): string {
  return `/members/${encodeURIComponent(memberId)}/appointments`;
}

export function listAppointments(memberId: string): Promise<Appointment[]> {
  return apiRequest<Appointment[]>(base(memberId));
}

export function createAppointment(
  memberId: string,
  input: AppointmentCreate,
): Promise<Appointment> {
  return apiRequest<Appointment>(base(memberId), {
    method: "POST",
    body: input,
  });
}

export function updateAppointment(
  memberId: string,
  id: string,
  input: AppointmentUpdate,
): Promise<Appointment> {
  return apiRequest<Appointment>(
    `${base(memberId)}/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: input,
    },
  );
}

export function deleteAppointment(memberId: string, id: string): Promise<void> {
  return apiRequest<void>(`${base(memberId)}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function listUpcomingAppointments(limit = 5): Promise<Appointment[]> {
  return apiRequest<Appointment[]>(`/appointments/upcoming?limit=${limit}`);
}
