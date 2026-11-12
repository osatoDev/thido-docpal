import Link from "next/link";

/** Shown over a read-only plan once the Free plan's three months are over. */
export function FreePlanEndedNotice({ endedAt }: { endedAt: string }) {
  const date = new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(endedAt));
  return (
    <div className="print-hidden flex shrink-0 flex-wrap items-center justify-between gap-3 border border-[var(--warm)] bg-[var(--surface)] px-4 py-3 text-sm">
      <div role="status">
        <p className="font-semibold">Your free plan ended on {date}.</p>
        <p className="mt-1 text-xs text-[var(--muted)]">
          Your plan is safe and you can still read it. Upgrade to Pro to add and tick off tasks again and get your morning email back.
        </p>
      </div>
      <Link href="/billing" className="primary-button rounded-md px-3 py-2 text-xs font-semibold">
        Upgrade to Pro
      </Link>
    </div>
  );
}
