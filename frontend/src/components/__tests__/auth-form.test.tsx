import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthForm } from "../auth-form";

function stubRegistration(open: boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ open }),
    })),
  );
}

function renderForm(mode: "login" | "register") {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <MemoryRouter>
        <AuthForm mode={mode} onSubmit={vi.fn()} />
      </MemoryRouter>
    </SWRConfig>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("AuthForm registration status", () => {
  it("offers Register on the login page while registration is open", async () => {
    stubRegistration(true);
    renderForm("login");
    expect(
      await screen.findByRole("link", { name: "Register" }),
    ).toBeInTheDocument();
  });

  it("hides Register once registration is closed", async () => {
    stubRegistration(false);
    renderForm("login");
    await vi.waitFor(() =>
      expect(
        screen.queryByRole("link", { name: "Register" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Username")).toBeInTheDocument();
  });

  it("explains instead of showing the form on a closed register page", async () => {
    stubRegistration(false);
    renderForm("register");
    expect(
      await screen.findByText(/Registration is closed/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
  });
});
