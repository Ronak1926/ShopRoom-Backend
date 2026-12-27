import "dotenv/config";

import { createServer } from "http";

import { assertProductionConfig, productionConfigWarnings } from "./config/env.js";
import { app } from "./app.js";
import { connectDatabase } from "./database/prisma.js";
import { cleanupExpiredDrafts } from "./services/shopkeeper.service.js";
import { createSocketServer } from "./realtime/socket.js";
import { startNotificationScheduler } from "./services/notificationScheduler.service.js";
import { startDataRetention } from "./services/dataRetention.service.js";
import { logger } from "./lib/logger.js";
import { cacheEnabled, getCacheRedis, closeCacheConnection } from "./lib/redis.js";
import { queueEnabled, startWorkers, registerRepeatableJobs, closeAllWorkers, closeAllQueues, closeQueueConnection } from "./queue/index.js";

// Refuse to run in production with missing or weak secrets (see config/env.ts).
assertProductionConfig();
for (const warning of productionConfigWarnings()) logger.warn(warning);

// An uncaught exception leaves the process in an unknown state: record it, give the
// log and error report a moment to flush, then exit so the supervisor restarts a clean one.
process.on("uncaughtException", (err) => {
  logger.error("Uncaught exception", err);
  setTimeout(() => process.exit(1), 1000).unref();
});
process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled promise rejection", reason instanceof Error ? reason : new Error(String(reason)));
});

// Socket.IO needs the raw http.Server, so it's created explicitly instead of
// via the implicit server app.listen() would otherwise create.
const httpServer = createServer(app);
createSocketServer(httpServer);

connectDatabase().then(() => {
  cleanupExpiredDrafts().catch((err) => logger.error("Draft cleanup failed", err));

  if (cacheEnabled()) {
    getCacheRedis();
    logger.info("Cache Redis enabled");
  }

  const port = process.env.PORT || 3000;
  httpServer.listen(port, () => {
    logger.info("Server started", { port: Number(port) });
  });

  if (queueEnabled() && process.env.RUN_WORKERS !== "false") {
    startWorkers();
    registerRepeatableJobs().catch((err) => logger.error("Failed to register repeatable jobs", err));
    logger.info("BullMQ workers started");
  } else {
    startNotificationScheduler();
    startDataRetention();
    if (!queueEnabled()) logger.warn("QUEUE_REDIS_URL not set; using in-process timers");
  }
});

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

async function shutdown() {
  logger.info("Shutting down…");
  httpServer.close();
  await closeAllWorkers();
  await closeAllQueues();
  await closeQueueConnection();
  await closeCacheConnection();
  logger.info("Shutdown complete");
  process.exit(0);
}
