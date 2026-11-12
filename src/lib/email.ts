import "server-only";

import { Resend } from "resend";

import { adminDetailHref } from "@/lib/adminDetails";
import type { DailyPlanLine, DailyPlanSummary, WeekSummary, WeekTask } from "@/lib/dailyPlanEmail";
import { formatDay } from "@/lib/documentDays";
import { founderFeedbackRecipients } from "@/lib/feedback";

let resendClient: Resend | null = null;

function getResend() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;

  resendClient ??= new Resend(apiKey);
  return resendClient;
}

function appUrl(path: string) {
  const configuredUrl =
    process.env.AUTH_URL ??
    process.env.NEXTAUTH_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "http://localhost:3000");

  return new URL(path, configuredUrl).toString();
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>'"]/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&#39;",
        '"': "&quot;",
      })[character]!,
  );
}

async function sendEmail({
  to,
  subject,
  text,
  html,
  previewUrl,
  idempotencyKey,
  from,
  replyTo,
}: {
  to: string | string[];
  subject: string;
  text: string;
  html: string;
  previewUrl: string;
  idempotencyKey?: string;
  /** Defaults to the account sender (AUTH_EMAIL_FROM). */
  from?: string;
  replyTo?: string;
}) {
  const resend = getResend();

  if (!resend) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("RESEND_API_KEY is not configured.");
    }

    console.info(`[email preview] ${subject}: ${previewUrl}`);
    return;
  }

  const { data, error } = await resend.emails.send(
    {
      from: from ?? process.env.AUTH_EMAIL_FROM ?? "Thido <auth@thido.ai>",
      to,
      subject,
      text,
      html,
      ...(replyTo ? { replyTo } : {}),
    },
    idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : undefined,
  );

  if (error) throw new Error(`Email delivery failed: ${error.message}`);
  return data?.id;
}

export async function sendWaitlistConfirmationEmail(email: string) {
  const url = appUrl("/login");
  await sendEmail({
    to: email,
    subject: "You’re on the Thido beta waitlist",
    text: `You’re on the Thido beta waitlist. We’ll email you as soon as your account is approved.\n\nThido: ${url}`,
    html: emailShell(
      "You’re on the waitlist",
      "The first 100 automatic beta places are full. We’ll email you as soon as the founding team reviews your request.",
      "Visit Thido",
      url,
    ),
    previewUrl: url,
    idempotencyKey: `waitlist-confirmation-${email.toLowerCase()}`,
  });
}

export async function sendWaitlistApprovedEmail({
  email,
  verificationToken,
}: {
  email: string;
  verificationToken?: string;
}) {
  const url = verificationToken
    ? appUrl(`/verify-email?token=${encodeURIComponent(verificationToken)}&callbackUrl=%2Fdashboard`)
    : appUrl("/login");
  await sendEmail({
    to: email,
    subject: "Your Thido beta account is approved",
    text: `Your Thido beta account has been approved. Continue here: ${url}`,
    html: emailShell(
      "You’re approved",
      verificationToken
        ? "Your beta account is ready. Verify your email to finish signing in."
        : "Your beta account is ready. Continue with Google using this email address.",
      verificationToken ? "Verify and continue" : "Sign in with Google",
      url,
    ),
    previewUrl: url,
    idempotencyKey: `waitlist-approved-${email.toLowerCase()}`,
  });
}

export async function sendWaitlistRejectedEmail(email: string) {
  const url = appUrl("/");
  await sendEmail({
    to: email,
    subject: "An update on your Thido beta request",
    text: `We’re unable to offer you a Thido beta place right now. You can still follow Thido here: ${url}`,
    html: emailShell(
      "Your beta request",
      "We’re unable to offer you a beta place right now. Thank you for your interest in Thido.",
      "Visit Thido",
      url,
    ),
    previewUrl: url,
    idempotencyKey: `waitlist-rejected-${email.toLowerCase()}`,
  });
}

