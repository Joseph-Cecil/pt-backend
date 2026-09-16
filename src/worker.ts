/**
 * Cron worker: materialise due ScheduledOrders into real Orders.
 * Run with: node dist/worker.js  (or npx ts-node src/worker.ts in dev)
 */
import "dotenv/config";
import dns from "dns";
import mongoose from "mongoose";
import { env } from "./config/env";
import { materializeDue } from "./services/scheduledOrders";
import { logger } from "./utils/logger";

dns.setServers(["8.8.8.8", "1.1.1.1"]);

const INTERVAL_MS = Number(process.env.WORKER_INTERVAL_MS || 60_000);

async function tick() {
  try {
    const result = await materializeDue(new Date());
    if (result.created > 0) {
      logger.info(result, "materialised scheduled orders");
    }
  } catch (err) {
    logger.error({ err }, "worker tick failed");
  }
}

async function main() {
  await mongoose.connect(env.MONGODB_CONNECTION_STRING);
  logger.info("Scheduled-order worker connected");
  await tick();
  setInterval(tick, INTERVAL_MS);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
