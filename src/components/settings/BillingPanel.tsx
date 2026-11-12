import {
  openBillingPortal,
  startSubscriptionCheckout,
} from "@/app/billing-actions";
import type { BillingOffer, PlanAccess } from "@/lib/billing";
import { hasPaidSubscription, wasRecentlyDowngraded } from "@/lib/billing";

const BILLING_MESSAGES: Record<string, string> = {
  success: "Your checkout completed. Stripe is confirming your subscription.",
  cancelled: "Checkout was cancelled. Your free beta access is unchanged.",
  unavailable:
    "Paid checkout is not available yet. Your free beta access is unchanged.",
  "already-subscribed":
    "You already have a subscription. Use the billing portal to manage it.",
};

export function BillingPanel({
  subscriptionStatus,
  currentPeriodEnd,
  cancelAtPeriodEnd,
  offer,
  notice,
  access,
  layout = "settings",
}: {
  subscriptionStatus: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  offer: BillingOffer | null;
  notice?: string;
  access: PlanAccess;
  /**
   * "settings" stacks it under the other Settings sections (top border, own
   * heading). "standalone" drops both because the page already provides an
   * <h1>.
   */
  layout?: "settings" | "standalone";
}) {
  const standalone = layout === "standalone";
  const paid = hasPaidSubscription(subscriptionStatus);
  const noticeMessage = notice ? BILLING_MESSAGES[notice] : null;
  const formatDate = (date: Date) => new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
  const freeEndLabel =
    access.kind === "ended"
      ? `Your free plan ended on ${formatDate(access.endedAt)}. Your plan is read-only until you upgrade.`
      : access.kind === "free" && access.endsAt
        ? `Free until ${formatDate(access.endsAt)}. After that your plan is read-only until you upgrade.`
        : null;
  const periodEndLabel = currentPeriodEnd
    ? new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(
        currentPeriodEnd,
      )
    : null;
  const recentlyDowngraded = wasRecentlyDowngraded({
    paid,
    subscriptionStatus,
    currentPeriodEnd,
  });

  return (
    <section
      className={
        standalone ? "" : "border-t border-[var(--border-strong)] pt-7"
      }
      aria-labelledby="billing-heading"
    >
      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(15rem,22rem)] sm:items-start sm:gap-10">
        <div>
          <h2
            id="billing-heading"
            className={standalone ? "sr-only" : "font-semibold"}
          >
            Plan and billing
          </h2>
          {noticeMessage && (
            <p className="mt-3 text-sm text-[var(--foreground)]" role="status">
              {noticeMessage}
            </p>
          )}
        </div>

        <div className="app-panel flex flex-col gap-3 rounded-xl p-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.12em] text-[var(--muted)] uppercase">
              Current plan
            </p>
            <p className="mt-1 font-semibold">
              {paid ? "Paid subscription" : "Free beta"}
            </p>
            {subscriptionStatus && (
              <p className="mt-1 text-xs capitalize text-[var(--muted)]">
                Subscription status: {subscriptionStatus.replaceAll("_", " ")}
              </p>
            )}
            {paid && periodEndLabel && (
              <p className="mt-1 text-xs text-[var(--muted)]">
                {cancelAtPeriodEnd ? "Access ends" : "Renews"} {periodEndLabel}
              </p>
            )}
          </div>

          {recentlyDowngraded && periodEndLabel && (
            <p className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--foreground)]">
              Your Pro plan ended on {periodEndLabel}. You&apos;re now on the
              Free plan.
            </p>
          )}

          {freeEndLabel ? (
            <p className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--foreground)]">
              {freeEndLabel}
            </p>
          ) : null}

          <p className="text-xs leading-5 text-[var(--muted)]">
            {paid
              ? "Coach notes in every morning email."
              : offer
                ? "Coach notes in Monday\u2019s email. Pro adds them to every morning."
                : "Your plan and coach notes arrive by email every morning."}
          </p>

          {paid ? (
            <div className="flex flex-col gap-2">
              {cancelAtPeriodEnd && periodEndLabel && (
                <p className="text-xs text-[var(--muted)]">
                  Changed your mind? You can resume your subscription anytime
                  before {periodEndLabel}.
                </p>
              )}
              <form action={openBillingPortal}>
                <button
                  type="submit"
                  className="secondary-button w-full rounded-md px-3 py-2.5 text-sm font-semibold"
                >
                  {cancelAtPeriodEnd
                    ? "Manage billing · Resume"
                    : "Manage billing"}
                </button>
              </form>
            </div>
          ) : offer ? (
            <form action={startSubscriptionCheckout}>
              <button
                type="submit"
                className="primary-button w-full rounded-md px-3 py-2.5 text-sm font-semibold"
              >
                Choose {offer.label}/{offer.interval}
              </button>
            </form>
          ) : (
            <p className="text-xs leading-5 text-[var(--muted)]">
              Paid plans are being prepared. Your beta place remains free.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
