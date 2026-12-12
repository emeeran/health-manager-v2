import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RestoreStatus } from "../../../lib/api/backup";
import { BackupSection } from "../backup-section";

function stub(restore: RestoreStatus) {
  const calls: { url: string; method: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method });
      if (method === "DELETE") {
        restore = { ...restore, pending: null };
        return { ok: true, status: 204, text: async () => "" };
      }
      const body = url.endsWith("/backup/restore-status")
        ? restore
        : url.endsWith("/backup/schedule")
          ? { schedule: "daily" }
          : url.endsWith("/backup/copy-status")
            ? { copy_dir: "/mnt/usb", last_copy_at: null }
            : [];
      return { ok: true, status: 200, text: async () => JSON.stringify(body) };
    }),
  );
  return calls;
}

function renderSection() {
  return render(
    <SWRConfig
      value={{
        provider: () => new Map(),
        fetcher: (url: string) =>
          fetch(`/api/v1${url}`).then(async (r) => JSON.parse(await r.text())),
      }}
    >
      <BackupSection />
    </SWRConfig>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("BackupSection restore status", () => {
  it("shows a queued restore and cancels it", async () => {
    const calls = stub({
      pending: "backup_20261201_000000.tar.gz.enc",
      last_result: null,
    });
    renderSection();
    expect(
      await screen.findByText(/is queued — restart the app/),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Cancel restore" }),
    );

    expect(await screen.findByText("Restore cancelled.")).toBeInTheDocument();
    expect(
      calls.some(
        (c) =>
          c.method === "DELETE" && c.url.endsWith("/backup/restore-request"),
      ),
    ).toBe(true);
    expect(screen.queryByText(/is queued/)).not.toBeInTheDocument();
  });

  it("surfaces a failed restore with its reason", async () => {
    stub({
      pending: null,
      last_result: {
        status: "failed",
        filename: "backup_20261201_000000.tar.gz.enc",
        at: "2026-12-01T09:00:00",
        error: "Backup was encrypted with a different key",
      },
    });
    renderSection();
    expect(
      await screen.findByText(/encrypted with a different key/),
    ).toBeInTheDocument();
  });
});