export async function sendFounderFeedbackNotification({
  recipients,
  threadId,
  messageId,
  senderName,
  senderEmail,
  category,
  body,
  currentPath,
}: {
  recipients: string[];
  threadId: string;
  messageId: string;
  senderName: string;
  senderEmail: string;
  category: string;
  body: string;
  currentPath: string | null;
}) {
  if (recipients.length === 0) {
    throw new Error("Founder feedback notification recipients are not configured.");
  }

  const url = appUrl(`/admin/feedback/${encodeURIComponent(threadId)}`);
  const context = currentPath ? `\nPage: ${currentPath}` : "";
  const safeContext = currentPath
    ? `<span style="display:block;margin:16px 0 0;color:#646963;font-size:13px">Page: ${escapeHtml(currentPath)}</span>`
    : "";

  await sendEmail({
    to: recipients,
    subject: `${senderName} sent a message in Thido`,
    text:
      `${senderName} (${senderEmail}) sent a ${category.toLowerCase()} message:\n\n` +
      `${body}${context}\n\nOpen the conversation: ${url}`,
    html: emailShell(
      `${senderName} sent a message`,
      `<span style="display:block;white-space:pre-wrap">${escapeHtml(body)}</span>${safeContext}`,
      "Reply in Thido",
      url,
    ),
    previewUrl: url,
    idempotencyKey: `founder-feedback-${messageId}`,
  });
}

export async function sendFounderReplyEmail({
  email,
  messageId,
  body,
}: {
  email: string;
  messageId: string;
  body: string;
}) {
  const url = appUrl("/feedback");
  await sendEmail({
    to: email,
    subject: "The Thido founding team replied",
    text: `The Thido founding team replied:\n\n${body}\n\nContinue the conversation: ${url}`,
    html: emailShell(
      "The founding team replied",
      `<span style="display:block;white-space:pre-wrap">${escapeHtml(body)}</span>`,
      "Continue conversation",
      url,
    ),
    previewUrl: url,
    idempotencyKey: `founder-reply-${messageId}`,
  });
}

export async function sendAdminNewSignupNotification({
  name,
  email,
  betaSeat,
}: {
  name: string | null;
  email: string;
  betaSeat: number | null;
}) {
  const recipients = founderFeedbackRecipients();
  if (recipients.length === 0) return;

  const label = name?.trim() || email;
  const seatLabel = betaSeat ? ` (seat #${betaSeat})` : "";
  const url = appUrl(adminDetailHref("users"));

  await sendEmail({
    to: recipients,
    subject: `New Thido signup: ${label}`,
    text: `${label} (${email}) just signed up for Thido${seatLabel}.\n\nView users: ${url}`,
    html: emailShell(
      "New signup",
      `<strong>${escapeHtml(label)}</strong> (${escapeHtml(email)}) just signed up for Thido${escapeHtml(seatLabel)}.`,
      "View users",
      url,
    ),
    previewUrl: url,
    idempotencyKey: `admin-new-signup-${email.toLowerCase()}`,
  });
}

