import "server-only";

import type Stripe from "stripe";

import { prisma } from "@/lib/prisma";
import { getStripe, isStripeConfigured } from "@/lib/stripe";

const PAID_SUBSCRIPTION_STATUSES = new Set([
  "active",
  "trialing",
  "past_due",
]);

export type BillingOffer = {
  priceId: string;
  label: string;
  interval: string;
};

export function hasPaidSubscription(status: string | null) {
  return !!status && PAID_SUBSCRIPTION_STATUSES.has(status);
}

/** Paid plans are on sale once the Pro price is configured. */
export function paidPlansLive() {
  return !!process.env.STRIPE_PRO_PRICE_ID?.trim();
}

/** How long the Free plan lasts before the plan turns read-only. */
export const FREE_PLAN_MONTHS = 3;

/**
 * The day paid plans went on sale (PAID_PLANS_LAUNCH_DATE, YYYY-MM-DD).
 * Null while they are not on sale, or the date is missing: Free never ends.
 */
export function paidPlansLaunchDate(): Date | null {
  const value = process.env.PAID_PLANS_LAUNCH_DATE?.trim();
  if (!paidPlansLive() || !value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) ? date : null;
}

/** Free lasts three months from sign-up, or from launch for people who joined in the beta. */
export function freePlanEndsAt(createdAt: Date, launch: Date) {
  const end = new Date(Math.max(createdAt.getTime(), launch.getTime()));
  const day = end.getUTCDate();
  end.setUTCMonth(end.getUTCMonth() + FREE_PLAN_MONTHS);
  // Nov 30 plus three months is the end of February, not early March.
  if (end.getUTCDate() !== day) end.setUTCDate(0);
  return end;
}

export type PlanAccess =
  | { kind: "pro" }
  | { kind: "free"; endsAt: Date | null }
  | { kind: "ended"; endedAt: Date };

/** What someone can do: Pro, Free (until `endsAt`), or a Free plan that has ended. */
export function planAccess({
  subscriptionStatus,
  createdAt,
  now = new Date(),
  launch = paidPlansLaunchDate(),
}: {
  subscriptionStatus: string | null;
  createdAt: Date;
  now?: Date;
  launch?: Date | null;
}): PlanAccess {
  if (hasPaidSubscription(subscriptionStatus)) return { kind: "pro" };
  if (!launch) return { kind: "free", endsAt: null };
  const endsAt = freePlanEndsAt(createdAt, launch);
  return now < endsAt ? { kind: "free", endsAt } : { kind: "ended", endedAt: endsAt };
}

/** Plan access for a user by id; null if they don't exist. */
export async function planAccessForUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { stripeSubscriptionStatus: true, createdAt: true },
  });
  return user ? planAccess({ subscriptionStatus: user.stripeSubscriptionStatus, createdAt: user.createdAt }) : null;
}

export function stripeObjectId(
  value: string | { id: string } | null,
) {
  return typeof value === "string" ? value : value?.id ?? null;
}

export function subscriptionSnapshot(subscription: Stripe.Subscription) {
  const item = subscription.items.data[0];
  return {
    customerId: stripeObjectId(subscription.customer),
    subscriptionId: subscription.id,
    priceId: item?.price.id ?? null,
    status: subscription.status,
    currentPeriodEnd: item?.current_period_end
      ? new Date(item.current_period_end * 1000)
      : null,
    // `cancel_at_period_end` only covers the case where a cancellation was
    // scheduled *as* "cancel at period end." Canceling from the Stripe
    // Dashboard (and some API-driven cancellations) instead schedules it via
    // the general-purpose `cancel_at` timestamp, leaving `cancel_at_period_end`
    // `false` even though the subscription is genuinely scheduled to end.
    // `cancel_at` is non-null in both cases, so it is the reliable signal.
    cancelAtPeriodEnd:
      subscription.cancel_at_period_end || subscription.cancel_at !== null,
  };
}

export type SubscriptionLifecycleEmail =
  | { kind: "cancel-scheduled"; accessEndsAt: Date }
  | { kind: "ended" };

/**
 * Decides whether a subscription webhook just crossed one of the two
 * cancellation moments worth emailing about, by comparing the `User` row's
 * billing columns from before this write to the freshly computed snapshot.
 * Pure and side-effect free so the transition logic (easy to get subtly
 * wrong: an immediate cancellation should only fire "ended," not both) can
 * be unit tested without mocking Prisma or Resend.
 */
export function decideSubscriptionLifecycleEmail({
  before,
  after,
}: {
  before: { cancelAtPeriodEnd: boolean; status: string | null };
  after: {
    cancelAtPeriodEnd: boolean;
    status: string;
    currentPeriodEnd: Date | null;
  };
}): SubscriptionLifecycleEmail | null {
  const justEnded = before.status !== "canceled" && after.status === "canceled";
  if (justEnded) return { kind: "ended" };

  const justScheduledCancel =
    !before.cancelAtPeriodEnd &&
    after.cancelAtPeriodEnd &&
    after.status !== "canceled";
  if (justScheduledCancel && after.currentPeriodEnd) {
    return { kind: "cancel-scheduled", accessEndsAt: after.currentPeriodEnd };
  }

  return null;
}

const DOWNGRADE_NOTICE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Whether the billing page should tell the user their Pro plan just ended.
 * There's no dedicated "seen it" flag, so this is a time window rather than
 * a true one-time notice: true for two weeks after `currentPeriodEnd` has
 * passed on a now-canceled subscription, then quietly stops rather than
 * lingering forever. Takes `now` as a parameter (defaulting to the real
 * clock) instead of calling `Date.now()` itself so it stays a plain,
 * unit-testable function; `BillingPanel` calls this rather than reading the
 * clock directly, since React's purity rule for component render forbids
 * calling `Date.now()`/`new Date()` inline in a component body.
 */
export function wasRecentlyDowngraded({
  paid,
  subscriptionStatus,
  currentPeriodEnd,
  now = new Date(),
}: {
  paid: boolean;
  subscriptionStatus: string | null;
  currentPeriodEnd: Date | null;
  now?: Date;
}): boolean {
  if (paid || subscriptionStatus !== "canceled" || !currentPeriodEnd) {
    return false;
  }
  const sinceEnded = now.getTime() - currentPeriodEnd.getTime();
  return sinceEnded >= 0 && sinceEnded < DOWNGRADE_NOTICE_WINDOW_MS;
}

export async function getBillingOffer(): Promise<BillingOffer | null> {
  const priceId = process.env.STRIPE_PRO_PRICE_ID?.trim();
  if (!priceId || !isStripeConfigured()) return null;

  try {
    const price = await getStripe().prices.retrieve(priceId, {
      expand: ["product"],
    });
    if (!price.active || price.unit_amount === null || !price.recurring) {
      return null;
    }

    const product = price.product;
    const productName =
      typeof product === "object" && !product.deleted
        ? product.name
        : "Thido paid plan";
    const amount = new Intl.NumberFormat("en", {
      style: "currency",
      currency: price.currency.toUpperCase(),
    }).format(price.unit_amount / 100);

    return {
      priceId,
      label: `${productName}: ${amount}`,
      interval: price.recurring.interval,
    };
  } catch (error) {
    console.error("Unable to load the configured Stripe price", error);
    return null;
  }
}
