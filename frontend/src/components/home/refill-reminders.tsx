import { Pill } from "lucide-react";
import { Link } from "react-router-dom";
import { RefillBadge } from "../medicines/refill-badge";
import type { RefillReminder } from "../../lib/types/dashboard";

/** Medicines running out soon across the household; hidden when none. */
export function RefillReminders({
  reminders,
}: {
  reminders: RefillReminder[];
}) {
  if (reminders.length === 0) return null;
  return (
    <section
      aria-label="Refills due"
      className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-sm"
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Pill className="size-4 text-primary" aria-hidden />
        Refills due
      </h2>
      <ul className="divide-y divide-border">
        {reminders.map((r) => (
          <li
            key={`${r.member_id}-${r.medicine}`}
            className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
          >
            <Link
              to={`/members/${r.member_id}`}
              className="text-sm font-medium hover:text-primary"
            >
              {r.medicine}
              <span className="font-normal text-muted-foreground">
                {" "}
                · {r.member_name}
              </span>
            </Link>
            <span className="text-xs">
              <RefillBadge daysRemaining={r.days_remaining} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