function emailShell(
  title: string,
  body: string,
  action: string,
  url: string,
  { blockBody = false, footer = "If you did not request this, you can ignore this email." }: { blockBody?: boolean; footer?: string } = {},
) {
  const bodyTag = blockBody ? "div" : "p";
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#eef2f5;color:#18232b;font-family:Inter,Arial,sans-serif">
    <div style="max-width:560px;margin:0 auto;padding:48px 24px">
      <p style="margin:0 0 28px;font-size:26px;font-weight:700;letter-spacing:-0.5px">thido</p>
      <div style="border:1px solid #d5dee5;border-radius:14px;background:#fff;padding:32px">
        <h1 style="margin:0 0 16px;font-size:26px;font-weight:600;letter-spacing:-0.3px">${escapeHtml(title)}</h1>
        <${bodyTag} style="margin:0 0 28px;color:#55636e;font-size:15px;line-height:1.6">${body}</${bodyTag}>
        <a href="${escapeHtml(url)}" style="display:inline-block;border-radius:10px;background:#245e80;color:#fff;padding:12px 18px;text-decoration:none;font-size:14px;font-weight:600">${escapeHtml(action)}</a>
      </div>
      <p style="margin:20px 0 0;color:#66737d;font-size:12px;line-height:1.5">${footer}</p>
    </div>
  </body>
</html>`;
}

export async function sendVerificationEmail(
  email: string,
  token: string,
  callbackUrl = "/",
) {
  const verificationUrl = new URL(appUrl("/verify-email"));
  verificationUrl.searchParams.set("token", token);
  verificationUrl.searchParams.set("callbackUrl", callbackUrl);
  const url = verificationUrl.toString();
  await sendEmail({
    to: email,
    subject: "Verify your Thido email",
    text: `Verify your Thido email by opening this link: ${url}\n\nThis link expires in 24 hours.`,
    html: emailShell(
      "Verify your email",
      "Confirm this address to finish creating your account. This link expires in 24 hours.",
      "Verify email",
      url,
    ),
    previewUrl: url,
  });
}

export async function sendPasswordChangedEmail(email: string) {
  const url = appUrl("/settings");
  await sendEmail({
    to: email,
    subject: "Your Thido password was changed",
    text:
      `Your Thido account password was just changed. If you made this change, ` +
      `no action is needed.\n\nIf you did not request this, reset your password ` +
      `again immediately and review your account: ${url}`,
    html: emailShell(
      "Your password was changed",
      "Your Thido account password was just changed. If this wasn't you, reset your password again immediately and review your account.",
      "Review account",
      url,
    ),
    previewUrl: url,
  });
}

export async function sendSignInMethodAddedEmail(
  email: string,
  method: "Google" | "Email and password",
) {
  const url = appUrl("/settings");
  await sendEmail({
    to: email,
    subject: `${method} sign-in was added to your Thido account`,
    text:
      `${method} sign-in was just connected to your Thido account. If you made ` +
      `this change, no action is needed.\n\nIf you did not request this, review ` +
      `your account now: ${url}`,
    html: emailShell(
      "A new sign-in method was added",
      `${escapeHtml(method)} sign-in was just connected to your Thido account. If this wasn't you, review your account now.`,
      "Review account",
      url,
    ),
    previewUrl: url,
  });
}

export async function sendSubscriptionCancelScheduledEmail({
  email,
  subscriptionId,
  accessEndsAt,
}: {
  email: string;
  subscriptionId: string;
  accessEndsAt: Date;
}) {
  const url = appUrl("/billing");
  const dateLabel = new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(
    accessEndsAt,
  );
  await sendEmail({
    to: email,
    subject: "Your Thido Pro subscription is set to cancel",
    text:
      `Your Thido Pro subscription is scheduled to cancel. You won't be charged ` +
      `again, and you'll keep Pro access until ${dateLabel}. After that your ` +
      `account moves to the Free plan.\n\nChanged your mind? You can resume ` +
      `anytime before then: ${url}`,
    html: emailShell(
      "Your subscription is set to cancel",
      `You won't be charged again. You'll keep Pro access until <strong>${escapeHtml(dateLabel)}</strong>, then your account moves to the Free plan. Changed your mind? You can resume anytime before then.`,
      "Manage billing",
      url,
    ),
    previewUrl: url,
    idempotencyKey: `subscription-cancel-scheduled-${subscriptionId}`,
  });
}

export async function sendSubscriptionEndedEmail({
  email,
  subscriptionId,
}: {
  email: string;
  subscriptionId: string;
}) {
  const url = appUrl("/billing");
  await sendEmail({
    to: email,
    subject: "Your Thido Pro plan has ended",
    text:
      `Your Thido Pro subscription has ended and your account is now on the ` +
      `Free plan. Your morning email keeps coming every day, with coach notes ` +
      `on Mondays.\n\nYou can resubscribe ` +
      `anytime: ${url}`,
    html: emailShell(
      "Your Pro plan has ended",
      "Your Thido Pro subscription has ended and your account is now on the Free plan. Your morning email keeps coming every day, with coach notes on Mondays. You can resubscribe anytime.",
      "View plans",
      url,
    ),
    previewUrl: url,
    idempotencyKey: `subscription-ended-${subscriptionId}`,
  });
}

export async function sendPasswordResetEmail(email: string, token: string) {
  const url = appUrl(`/reset-password?token=${encodeURIComponent(token)}`);
  await sendEmail({
    to: email,
    subject: "Reset your Thido password",
    text: `Reset your Thido password by opening this link: ${url}\n\nThis link expires in one hour.`,
    html: emailShell(
      "Reset your password",
      "Choose a new password for your account. This link expires in one hour and can only be used once.",
      "Reset password",
      url,
    ),
    previewUrl: url,
  });
}

