import "dotenv/config";
import { defineConfig } from "prisma/config";

// The Prisma CLI (generate, migrate) reads its settings here. Prisma 7 no
// longer loads .env by itself, hence dotenv; variables already set in the
// environment (CI, Vercel, tests) win over .env.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations"
  },
  datasource: {
    // `prisma generate` runs on install, where no database is needed, so a
    // missing DATABASE_URL is not an error here; migrate commands fail loudly
    // without it. Production migrations pass Neon's direct URL as
    // DATABASE_URL (scripts/vercel-build.sh).
    url: process.env.DATABASE_URL ?? ""
  }
});
