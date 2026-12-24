import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/lib/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

/**
 * pg already treats sslmode=prefer/require/verify-ca as verify-full, and logs
 * a warning about it on every new process (Neon URLs say `require`). Saying
 * verify-full outright keeps today's behavior, keeps logs quiet, and survives
 * pg 9, where `require` will stop checking certificates.
 */
export function withExplicitSslMode(connectionString: string | undefined) {
  if (!connectionString) return connectionString;
  try {
    const url = new URL(connectionString);
    const mode = url.searchParams.get("sslmode");
    if ((mode === "prefer" || mode === "require" || mode === "verify-ca") && !url.searchParams.has("uselibpqcompat")) {
      url.searchParams.set("sslmode", "verify-full");
      return url.toString();
    }
  } catch {
    // Not a URL pg can parse either; let pg report it.
  }
  return connectionString;
}

function createClient() {
  // Prisma 7 connects through the `pg` driver. pg waits forever for a
  // connection by default; Prisma 5's engine gave up after 5 seconds.
  const adapter = new PrismaPg({
    connectionString: withExplicitSslMode(process.env.DATABASE_URL),
    connectionTimeoutMillis: 5_000
  });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
