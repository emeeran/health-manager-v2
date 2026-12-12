import { lazy, Suspense, type ComponentType } from "react";
import { createBrowserRouter } from "react-router-dom";
import AppLayout from "./layouts/app-layout";

const Home = lazy(() => import("./pages/home"));
const DataHygiene = lazy(() => import("./pages/data-hygiene"));
const Members = lazy(() => import("./pages/members"));
const MemberDetail = lazy(() => import("./pages/member-detail"));
const ConditionDetail = lazy(() => import("./pages/condition-detail"));
const MemberEmergency = lazy(() => import("./pages/member-emergency"));
const Providers = lazy(() => import("./pages/providers"));
const RecordDetail = lazy(() => import("./pages/record-detail"));
const Medicines = lazy(() => import("./pages/medicines"));
const MedicineSchedule = lazy(() => import("./pages/medicine-schedule"));
const VisitSummary = lazy(() => import("./pages/visit-summary"));
const Login = lazy(() => import("./pages/login"));
const Register = lazy(() => import("./pages/register"));
const Settings = lazy(() => import("./pages/settings"));

function page(Component: ComponentType) {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-muted-foreground">Loading…</div>
      }
    >
      <Component />
    </Suspense>
  );
}

export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { path: "/", element: page(Home) },
      { path: "/members", element: page(Members) },
      { path: "/data-hygiene", element: page(DataHygiene) },
      { path: "/members/:memberId", element: page(MemberDetail) },
      { path: "/members/:memberId/emergency", element: page(MemberEmergency) },
      {
        path: "/members/:memberId/conditions/:conditionId",
        element: page(ConditionDetail),
      },
      {
        path: "/members/:memberId/records/:recordId",
        element: page(RecordDetail),
      },
      { path: "/providers", element: page(Providers) },
      { path: "/settings", element: page(Settings) },
      { path: "/medicines", element: page(Medicines) },
    ],
  },
  // Outside the app layout: printing must not pick up sidebar/header chrome.
  {
    path: "/members/:memberId/medicine-schedule",
    element: page(MedicineSchedule),
  },
  {
    path: "/members/:memberId/visit-summary",
    element: page(VisitSummary),
  },
  { path: "/login", element: page(Login) },
  { path: "/register", element: page(Register) },
]);
