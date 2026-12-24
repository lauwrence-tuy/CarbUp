import { describe, expect, it } from "vitest";
import { withExplicitSslMode } from "./prisma";

describe("withExplicitSslMode", () => {
  it("turns Neon's sslmode=require into verify-full and keeps other params", () => {
    expect(
      withExplicitSslMode("postgresql://u:p@ep-x.us-west-2.aws.neon.tech/db?sslmode=require&channel_binding=require")
    ).toBe("postgresql://u:p@ep-x.us-west-2.aws.neon.tech/db?sslmode=verify-full&channel_binding=require");
  });

  it.each(["prefer", "verify-ca"])("treats sslmode=%s the same way", (mode) => {
    expect(withExplicitSslMode(`postgresql://h/db?sslmode=${mode}`)).toBe("postgresql://h/db?sslmode=verify-full");
  });

  it("leaves URLs without an alias mode alone", () => {
    for (const url of [
      "postgresql://u@127.0.0.1:5432/test",
      "postgresql://h/db?sslmode=disable",
      "postgresql://h/db?sslmode=verify-full",
      "postgresql://h/db?uselibpqcompat=true&sslmode=require"
    ]) {
      expect(withExplicitSslMode(url)).toBe(url);
    }
  });

  it("passes through missing or unparsable values", () => {
    expect(withExplicitSslMode(undefined)).toBeUndefined();
    expect(withExplicitSslMode("not a url")).toBe("not a url");
  });
});
