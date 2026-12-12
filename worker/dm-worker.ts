import { processEasyRelayJobs } from "../lib/easy-instagram/relay-worker";
import { createDMWorker } from "@/lib/queue/dm-worker";
import { recordWorkerHeartbeat } from "@/lib/ops/worker-health";
import { reconcileComments } from "@/lib/polling/comment-reconciler";
import os from "node:os";
import { processCrmFollowUps } from "@/lib/crm/dispatch";

const worker = createDMWorker();
const startedAt = new Date().toISOString();
const HEARTBEAT_INTERVAL_MS = 30_000;
// Polling safety net for comments that webhooks miss. Runs in the worker because
// the host's crons are too coarse for it. Fifteen minutes by default: the webhook
// catches the common case within seconds, so sweeping more often mostly spends
// CPU and Instagram's comment-API budget (error 368) to find nothing.
const POLL_INTERVAL_MS = Number(
  process.env.COMMENT_POLL_INTERVAL_MS ?? 15 * 60_000
);

console.log("[DM Worker] Started");

async function heartbeat() {
  try {
    await recordWorkerHeartbeat({
      pid: process.pid,
      hostname: os.hostname(),
      startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[DM Worker] Heartbeat failed:", message);
  }
}

void heartbeat();
const heartbeatTimer = setInterval(() => void heartbeat(), HEARTBEAT_INTERVAL_MS);

async function poll() {
  try {
    await reconcileComments();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[DM Worker] Comment reconciliation failed:", message);
  }
}

// Kick off one sweep shortly after boot, then on a fixed interval.
setTimeout(() => void poll(), 10_000);
const pollTimer = setInterval(() => void poll(), POLL_INTERVAL_MS);

let relayRun: Promise<void> | null = null;
const relayTimer = setInterval(() => {
  if (relayRun) return;
  relayRun = processEasyRelayJobs()
    .catch(() => { console.error("[Easy] Falha ao processar fila de eventos."); })
    .finally(() => { relayRun = null; });
}, 1500);

let crmRun: Promise<void> | null = null;
const crmTimer = setInterval(() => {
  if (crmRun) return;
  crmRun = processCrmFollowUps()
    .catch((error) => { console.error("[CRM] Follow-up processing failed:", error instanceof Error ? error.name : "Error"); })
    .finally(() => { crmRun = null; });
}, 30_000);

async function shutdown(signal: string) {
  console.log(`[DM Worker] ${signal} received, closing worker`);
  clearInterval(heartbeatTimer);
  clearInterval(pollTimer);
  clearInterval(crmTimer);
  clearInterval(relayTimer);
  await Promise.all([worker.close(), crmRun, relayRun]);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
