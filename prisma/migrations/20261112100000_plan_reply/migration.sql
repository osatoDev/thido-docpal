-- Replying to the morning email adds tasks to the plan.
ALTER TABLE "User" ADD COLUMN "planReplyToken" TEXT;
CREATE UNIQUE INDEX "User_planReplyToken_key" ON "User"("planReplyToken");

CREATE TABLE "PlanReplyEmail" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tasksAdded" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanReplyEmail_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PlanReplyEmail_userId_createdAt_idx" ON "PlanReplyEmail"("userId", "createdAt");

ALTER TABLE "PlanReplyEmail" ADD CONSTRAINT "PlanReplyEmail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
