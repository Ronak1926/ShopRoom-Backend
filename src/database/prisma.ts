import { PrismaClient } from "../generated/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { logger } from "../lib/logger.js";
import { dbPoolConfig } from "../config/env.js";
import { isWriteOperation, invalidateForModel } from "../lib/cacheKeys.js";

declare global {
  // eslint-disable-next-line no-var
  var __prismaBase: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var __dbConnected: boolean | undefined;
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}

const adapter = new PrismaPg({ connectionString, ...dbPoolConfig() });

const base = global.__prismaBase ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== "production") {
  global.__prismaBase = base;
}

// The extension only fires a side-effect (cache invalidation) after writes —
// it never changes return types — so the cast back to PrismaClient is safe and
// keeps existing TransactionClient type references compatible.
export const prisma: PrismaClient = base.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const result = await query(args);
        if (model && isWriteOperation(operation)) {
          invalidateForModel(model, operation, args, result);
        }
        return result;
      },
    },
  },
}) as unknown as PrismaClient;

export async function connectDatabase() {
  if (global.__dbConnected) {
    return;
  }

  await prisma.$connect();
  global.__dbConnected = true;
  logger.info("Database connected");
}
