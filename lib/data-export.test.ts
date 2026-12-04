import { describe, expect, it } from "vitest";
import { exportFileName, toCsv } from "./data-export";

describe("toCsv", () => {
  it("writes a header and rows with CRLF line endings", () => {
    expect(toCsv(["a", "b"], [[1, "x"], [2, null]])).toBe("a,b\r\n1,x\r\n2,\r\n");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(toCsv(["name"], [['Eggs, "large"'], ["two\nlines"]])).toBe('name\r\n"Eggs, ""large"""\r\n"two\nlines"\r\n');
  });

  it("writes dates as ISO timestamps", () => {
    expect(toCsv(["t"], [[new Date(Date.UTC(2026, 0, 2, 3, 4, 5))]])).toBe("t\r\n2026-01-02T03:04:05.000Z\r\n");
  });

  it("stops names from running as spreadsheet formulas", () => {
    expect(toCsv(["name"], [["=HYPERLINK(\"x\")"], ["+1 bar"], ["@sum"], ["-rest day"]])).toBe(
      'name\r\n"\'=HYPERLINK(""x"")"\r\n\'+1 bar\r\n\'@sum\r\n\'-rest day\r\n'
    );
  });

  it("leaves negative numbers alone", () => {
    expect(toCsv(["n"], [[-5], ["-2.5"]])).toBe("n\r\n-5\r\n-2.5\r\n");
  });
});

describe("exportFileName", () => {
  it("names the file after the export and the day", () => {
    expect(exportFileName("food-log", new Date(Date.UTC(2026, 11, 4)))).toBe("carbup-food-log-2026-12-04.csv");
  });
});
