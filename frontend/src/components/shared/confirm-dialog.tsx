import { AlertTriangle } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Modal } from "./modal";

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" styles the confirm button for destructive actions. */
  tone?: "danger" | "default";
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

/** Fallback outside <ConfirmProvider> (isolated component tests). */
const nativeConfirm: Confirm = async ({ title, message }) =>
  window.confirm(
    typeof message === "string" ? `${title}\n\n${message}` : title,
  );

const ConfirmContext = createContext<Confirm>(nativeConfirm);

/**
 * `const confirm = useConfirm(); if (!(await confirm({...}))) return;`
 * — an accessible, styled replacement for window.confirm (which is
 * unstyled, untranslatable and blocks the page).
 */
export function useConfirm(): Confirm {
  return useContext(ConfirmContext);
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);

  const confirm = useCallback<Confirm>(
    (options) =>
      new Promise<boolean>((resolve) => {
        // A second request while one is open cancels the first.
        pendingRef.current?.resolve(false);
        const next = { ...options, resolve };
        pendingRef.current = next;
        setPending(next);
      }),
    [],
  );

  function settle(ok: boolean) {
    pendingRef.current?.resolve(ok);
    pendingRef.current = null;
    setPending(null);
  }

  const danger = (pending?.tone ?? "danger") === "danger";

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending && (
        <Modal
          label={pending.title}
          onClose={() => settle(false)}
          initialFocus="[data-confirm-cancel]"
          className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-lg"
        >
          <div className="flex gap-3">
            {danger && (
              <AlertTriangle
                className="mt-0.5 size-5 shrink-0 text-danger"
                aria-hidden
              />
            )}
            <div className="space-y-2">
              <h2 className="text-sm font-semibold">{pending.title}</h2>
              {pending.message && (
                <div className="text-sm text-muted-foreground">
                  {pending.message}
                </div>
              )}
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              data-confirm-cancel
              onClick={() => settle(false)}
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted"
            >
              {pending.cancelLabel ?? "Cancel"}
            </button>
            <button
              type="button"
              onClick={() => settle(true)}
              className={
                danger
                  ? "rounded-lg bg-danger px-4 py-2 text-sm font-medium text-white hover:opacity-90"
                  : "rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
              }
            >
              {pending.confirmLabel ?? "Confirm"}
            </button>
          </div>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}
