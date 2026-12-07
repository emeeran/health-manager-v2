import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HouseholdSection } from "../household-section";

interface MockResponseInit {
  status: number;
  body?: unknown;
}

function mockJsonResponse({ status, body }: MockResponseInit) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  };
}

function makeFetchMock(
  handler: (url: string, init?: RequestInit) => MockResponseInit,
) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    mockJsonResponse(handler(String(input), init)),
  );
}

function renderSection() {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <HouseholdSection />
    </SWRConfig>,
  );
}

const ADMIN = {
  id: "h1",
  name: "Test Household",
  my_role: "admin",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("HouseholdSection", () => {
  it("renames the household", async () => {
    const fetchMock = makeFetchMock((url, init) => {
      if (url.endsWith("/household") && init?.method === "PATCH")
        return { status: 200, body: { ...ADMIN, name: "Home" } };
      if (url.endsWith("/household")) return { status: 200, body: ADMIN };
      return { status: 200, body: {} };
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSection();

    const input = await screen.findByPlaceholderText("Test Household");
    await userEvent.type(input, "Home");
    await userEvent.click(screen.getByRole("button", { name: /rename/i }));

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).endsWith("/household") && init?.method === "PATCH",
        ),
      ).toBe(true),
    );
  });
});
