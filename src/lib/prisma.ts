import { PrismaClient } from "@prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { neonConfig } from "@neondatabase/serverless";

// @neondatabase/serverless talks to Neon over WebSocket. Node.js 22+ ships a
// global WebSocket implementation (native, no third-party `ws` bundle needed).
if (!neonConfig.webSocketConstructor) {
  neonConfig.webSocketConstructor = WebSocket;
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  const log: ("error" | "warn")[] =
    process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"];

  if (!connectionString) {
    return new PrismaClient({ log });
  }

  // Neon driver adapter: queries go over HTTPS/WebSocket (port 443), which works
  // in serverless runtimes and on networks where outbound port 5432 is blocked.
  const adapter = new PrismaNeon({ connectionString });
  return new PrismaClient({ adapter, log });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
