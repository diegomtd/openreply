import { windowState } from "@/lib/broadcast/window";

export type StepCondition = "ALWAYS" | "NOT_CLICKED" | "CLICKED";

export interface StepDecisionInput {
  condition: StepCondition;
  clicked: boolean;
  stopOnReply: boolean;
  /** Timestamp of the bonus DM, used to identify replies after it. */
  chainStartedAt: Date | null;
  /** Timestamp of the most recent verified inbound message. */
  lastInboundAt: Date | null;
  /** Timestamp from the eligible button tap that opened the conversation. */
  interactionAt?: Date | null;
  now?: Date;
}

export type StepDecision =
  | { action: "send" }
  | { action: "skip"; reason: "condition" }
  | { action: "stop"; reason: "window_closed" | "replied" };

export function hasVerifiedConversationWindow(
  interactionAt: Date | null | undefined,
  lastInboundAt: Date | null | undefined,
  now: Date
) {
  return [interactionAt, lastInboundAt].some(
    (at) => at && at.getTime() <= now.getTime() && windowState(at, now).open
  );
}

export function decideSequenceStep(input: StepDecisionInput): StepDecision {
  const now = input.now ?? new Date();
  const { interactionAt, lastInboundAt, chainStartedAt } = input;

  if (
    input.stopOnReply &&
    chainStartedAt &&
    lastInboundAt &&
    lastInboundAt > chainStartedAt &&
    lastInboundAt <= now
  ) {
    return { action: "stop", reason: "replied" };
  }
  if (!hasVerifiedConversationWindow(interactionAt, lastInboundAt, now)) {
    return { action: "stop", reason: "window_closed" };
  }
  if (input.condition === "NOT_CLICKED" && input.clicked) {
    return { action: "skip", reason: "condition" };
  }
  if (input.condition === "CLICKED" && !input.clicked) {
    return { action: "skip", reason: "condition" };
  }
  return { action: "send" };
}
