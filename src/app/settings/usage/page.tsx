import { permanentRedirect } from "next/navigation";

/**
 * The AI usage history is gone with the credit system. Keep this path, and
 * the newer /billing/usage, pointing at billing for old bookmarks and emails.
 */
export default function LegacyUsageHistoryPage() {
  permanentRedirect("/billing");
}
