import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { planAccess } from "@/lib/billing";
import { localDay } from "@/lib/dailyPlanEmail";
import { receivedEmailText, sendPlanReplyConfirmation, verifyResendWebhook } from "@/lib/email";
import { emailAddress, parseReply, planReplyToken } from "@/lib/planReply";
import { editPlanOnServer } from "@/lib/planServerEdit";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rateLimit";
import { reportServerError } from "@/lib/rollbar/server";
import { insertScheduledTasks, scheduledTaskText } from "@/lib/scheduleInsert";

export const runtime = "nodejs";

/** Replies one person can send in a day before Thido stops reading them. */
const REPLIES_PER_DAY = 30;

/**
 * Resend calls this when an email arrives at the reply domain
 * (PLAN_REPLY_DOMAIN). A reply to the morning email adds its lines to the
 * sender's plan as tasks, then Thido emails back what it added.
 */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  const domain = process.env.PLAN_REPLY_DOMAIN?.trim().toLowerCase();
  if (!secret || !domain) {
    return NextResponse.json({ error: "Replies are not set up." }, { status: 503 });
  }

  const payload = await request.text();
  let event: ReturnType<typeof verifyResendWebhook>;
  try {
    event = verifyResendWebhook(payload, request.headers, secret);
  } catch {
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }
  if (event.type !== "email.received") return NextResponse.json({ ignored: event.type });

  const { email_id: emailId, from, to, received_for: receivedFor } = event.data;
  const token = planReplyToken([...(receivedFor ?? []), ...(to ?? [])], domain);
  const user = token
    ? await prisma.user.findUnique({
        where: { planReplyToken: token },
        select: {
          id: true,
          email: true,
          planDocumentId: true,
          stripeSubscriptionStatus: true,
          createdAt: true,
          settings: { select: { timeZone: true } },
        },
      })
    : null;
  // Only the account's own address can add to its plan, and nobody else hears back.
  if (!user?.email || !user.planDocumentId || emailAddress(from) !== user.email.toLowerCase()) {
    return NextResponse.json({ ignored: "unknown sender" });
  }

  // Resend retries a webhook that failed; the email id makes a retry a no-op.
  try {
    await prisma.planReplyEmail.create({ data: { id: emailId, userId: user.id, tasksAdded: 0 } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ ignored: "already added" });
    }
    throw error;
  }

  try {
    const access = planAccess({ subscriptionStatus: user.stripeSubscriptionStatus, createdAt: user.createdAt });
    if (access.kind === "ended") {
      await sendPlanReplyConfirmation({ email: user.email, emailId, added: [], freePlanEnded: true });
      return NextResponse.json({ added: 0, freePlanEnded: true });
    }
    if (!checkRateLimit(`plan-reply:${user.id}`, REPLIES_PER_DAY, 24 * 60 * 60_000)) {
      return NextResponse.json({ ignored: "rate limited" });
    }

    const today = localDay(new Date(), user.settings?.timeZone);
    const tasks = parseReply((await receivedEmailText(emailId)) ?? "", today);
    const saved = tasks.length
      ? await editPlanOnServer({
          documentId: user.planDocumentId,
          actorId: user.id,
          edit: (state) => insertScheduledTasks(state, tasks),
        })
      : null;
    const added = saved ? tasks.map((task) => ({ date: task.date, text: scheduledTaskText(task) })) : [];
    await prisma.planReplyEmail.update({ where: { id: emailId }, data: { tasksAdded: added.length } });
    await sendPlanReplyConfirmation({ email: user.email, emailId, added });
    return NextResponse.json({ added: added.length });
  } catch (error) {
    // Let Resend's retry try again from the start.
    await prisma.planReplyEmail.delete({ where: { id: emailId } }).catch(() => undefined);
    await reportServerError(error, { source: "webhook", operation: "plan-reply", userId: user.id });
    return NextResponse.json({ error: "Couldn't add the reply." }, { status: 500 });
  }
}
