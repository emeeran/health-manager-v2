import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { closeTopOverlay } from "../../../lib/esc-stack";
import { ConfirmProvider, useConfirm } from "../confirm-dialog";
import { Modal } from "../modal";

function Harness() {
  const confirm = useConfirm();
  const [result, setResult] = useState("none");
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          const ok = await confirm({
            title: "Delete Aspirin?",
            message: "This cannot be undone.",
            confirmLabel: "Delete",
          });
          setResult(String(ok));
        }}
      >
        Open
      </button>
      <output>{result}</output>
    </>
  );
}

/** The app-wide Esc handler (EscapeNavigation) closes the top overlay. */
function EscHandler() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeTopOverlay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}

function renderHarness() {
  render(
    <ConfirmProvider>
      <EscHandler />
      <Harness />
    </ConfirmProvider>,
  );
  return userEvent.setup();
}

describe("useConfirm", () => {
  it("resolves true on confirm and returns focus to the opener", async () => {
    const user = renderHarness();
    const opener = screen.getByRole("button", { name: "Open" });
    await user.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Delete Aspirin?" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByText("This cannot be undone.")).toBeInTheDocument();
    // Destructive: the safe choice has focus first.
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("status")).toHaveTextContent("true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("resolves false on cancel and on Escape", async () => {
    const user = renderHarness();
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("status")).toHaveTextContent("false");

    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("status")).toHaveTextContent("false");
  });
});

describe("Modal", () => {
  it("traps Tab inside the dialog and locks page scroll", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <>
        <button type="button">Outside</button>
        <Modal label="Edit thing" onClose={() => {}}>
          <input aria-label="Name" />
          <button type="button">Save</button>
        </Modal>
      </>,
    );
    expect(screen.getByLabelText("Name")).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");

    await user.tab();
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    await user.tab(); // wraps instead of escaping to "Outside"
    expect(screen.getByLabelText("Name")).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();

    unmount();
    expect(document.body.style.overflow).toBe("");
  });
});