export async function sendActivationNudgeEmail({
  email,
  name,
}: {
  email: string;
  name: string | null;
}) {
  const url = appUrl("/");
  const greeting = name?.trim() ? `Hi ${name.trim()},` : "Hi,";
  await sendEmail({
    to: email,
    subject: "Haven't had a chance to try Thido yet?",
    text:
      `${greeting}\n\nYou signed up for Thido but haven't opened it yet. ` +
      `Open your plan and write one task under today. From tomorrow, Thido ` +
      `emails you each morning with your plan and notes on what to do next.` +
      `\n\nTry it: ${url}`,
    html: emailShell(
      "Haven't had a chance to try Thido yet?",
      `${escapeHtml(greeting)} You signed up for Thido but haven't opened it yet. Open your plan and write one task under today. From tomorrow, Thido emails you each morning with your plan and notes on what to do next.`,
      "Plan your day",
      url,
    ),
    previewUrl: url,
    idempotencyKey: `activation-nudge-${email.toLowerCase()}`,
  });
}

function dailyLineText(line: DailyPlanLine) {
  const mark = line.checked === null ? "-" : line.checked ? "[x]" : "[ ]";
  return `${"  ".repeat(line.depth)}${mark} ${line.text}`;
}

function dailyLinesHtml(lines: DailyPlanLine[]) {
  const items = lines
    .map((line) => {
      const mark = line.checked === null ? "&bull;" : line.checked ? "&#10003;" : "&#9744;";
      const style = line.checked ? "color:#66737d;text-decoration:line-through" : "color:#18232b";
      return `<li style="margin:0 0 6px;padding-left:${line.depth * 20}px;list-style:none;${style}"><span style="display:inline-block;width:20px;color:#245e80">${mark}</span>${escapeHtml(line.text)}</li>`;
    })
    .join("");
  return `<ul style="margin:0 0 20px;padding:0">${items}</ul>`;
}

function pointsHtml(points: string[]) {
  const items = points
    .map((point) => `<li style="margin:0 0 8px;color:#18232b">${escapeHtml(point)}</li>`)
    .join("");
  return `<ul style="margin:0 0 20px;padding-left:20px">${items}</ul>`;
}

/** Most tasks a weekly list shows before "and N more". */
const WEEK_LIST_LIMIT = 15;

function shortWeekday(day: string) {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}

function weekTasksHtml(tasks: WeekTask[], done: boolean) {
  const shown = tasks.slice(0, WEEK_LIST_LIMIT);
  const more = tasks.length - shown.length;
  const mark = done ? "&#10003;" : "&#9744;";
  const style = done ? "color:#66737d;text-decoration:line-through" : "color:#18232b";
  const items = shown
    .map((task) => `<li style="margin:0 0 6px;list-style:none;${style}"><span style="display:inline-block;width:20px;color:#245e80;text-decoration:none">${mark}</span>${escapeHtml(task.text)} <span style="color:#66737d;text-decoration:none">&middot; ${shortWeekday(task.day)}</span></li>`)
    .join("");
  const moreItem = more > 0 ? `<li style="margin:0 0 6px;list-style:none;color:#66737d">and ${more} more</li>` : "";
  return `<ul style="margin:0 0 20px;padding:0">${items}${moreItem}</ul>`;
}

function weekTasksText(tasks: WeekTask[], done: boolean) {
  const shown = tasks.slice(0, WEEK_LIST_LIMIT);
  const more = tasks.length - shown.length;
  return (
    shown.map((task) => `${done ? "[x]" : "[ ]"} ${task.text} (${shortWeekday(task.day)})`).join("\n") +
    (more > 0 ? `\nand ${more} more` : "")
  );
}

/**
 * Morning email: today's plan, what was ticked off yesterday and, when the AI
 * call worked, Thido's notes on both and suggestions for what's next.
 */
