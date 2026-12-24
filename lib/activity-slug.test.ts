import { describe, expect, it } from "vitest";
import { getActivityIdFromSlug, getActivitySlug } from "./activity-slug";

const slug = (name: string, stravaActivityId = "42") => getActivitySlug({ name, stravaActivityId });

describe("getActivitySlug", () => {
  it("lowercases and hyphenates the name, then adds the Strava ID", () => {
    expect(slug("Morning Ride @ Park!")).toBe("morning-ride-park-42");
  });

  it("strips accents", () => {
    expect(slug("Café Crème Run")).toBe("cafe-creme-run-42");
  });

  it("falls back when nothing is left of the name", () => {
    expect(slug("🚴‍♂️")).toBe("activity-42");
  });

  it("gives workouts with the same name different links", () => {
    expect(slug("Morning Ride", "1")).not.toBe(slug("Morning Ride", "2"));
  });
});

describe("getActivityIdFromSlug", () => {
  it("reads back the ID, even when the name ends in a number", () => {
    expect(getActivityIdFromSlug(slug("Morning Ride", "15300000001"))).toBe("15300000001");
    expect(getActivityIdFromSlug(slug("Stage 2", "15300000001"))).toBe("15300000001");
    expect(getActivityIdFromSlug(slug("朝のライド", "15300000001"))).toBe("15300000001");
  });

  it("returns null when there is no ID", () => {
    expect(getActivityIdFromSlug("morning-ride")).toBeNull();
  });
});
