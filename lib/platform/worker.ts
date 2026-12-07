import Redis from "ioredis";
import { Queue } from "bullmq";
import { DM_QUEUE_NAME } from "@/lib/queue/client";
import { getWorkerHealth } from "@/lib/ops/worker-health";

export async function readPlatformWorker() {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  const redis = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 1200,
    commandTimeout: 1200,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });
  // A Redis outage is represented in the dashboard without blocking its database queries.
  redis.on("error", () => {});
  try {
    await redis.connect();
    const queue = new Queue(DM_QUEUE_NAME, { connection: redis, skipVersionCheck: true });
    queue.on("error", () => {});
    try {
      const [heartbeat, counts] = await Promise.all([
        getWorkerHealth(redis),
        queue.getJobCounts("waiting", "active", "delayed", "failed").catch(() => null),
      ]);
      return { ...heartbeat, counts };
    } finally {
      await queue.close().catch(() => {});
    }
  } catch {
    return null;
  } finally {
    redis.disconnect();
  }
}
