import { permanentRedirect } from "next/navigation";

/** The AI usage history is gone with the credit system. */
export default function UsageHistoryPage() {
  permanentRedirect("/billing");
}
