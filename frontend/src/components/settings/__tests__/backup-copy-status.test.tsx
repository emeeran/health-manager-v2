import { render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BackupSection } from "../backup-section";

function stub(copyStatus: Record<string, string | null>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.endsWith("/backup/copy-status")
        ? copyStatus
        : url.endsWith("/backup/schedule")
          ? { schedule: "daily" }
          : [];
      return { ok: true, status: 200, text: async () => JSON.stringify(body) };
    }),
  );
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

const BASE = {
  copy_dir: "/mnt/usb/health",
  last_copy_at: null,
  last_copy_archive: null,
  last_copy_error: null,
  last_copy_error_at: null,
};

afterEach(() => vi.unstubAllGlobals());

describe("BackupSection copy status", () => {
  it("warns when backups are not copied anywhere", async () => {
    stub({ ...BASE, copy_dir: null });
    renderSection();
    expect(
      await screen.findByText(/Backups only exist on this machine/),
    ).toBeInTheDocument();
  });

  it("shows the copy target after a successful copy", async () => {
    stub({ ...BASE, last_copy_at: "2026-12-07T06:00:00Z" });
    renderSection();
    expect(
      await screen.findByText(/New backups are copied to/),
    ).toBeInTheDocument();
    expect(screen.getByText("/mnt/usb/health")).toBeInTheDocument();
  });

  it("alerts when the last copy failed", async () => {
    stub({
      ...BASE,
      last_copy_at: "2026-12-06T06:00:00Z",
      last_copy_error: "Backup copy folder not found: /mnt/usb/health",
      last_copy_error_at: "2026-12-07T06:00:00Z",
    });
    renderSection();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /last copy to .* failed/,
    );
  });
});
