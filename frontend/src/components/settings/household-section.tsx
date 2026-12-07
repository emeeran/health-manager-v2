import { Check, Home, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { getHousehold, renameHousehold } from "../../lib/api/household";
import { INPUT_CLASS, errorMessage } from "../../lib/utils";

/** Household settings: the household name. */
export function HouseholdSection() {
  return (
    <section
      aria-label="Household"
      className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-sm"
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Home className="size-4 text-primary" aria-hidden />
        Household
      </h2>
      <NameCard />
    </section>
  );
}

function NameCard() {
  const { data: household, mutate } = useSWR("/household", getHousehold);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  if (!household) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await renameHousehold({ name });
      await mutate();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(errorMessage(err, "Rename failed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex items-end gap-2">
      <label className="flex-1 space-y-1.5 text-sm font-medium">
        Household name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={household.name}
          className={INPUT_CLASS}
        />
      </label>
      <button
        type="submit"
        disabled={busy || !name.trim()}
        className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        {busy ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : saved ? (
          <Check className="size-4" aria-hidden />
        ) : null}
        Rename
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
