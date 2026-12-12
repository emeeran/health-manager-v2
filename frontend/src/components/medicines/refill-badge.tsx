import { cn } from "../../lib/utils";
import { REFILL_WARN_DAYS, refillLabel } from "../../lib/types/medication";

/** Supply status pill: amber within the alert window, red once run out. */
export function RefillBadge({
  daysRemaining,
}: {
  daysRemaining: number | null;
}) {
  if (daysRemaining === null || daysRemaining > REFILL_WARN_DAYS) return null;
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 font-medium",
        daysRemaining <= 0
          ? "bg-danger/10 text-danger"
          : "bg-amber-500/15 text-amber-700 dark:text-amber-400",
      )}
    >
      {refillLabel(daysRemaining)}
    </span>
  );
}