export async function sendDailyPlanEmail({
  email,
  userId,
  day,
  summary,
  insights,
  week,
  replyTo,
}: {
  email: string;
  userId: string;
  day: string;
  summary: DailyPlanSummary;
  insights?: { feedback: string[]; suggestions: string[] } | null;
  /** Sunday's weekly review: the past seven days, with notes when the AI call worked. */
  week?: { summary: WeekSummary; notes: { review: string[]; nextWeek: string[] } | null } | null;
  /** The personal address replies go to; replies add tasks to the plan. */
  replyTo?: string | null;
}) {
  const url = appUrl("/plan");
  const settingsUrl = appUrl("/settings");
  const heading = (text: string) =>
    `<h2 style="margin:0 0 10px;color:#18232b;font-size:15px;font-weight:600">${text}</h2>`;
  const empty = (text: string) => `<p style="margin:0 0 20px">${text}</p>`;
  const todayHtml = summary.today.length
    ? dailyLinesHtml(summary.today)
    : empty("Nothing planned yet.");
  const doneHtml = summary.doneYesterday.length
    ? dailyLinesHtml(summary.doneYesterday)
    : empty("Nothing checked off.");
  const feedback = insights?.feedback ?? [];
  const suggestions = insights?.suggestions ?? [];
  const insightsHtml =
    (feedback.length ? `${heading("Thido&rsquo;s take")}${pointsHtml(feedback)}` : "") +
    (suggestions.length ? `${heading("Ideas for the days ahead")}${pointsHtml(suggestions)}` : "");
  const insightsText =
    (feedback.length ? `\n\nThido's take:\n${feedback.map((point) => `- ${point}`).join("\n")}` : "") +
    (suggestions.length ? `\n\nIdeas for the days ahead:\n${suggestions.map((point) => `- ${point}`).join("\n")}` : "");
  const weekRange = week ? `${formatDay(week.summary.from)} to ${formatDay(week.summary.to)}` : "";
  const review = week?.notes?.review ?? [];
  const nextWeek = week?.notes?.nextWeek ?? [];
  const finished = week
    ? `You finished ${week.summary.done.length} task${week.summary.done.length === 1 ? "" : "s"}` +
      (week.summary.open.length ? ` and left ${week.summary.open.length} open.` : ".")
    : "";
  const weekHtml = week
    ? `<h2 style="margin:8px 0 4px;color:#18232b;font-size:17px;font-weight:600">Your week</h2>` +
      `<p style="margin:0 0 16px;color:#66737d">${escapeHtml(weekRange)}. ${escapeHtml(finished)}</p>` +
      (week.summary.done.length ? `${heading("Done")}${weekTasksHtml(week.summary.done, true)}` : "") +
      (week.summary.open.length ? `${heading("Still open")}${weekTasksHtml(week.summary.open, false)}` : "") +
      (review.length ? `${heading("Thido&rsquo;s review")}${pointsHtml(review)}` : "") +
      (nextWeek.length ? `${heading("Ideas for next week")}${pointsHtml(nextWeek)}` : "")
    : "";
  const weekText = week
    ? `\n\nYour week, ${weekRange}. ${finished}` +
      (week.summary.done.length ? `\n\nDone:\n${weekTasksText(week.summary.done, true)}` : "") +
      (week.summary.open.length ? `\n\nStill open:\n${weekTasksText(week.summary.open, false)}` : "") +
      (review.length ? `\n\nThido's review:\n${review.map((point) => `- ${point}`).join("\n")}` : "") +
      (nextWeek.length ? `\n\nIdeas for next week:\n${nextWeek.map((point) => `- ${point}`).join("\n")}` : "")
    : "";
  await sendEmail({
    to: email,
    subject: week ? `Your plan for ${formatDay(day)}, and your week` : `Your plan for ${formatDay(day)}`,
    text:
      `Today, ${formatDay(day)}:\n` +
      (summary.today.length ? summary.today.map(dailyLineText).join("\n") : "Nothing planned yet.") +
      `\n\nChecked off yesterday:\n` +
      (summary.doneYesterday.length ? summary.doneYesterday.map(dailyLineText).join("\n") : "Nothing checked off.") +
      insightsText +
      weekText +
      (replyTo ? `\n\nReply to add tasks, one per line, like "Dentist Thursday 3pm".` : "") +
      `\n\nOpen your plan: ${url}\n\nThido sends this every morning. If you'd rather not get it, you can turn it off in Settings: ${settingsUrl}`,
    html: emailShell(
      formatDay(day),
      `${heading("Today")}${todayHtml}${heading("Checked off yesterday")}${doneHtml}${insightsHtml}${weekHtml}` +
        (replyTo
          ? `<p style="margin:8px 0 0;color:#55636e">Reply to add tasks, one per line, like &ldquo;Dentist Thursday 3pm&rdquo;.</p>`
          : ""),
      "Open your plan",
      url,
      {
        blockBody: true,
        footer: `Thido sends this every morning. If you&rsquo;d rather not get it, you can <a href="${escapeHtml(settingsUrl)}" style="color:#66737d">turn it off in Settings</a>.`,
      },
    ),
    previewUrl: url,
    idempotencyKey: `daily-plan-${userId}-${day}`,
    from: process.env.PLANNER_EMAIL_FROM ?? "Thido <planner@thido.ai>",
    replyTo: replyTo ?? undefined,
  });
}

