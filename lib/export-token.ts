import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Short-lived proof that a signed-in CarbUp user asked for an export. The
 * website signs it with EXPORT_SIGNING_SECRET and sends the browser to the AWS
 * export endpoint with it; the export Lambda checks it with the same secret.
 * It names one user and one file, and expires after a minute.
 */

export const EXPORT_KINDS = ["activities", "food-log"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export const EXPORT_TOKEN_TTL_SECONDS = 60;

type Payload = { sub: string; kind: ExportKind; exp: number };

function sign(data: string, secret: string) {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

/** Both settings are needed for exports; without them the Settings page hides the links. */
export function isExportConfigured() {
  return Boolean(process.env.EXPORT_API_URL && process.env.EXPORT_SIGNING_SECRET);
}

export function isExportKind(value: unknown): value is ExportKind {
  return typeof value === "string" && (EXPORT_KINDS as readonly string[]).includes(value);
}

export function createExportToken(userId: string, kind: ExportKind, secret: string, now = Date.now()) {
  if (!secret) {
    throw new Error("Missing EXPORT_SIGNING_SECRET.");
  }

  const payload: Payload = { sub: userId, kind, exp: Math.floor(now / 1000) + EXPORT_TOKEN_TTL_SECONDS };
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");

  return `${data}.${sign(data, secret)}`;
}

/** The user and file a token is for, or null when it is forged, altered or expired. */
export function verifyExportToken(token: string | undefined, secret: string, now = Date.now()) {
  if (!token || !secret) return null;

  const [data, signature, extra] = token.split(".");
  if (!data || !signature || extra !== undefined) return null;

  const expected = Buffer.from(sign(data, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  let payload: Partial<Payload>;
  try {
    payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (
    typeof payload.sub !== "string" ||
    !payload.sub ||
    !isExportKind(payload.kind) ||
    typeof payload.exp !== "number" ||
    payload.exp < Math.floor(now / 1000)
  ) {
    return null;
  }

  return { userId: payload.sub, kind: payload.kind };
}
