import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import AppointmentsSection from "../appointments-section";
import type { Appointment } from "../../../lib/types/appointment";

function json(status: number, body?: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  };
}

function appointment(overrides: Partial<Appointment>): Appointment {
  return {
    id: "a1",
    member_id: "m1",
    member_name: null,
    title: "Cardiology follow-up",
    scheduled_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    provider_id: "p1",
    provider_name: "Dr Rao",
    location: "City Clinic",
    notes: null,
    status: "scheduled",
    record_id: null,
    created_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function renderSection() {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <MemoryRouter>
        <AppointmentsSection memberId="m1" />
      </MemoryRouter>
    </SWRConfig>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AppointmentsSection", () => {
  it("splits upcoming from past and shows doctor + location", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/members/m1/appointments"))
          return json(200, [
            appointment({}),
            appointment({
              id: "a2",
              title: "Old checkup",
              scheduled_at: "2026-01-05T09:00:00Z",
              status: "completed",
              provider_name: null,
              location: null,
            }),
          ]);
        return json(200, []);
      }),
    );

    renderSection();

    const upcoming = await screen.findByRole("list", {
      name: "Upcoming appointments",
    });
    expect(within(upcoming).getByText("Cardiology follow-up")).toBeVisible();
    expect(within(upcoming).getByText("Dr Rao")).toBeVisible();
    expect(within(upcoming).getByText("City Clinic")).toBeVisible();
    expect(screen.getByText("Past & cancelled (1)")).toBeInTheDocument();
  });

  it("creates an appointment with the selected doctor", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/providers"))
          return json(200, [
            {
              id: "p1",
              name: "Dr Rao",
              specialty: "Cardiology",
              hospital: null,
              phone: null,
              notes: null,
              created_at: "2026-01-01T00:00:00Z",
            },
          ]);
        if (url.endsWith("/members/m1/appointments") && init?.method === "POST")
          return json(201, appointment({}));
        return json(200, []);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    renderSection();

    await userEvent.type(
      await screen.findByLabelText("Title"),
      "Cardiology follow-up",
    );
    await screen.findByRole("option", { name: "Dr Rao (Cardiology)" });
    await userEvent.selectOptions(screen.getByLabelText("Doctor"), "p1");
    await userEvent.click(
      screen.getByRole("button", { name: "Add appointment" }),
    );

    await waitFor(() => {
      const post = fetchMock.mock.calls.find(
        ([, init]) => (init as RequestInit | undefined)?.method === "POST",
      );
      expect(post).toBeDefined();
      const body = JSON.parse(String((post![1] as RequestInit).body));
      expect(body).toMatchObject({
        title: "Cardiology follow-up",
        provider_id: "p1",
      });
      expect(new Date(body.scheduled_at).getTime()).toBeGreaterThan(Date.now());
    });
  });

  it("marks an appointment completed", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/members/m1/appointments/a1"))
          return json(200, appointment({ status: "completed" }));
        if (url.endsWith("/members/m1/appointments"))
          return json(200, [appointment({})]);
        void init;
        return json(200, []);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    renderSection();

    await userEvent.click(
      await screen.findByRole("button", {
        name: "Mark Cardiology follow-up completed",
      }),
    );
    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(
        ([url, init]) =>
          String(url).endsWith("/appointments/a1") &&
          (init as RequestInit | undefined)?.method === "PATCH",
      );
      expect(patch).toBeDefined();
      expect(JSON.parse(String((patch![1] as RequestInit).body))).toEqual({
        status: "completed",
      });
    });
  });
});
