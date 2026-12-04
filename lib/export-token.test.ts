import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createExportToken,
  EXPORT_TOKEN_TTL_SECONDS,
  isExportConfigured,
  isExportKind,
  verifyExportToken
} from "./export-token";

const SECRET = "test-export-secret";
const NOW = Date.UTC(2026, 11, 4, 12, 0, 0);

describe("export tokens", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("round-trips the user and the file", () => {
    const token = createExportToken("user_1", "food-log", SECRET, NOW);

    expect(verifyExportToken(token, SECRET, NOW)).toEqual({ userId: "user_1", kind: "food-log" });
  });

  it("expires after a minute", () => {
    const token = createExportToken("user_1", "activities", SECRET, NOW);

    expect(verifyExportToken(token, SECRET, NOW + EXPORT_TOKEN_TTL_SECONDS * 1000)).not.toBeNull();
    expect(verifyExportToken(token, SECRET, NOW + (EXPORT_TOKEN_TTL_SECONDS + 1) * 1000)).toBeNull();
  });

  it("rejects a token signed with another secret", () => {
    const token = createExportToken("user_1", "activities", "other-secret", NOW);

    expect(verifyExportToken(token, SECRET, NOW)).toBeNull();
  });

  it("rejects a token whose user or file was changed", () => {
    const [, signature] = createExportToken("user_1", "activities", SECRET, NOW).split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "user_2", kind: "activities", exp: NOW / 1000 + 60 })).toString(
      "base64url"
    );

    expect(verifyExportToken(`${forged}.${signature}`, SECRET, NOW)).toBeNull();
  });

  it("rejects malformed tokens and a missing secret", () => {
    const token = createExportToken("user_1", "activities", SECRET, NOW);

    for (const bad of [undefined, "", "abc", "a.b.c", `${token}.extra`]) {
      expect(verifyExportToken(bad, SECRET, NOW)).toBeNull();
    }
    expect(verifyExportToken(token, "", NOW)).toBeNull();
    expect(() => createExportToken("user_1", "activities", "", NOW)).toThrow("EXPORT_SIGNING_SECRET");
  });

  it("knows the export kinds and whether exports are configured", () => {
    expect(isExportKind("activities")).toBe(true);
    expect(isExportKind("food-log")).toBe(true);
    expect(isExportKind("passwords")).toBe(false);

    expect(isExportConfigured()).toBe(false);
    vi.stubEnv("EXPORT_API_URL", "https://example.com/export");
    vi.stubEnv("EXPORT_SIGNING_SECRET", SECRET);
    expect(isExportConfigured()).toBe(true);
  });
});
