import type { UIMessage } from "ai";

const YES_PATTERN =
  /^(yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed|go ahead|place it|place the order|order it|do it)[.!,\s]*$/i;

export function isClearYes(text: string): boolean {
  return YES_PATTERN.test(text.trim());
}

/**
 * Ensures place_order in /api/chat only runs when:
 * 1. The latest user message is a clear "yes"
 * 2. The confirmationId appeared in an earlier assistant turn (not generated in the same turn)
 */
export function canPlaceOrderInChat(
  messages: UIMessage[],
  confirmationId: string
): { allowed: true } | { allowed: false; reason: string } {
  const lastUserIdx = [...messages]
    .reverse()
    .findIndex((m) => m.role === "user");
  if (lastUserIdx === -1) {
    return { allowed: false, reason: "No user message found." };
  }
  const actualIdx = messages.length - 1 - lastUserIdx;
  const lastUserMsg = messages[actualIdx];
  const userText = lastUserMsg.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ");

  if (!isClearYes(userText)) {
    return {
      allowed: false,
      reason:
        "GUARDRAIL_BLOCKED: Waiting for the user's explicit 'yes' before placing the order.",
    };
  }

  const earlierMessages = messages.slice(0, actualIdx);
  const serializedEarlier = JSON.stringify(earlierMessages);
  if (!serializedEarlier.includes(confirmationId)) {
    return {
      allowed: false,
      reason:
        "GUARDRAIL_BLOCKED: confirmationId must come from an earlier preview_order turn before the user says yes.",
    };
  }

  return { allowed: true };
}