/** Checks a Resend webhook's signature and returns its event; throws if it doesn't match. */
export function verifyResendWebhook(payload: string, headers: Headers, webhookSecret: string) {
  const resend = getResend();
  if (!resend) throw new Error("RESEND_API_KEY is not configured.");
  // Resend signs webhooks the Svix way.
  return resend.webhooks.verify({
    payload,
    headers: {
      id: headers.get("svix-id") ?? "",
      timestamp: headers.get("svix-timestamp") ?? "",
      signature: headers.get("svix-signature") ?? "",
    },
    webhookSecret,
  });
}

/** The text of an email received at the reply domain, or null if Resend has none. */
export async function receivedEmailText(emailId: string): Promise<string | null> {
  const resend = getResend();
  if (!resend) return null;
  const { data, error } = await resend.emails.receiving.get(emailId);
  if (error || !data) throw new Error(`Couldn't read the received email: ${error?.message ?? "no data"}`);
  if (data.text) return data.text;
  // Fall back to the HTML as plain lines when a mail app sent no text part.
  return data.html
    ? data.html
        .replace(/<blockquote[\s\S]*$/i, "")
        .replace(/<(br|\/p|\/div|\/li)[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
    : null;
}

/** Tells someone what their reply added to the plan, or why it added nothing. */
export async function sendPlanReplyConfirmation({
  email,
  emailId,
  added,
  freePlanEnded,
}: {
  email: string;
  emailId: string;
  added: { date: string; text: string }[];
  freePlanEnded?: boolean;
}) {
  const url = appUrl(freePlanEnded ? "/billing" : "/plan");
  const lines = added.map((task) => `${task.text} (${formatDay(task.date)})`);
  const [subject, intro] = freePlanEnded
    ? ["Your free plan has ended", "Thido didn't add anything, because your free plan has ended. Upgrade to Pro to keep adding tasks by email."]
    : added.length
      ? [`Added ${added.length} task${added.length === 1 ? "" : "s"} to your plan`, "From your reply:"]
      : ["Nothing added to your plan", "Thido couldn't find a task in your reply. Write one task per line, like \"Dentist Thursday 3pm\"."];
  const items = added
    .map((task) => `<li style="margin:0 0 6px;color:#18232b">${escapeHtml(task.text)} <span style="color:#66737d">&middot; ${escapeHtml(formatDay(task.date))}</span></li>`)
    .join("");
  await sendEmail({
    to: email,
    subject,
    text: `${intro}${lines.length ? `\n${lines.map((line) => `- ${line}`).join("\n")}` : ""}\n\n${url}`,
    html: emailShell(
      subject,
      `${escapeHtml(intro)}${items ? `<ul style="margin:12px 0 0;padding-left:20px">${items}</ul>` : ""}`,
      freePlanEnded ? "View plans" : "Open your plan",
      url,
    ),
    previewUrl: url,
    idempotencyKey: `plan-reply-${emailId}`,
    from: process.env.PLANNER_EMAIL_FROM ?? "Thido <planner@thido.ai>",
  });
}
