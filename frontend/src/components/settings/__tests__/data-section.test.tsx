import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../../lib/i18n";
import { DataSection } from "../data-section";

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

function makeFetchMock(handler: (url: string) => MockResponseInit) {
  return vi.fn(async (input: RequestInfo | URL) =>
    mockJsonResponse(handler(String(input))),
  );
}

function renderSection() {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <I18nProvider>
        <DataSection />
      </I18nProvider>
    </SWRConfig>,
  );
}

const HEALTHY = {
  ok: true,
  engine: "sqlite",
  integrity_check: ["ok"],
  orphans: [],
  orphan_count: 0,
  attachment_check: {
    checked: 12,
    missing: 0,
    missing_paths: [],
    sample_limit: 25,
  },
  duration_ms: 7,
  notes: [],
};

const PROBLEMS = {
  ok: true,
  engine: "sqlite",
  integrity_check: ["ok"],
  orphans: [
    {
      table: "vitals",
      column: "member_id",
      references: "family_members",
      count: 3,
    },
  ],
  orphan_count: 3,
  attachment_check: {
    checked: 12,
    missing: 2,
    missing_paths: ["a", "b"],
    sample_limit: 25,
  },
  duration_ms: 9,
  notes: ["2 sampled attachment file(s) are missing from storage."],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("DataSection", () => {
  it("renders a healthy integrity report", async () => {
    vi.stubGlobal(
      "fetch",
      makeFetchMock((url) =>
        url.endsWith("/database/integrity")
          ? { status: 200, body: HEALTHY }
          : url.endsWith("/auth/me")
            ? { status: 200, body: { id: "u1", username: "me", role: "admin" } }
            : url.endsWith("/backup/list")
              ? { status: 200, body: [] }
              : { status: 200, body: {} },
      ),
    );

    renderSection();

    expect(screen.getByRole("region", { name: "Data" })).toBeInTheDocument();
    await screen.findByText("Database is healthy");
    expect(
      screen.getByText("No orphaned references found."),
    ).toBeInTheDocument();
    expect(screen.getByText("sqlite")).toBeInTheDocument();
    expect(
      await screen.findByRole("region", { name: /backup & restore/i }),
    ).toBeInTheDocument();
  });

  it("hides backup & restore from non-admin accounts", async () => {
    vi.stubGlobal(
      "fetch",
      makeFetchMock((url) =>
        url.endsWith("/database/integrity")
          ? { status: 200, body: HEALTHY }
          : url.endsWith("/auth/me")
            ? { status: 200, body: { id: "u2", username: "kid", role: "user" } }
            : { status: 200, body: [] },
      ),
    );

    renderSection();

    await screen.findByText("Database is healthy");
    expect(
      screen.queryByRole("region", { name: /backup & restore/i }),
    ).not.toBeInTheDocument();
  });

  it("flags integrity problems with orphan counts", async () => {
    vi.stubGlobal(
      "fetch",
      makeFetchMock((url) =>
        url.endsWith("/database/integrity")
          ? { status: 200, body: PROBLEMS }
          : url.endsWith("/backup/list")
            ? { status: 200, body: [] }
            : { status: 200, body: {} },
      ),
    );

    renderSection();

    await screen.findByText("Integrity problems detected");
    expect(screen.getAllByText("3").length).toBeGreaterThan(0); // orphan total + row
    expect(screen.getByText("vitals")).toBeInTheDocument();
    expect(screen.getByText(/member_id → family_members/)).toBeInTheDocument();
    expect(screen.getByText(/missing from storage/)).toBeInTheDocument();
  });

  it("shows an alert when the integrity request fails", async () => {
    vi.stubGlobal(
      "fetch",
      makeFetchMock((url) =>
        url.endsWith("/database/integrity")
          ? { status: 500, body: { detail: "boom" } }
          : url.endsWith("/backup/list")
            ? { status: 200, body: [] }
            : { status: 200, body: {} },
      ),
    );

    renderSection();

    await screen.findByText("Could not load the integrity report.");
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  describe("orphan repair", () => {
    function setup(role: string, integrity: unknown) {
      const fetchMock = makeFetchMock((url) =>
        url.endsWith("/database/integrity")
          ? { status: 200, body: integrity }
          : url.endsWith("/database/repair-orphans")
            ? {
                status: 200,
                body: {
                  deleted: { vital_measurements: 3 },
                  nulled: {},
                  files_removed: 1,
                  total: 3,
                },
              }
            : url.endsWith("/auth/me")
              ? { status: 200, body: { id: "u1", username: "me", role } }
              : { status: 200, body: [] },
      );
      vi.stubGlobal("fetch", fetchMock);
      return fetchMock;
    }

    it("offers Repair to an admin when orphans exist and calls the API", async () => {
      const fetchMock = setup("admin", PROBLEMS);
      vi.spyOn(window, "confirm").mockReturnValue(true);
      renderSection();

      fireEvent.click(
        await screen.findByRole("button", { name: /repair orphaned data/i }),
      );

      await screen.findByText(/Repair finished: 3 row\(s\) fixed/);
      const urls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(urls.some((u) => u.endsWith("/database/repair-orphans"))).toBe(
        true,
      );
      // integrity re-run after the repair
      await waitFor(() =>
        expect(
          urls.filter((u) => u.endsWith("/database/integrity")).length,
        ).toBeGreaterThan(0),
      );
    });

    it("does not call the API when the confirmation is declined", async () => {
      const fetchMock = setup("admin", PROBLEMS);
      vi.spyOn(window, "confirm").mockReturnValue(false);
      renderSection();

      fireEvent.click(
        await screen.findByRole("button", { name: /repair orphaned data/i }),
      );

      expect(
        fetchMock.mock.calls.some((c) =>
          String(c[0]).endsWith("/database/repair-orphans"),
        ),
      ).toBe(false);
    });

    it("hides Repair when there are no orphans", async () => {
      setup("admin", HEALTHY);
      renderSection();
      await screen.findByText("Database is healthy");
      expect(
        screen.queryByRole("button", { name: /repair orphaned data/i }),
      ).not.toBeInTheDocument();
    });

    it("hides Repair from non-admin accounts", async () => {
      setup("user", PROBLEMS);
      renderSection();
      await screen.findByText("Integrity problems detected");
      expect(
        screen.queryByRole("button", { name: /repair orphaned data/i }),
      ).not.toBeInTheDocument();
    });
  });
});
