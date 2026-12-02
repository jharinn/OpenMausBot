import { liveDecisionRefusal } from "../shared/live-approval.ts";
import type { OptionCardData } from "../shared/wire.ts";

/** The personal server keeps tool approvals on screen across all call providers. */
export const screenApprovalRequired = () => process.env.HACHI_SCREEN_APPROVALS === "1";

export function callDecisionRefusal(card: OptionCardData | undefined, behavior: "allow" | "deny" | "answer", byVoice: boolean) {
  if (byVoice && screenApprovalRequired() && (behavior !== "answer" || card?.tool)) {
    return "계속하려면 채팅에서 승인 카드를 확인해 주세요.";
  }
  return liveDecisionRefusal(card);
}
