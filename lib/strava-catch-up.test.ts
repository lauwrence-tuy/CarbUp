import { describe, expect, it } from "vitest";
import { findActivitiesToReconcile } from "./strava-catch-up";

const start = "2026-12-01T15:00:00.000Z";

function summary(id: number, overrides: Record<string, unknown> = {}) {
  return { id, name: `Ride ${id}`, sport_type: "Ride", start_date: start, distance: 40_000, moving_time: 5_400, ...overrides };
}

function stored(id: number, overrides: Record<string, unknown> = {}) {
  return {
    stravaActivityId: String(id),
    name: `Ride ${id}`,
    type: "Ride",
    startDate: new Date(start),
    distance: 40_000,
    movingTime: 5_400,
    calories: 700,
    sufferScore: null,
    ...overrides
  };
}

describe("findActivitiesToReconcile", () => {
  it("leaves activities that already match alone", () => {
    expect(findActivitiesToReconcile([summary(1)], [stored(1)])).toEqual([]);
  });

  it("queues activities CarbUp never stored", () => {
    expect(findActivitiesToReconcile([summary(1), summary(2)], [stored(1)])).toEqual(["2"]);
  });

  it("queues activities whose name, type, distance or time changed", () => {
    expect(
      findActivitiesToReconcile(
        [summary(1, { name: "Renamed" }), summary(2, { sport_type: "Run" }), summary(3, { distance: 1 }), summary(4)],
        [stored(1), stored(2), stored(3), stored(4)]
      )
    ).toEqual(["1", "2", "3"]);
  });

  it("queues stored activities that still have no calories", () => {
    expect(findActivitiesToReconcile([summary(1)], [stored(1, { calories: null })])).toEqual(["1"]);
  });

  it("queues stored activities Strava no longer lists, so the worker can confirm the delete", () => {
    expect(findActivitiesToReconcile([summary(1)], [stored(1), stored(9)])).toEqual(["9"]);
  });

  it("does not treat a summary without calories as a change", () => {
    // Summaries rarely carry calories; the stored value must not count as different.
    expect(findActivitiesToReconcile([summary(1, { calories: undefined })], [stored(1, { calories: 650 })])).toEqual([]);
  });
});
