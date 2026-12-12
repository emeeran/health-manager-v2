import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { SWRConfig, mutate } from "swr";
import { ErrorBanner } from "./components/error-banner";
import { ConfirmProvider } from "./components/shared/confirm-dialog";
import {
  apiRequest,
  ApiError,
  isServerError,
  onSuccessfulWrite,
} from "./lib/api-client";
import { pushApiError } from "./lib/api-errors";
import { router } from "./router";
import "./globals.css";

// After any successful write, revalidate every cached read except the
// session ones. Screens share data across many SWR keys (the dashboard,
// upcoming appointments, provider pickers, per-member lists…), and listing
// each dependency at every mutation site kept missing some, leaving stale
// screens. Mounted hooks refetch now; unmounted keys lose their dedupe
// window and refetch on next mount. Single-arg mutate = revalidate only.
const SESSION_KEYS = new Set(["/auth/me", "/auth/registration"]);
onSuccessfulWrite(() => {
  void mutate((key) => !(typeof key === "string" && SESSION_KEYS.has(key)));
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SWRConfig
      value={{
        fetcher: (key) => apiRequest(String(key)),
        shouldRetryOnError: false,
        onError: (error: unknown) => {
          // Only surface 5xx / network failures globally for now; auth and
          // validation errors are handled locally by the pages that cause them.
          if (isServerError(error)) {
            pushApiError(
              error instanceof ApiError && error.status === 0
                ? "Network error — could not reach the server."
                : "Server error — please try again later.",
            );
          } else {
            console.error(error);
          }
        },
      }}
    >
      <ConfirmProvider>
        <RouterProvider router={router} />
      </ConfirmProvider>
    </SWRConfig>
    <ErrorBanner />
  </StrictMode>,
);
