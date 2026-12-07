import Redis from "ioredis";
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
    return await getWorkerHealth(redis);
  } catch {
    return null;
  } finally {
    redis.disconnect();
  }
}
