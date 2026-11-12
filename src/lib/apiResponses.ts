import { NextResponse } from "next/server";

import { reportServerError } from "@/lib/rollbar/server";

export async function unauthorizedResponse() {
  await reportServerError(new Error("Unauthorized request"), {
    source: "api-response",
    operation: "unauthorized-response",
    status: 401,
  });

  return NextResponse.json(
    {
      error: {
        code: "UNAUTHORIZED",
        message: "Please sign in to continue.",
      },
    },
    { status: 401 },
  );
}

export async function forbiddenResponse() {
  await reportServerError(new Error("Forbidden request"), {
    source: "api-response",
    operation: "forbidden-response",
    status: 403,
  });

  return NextResponse.json(
    {
      error: {
        code: "FORBIDDEN",
        message: "You do not have permission to perform this action.",
      },
    },
    { status: 403 },
  );
}

/** The Free plan's three months are over: the plan is read-only until they upgrade. */
export function freePlanEndedResponse() {
  return NextResponse.json(
    {
      error: {
        code: "FREE_PLAN_ENDED",
        message: "Your free plan has ended. Upgrade to Pro to keep planning.",
      },
    },
    { status: 402 },
  );
}
