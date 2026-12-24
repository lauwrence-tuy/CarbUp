import type { BrowserContext } from "@playwright/test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../lib/generated/prisma/client";
import { createSessionToken, SESSION_COOKIE_NAME } from "../../lib/session";
import { encryptToken } from "../../lib/token-crypto";
import { E2E_BASE_URL, E2E_DATABASE_URL, E2E_ENV } from "./env";

// Sign the cookie and tokens with the same secrets the e2e server uses (both
// helpers read them when called, not on import).
process.env.SESSION_SECRET = E2E_ENV.SESSION_SECRET;
process.env.TOKEN_ENCRYPTION_KEY = E2E_ENV.TOKEN_ENCRYPTION_KEY;

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: E2E_DATABASE_URL })
});

/** Empties the database, then creates one user and signs the browser in as them. */
export async function signInFreshUser(context: BrowserContext) {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "User", "Activity", "FoodLog", "Food", "FoodServing", "SavedMeal", "AiRequest" CASCADE'
  );

  const user = await prisma.user.create({
    data: {
      stravaId: "e2e-athlete",
      accessToken: encryptToken("unused"),
      refreshToken: encryptToken("unused"),
      tokenExpiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
      maintenanceCalories: 2000,
      goalAdjustment: 0
    }
  });

  // "Mocked login": the same signed session cookie the Strava callback sets.
  await context.addCookies([
    {
      name: SESSION_COOKIE_NAME,
      value: createSessionToken(user.id),
      url: E2E_BASE_URL,
      httpOnly: true,
      sameSite: "Lax"
    }
  ]);

  return user;
}
