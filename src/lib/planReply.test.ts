import { describe, expect, it } from "vitest";

import { emailAddress, parseReply, parseReplyLine, planReplyAddress, planReplyToken, replyLines } from "@/lib/planReply";

const TODAY = "2026-11-16"; // A Monday.

describe("reply addresses", () => {
  const token = "a1b2c3d4e5f6a7b8c9d0e1f2";

  it("round-trips the personal address", () => {
    const address = planReplyAddress(token, "reply.thido.ai");
    expect(planReplyToken(["someone@else.com", `Thido Plan <${address}>`], "reply.thido.ai")).toBe(token);
  });

  it("ignores other addresses and malformed tokens", () => {
    expect(planReplyToken([`plan-${token}@evil.com`], "reply.thido.ai")).toBeNull();
    expect(planReplyToken(["plan-short@reply.thido.ai"], "reply.thido.ai")).toBeNull();
  });

  it("reads the bare sender address", () => {
    expect(emailAddress("Sam Lee <Sam@Example.com>")).toBe("sam@example.com");
  });
});

describe("reply text", () => {
  it("keeps what they wrote and drops the quoted email", () => {
    const text = [
      "Dentist Thursday 3pm",
      "",
      "- Order boxes",
      "",
      "On Mon, Nov 16, 2026 at 6:01 AM Thido <planner@thido.ai> wrote:",
      "> Today, Nov 16 Mon:",
      "> [ ] 07:00 Gym",
    ].join("\n");
    expect(replyLines(text)).toEqual(["Dentist Thursday 3pm", "- Order boxes"]);
  });

  it("stops at a signature", () => {
    expect(replyLines("Call mum\n--\nSam\nSent from my phone")).toEqual(["Call mum"]);
  });
});

describe("reply lines as tasks", () => {
  it.each([
    ["Dentist Thursday 3pm", { date: "2026-11-19", time: "15:00", task: "Dentist" }],
    ["Call the landlord tomorrow at 9:30", { date: "2026-11-17", time: "09:30", task: "Call the landlord" }],
    ["- Order boxes", { date: TODAY, time: null, task: "Order boxes" }],
    ["Lunch with Sam on Fri at noon", { date: "2026-11-20", time: "12:00", task: "Lunch with Sam" }],
    ["Pay rent next Monday", { date: "2026-11-23", time: null, task: "Pay rent" }],
    ["Flight Dec 3 7am", { date: "2026-12-03", time: "07:00", task: "Flight" }],
    ["Dentist January 4", { date: "2027-01-04", time: null, task: "Dentist" }],
    ["Groceries tonight 18:00", { date: TODAY, time: "18:00", task: "Groceries" }],
  ])("%s", (line, expected) => {
    expect(parseReplyLine(line, TODAY)).toEqual(expected);
  });

  it("reads a day name anywhere in the line, and defaults to today", () => {
    // A known limit of plain rules: "Sunday Times" reads as a day.
    expect(parseReplyLine("Read Sunday Times", TODAY)).toEqual({ date: "2026-11-22", time: null, task: "Read Times" });
    expect(parseReplyLine("Water the plants", TODAY)).toEqual({ date: TODAY, time: null, task: "Water the plants" });
  });

  it("skips lines with nothing left to do", () => {
    expect(parseReplyLine("tomorrow 3pm", TODAY)).toBeNull();
  });

  it("caps a reply at twenty tasks", () => {
    expect(parseReply(Array.from({ length: 30 }, (_, index) => `Task ${index + 1}`).join("\n"), TODAY)).toHaveLength(20);
  });
});
