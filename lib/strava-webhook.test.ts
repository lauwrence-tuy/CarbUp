import { describe, expect, it } from "vitest";
import {
  answerSubscriptionChallenge,
  describeWebhookJob,
  parseWebhookEvent,
  parseWebhookJob
} from "./strava-webhook";

const SUBSCRIPTION_ID = "120475";

function event(overrides: Record<string, unknown> = {}) {
  return {
    object_type: "activity",
    object_id: 1360128428,
    aspect_type: "create",
    owner_id: 134815,
    subscription_id: 120475,
    event_time: 1516126040,
    updates: {},
    ...overrides
  };
}

describe("answerSubscriptionChallenge", () => {
  const query = {
    "hub.mode": "subscribe",
    "hub.challenge": "15f7d1a91c1f40f8a748fd134752feb3",
    "hub.verify_token": "STRAVA"
  };

  it("echoes the challenge when the verify token matches", () => {
    expect(answerSubscriptionChallenge(query, "STRAVA")).toEqual({
      ok: true,
      body: { "hub.challenge": "15f7d1a91c1f40f8a748fd134752feb3" }
    });
  });

  it("refuses a wrong verify token, a wrong mode or a missing challenge", () => {
    expect(answerSubscriptionChallenge(query, "other")).toEqual({ ok: false });
    expect(answerSubscriptionChallenge({ ...query, "hub.mode": "unsubscribe" }, "STRAVA")).toEqual({ ok: false });
    expect(answerSubscriptionChallenge({ ...query, "hub.challenge": undefined }, "STRAVA")).toEqual({ ok: false });
  });

  it("refuses everything when no verify token is configured", () => {
    expect(answerSubscriptionChallenge({ ...query, "hub.verify_token": "" }, "")).toEqual({ ok: false });
  });
});

describe("parseWebhookEvent", () => {
  it("turns activity create, update and delete events into activity jobs", () => {
    for (const aspect_type of ["create", "update", "delete"]) {
      expect(parseWebhookEvent(event({ aspect_type }), SUBSCRIPTION_ID)).toMatchObject({
        status: "accepted",
        job: { kind: "activity", activityId: "1360128428", athleteId: "134815", eventTime: 1516126040 }
      });
    }
  });

  it("turns an athlete's revoked access into a deauthorize job", () => {
    const parsed = parseWebhookEvent(
      event({ object_type: "athlete", object_id: 134815, aspect_type: "update", updates: { authorized: "false" } }),
      SUBSCRIPTION_ID
    );

    expect(parsed).toMatchObject({
      status: "accepted",
      job: { kind: "deauthorize", athleteId: "134815" }
    });
  });

  it("ignores other athlete events", () => {
    expect(
      parseWebhookEvent(event({ object_type: "athlete", aspect_type: "update", updates: { title: "x" } }), SUBSCRIPTION_ID)
    ).toMatchObject({ status: "ignored" });
  });

  it("rejects events for another subscription, or when none is configured", () => {
    expect(parseWebhookEvent(event({ subscription_id: 1 }), SUBSCRIPTION_ID)).toEqual({
      status: "wrong-subscription"
    });
    expect(parseWebhookEvent(event(), "")).toEqual({ status: "wrong-subscription" });
  });

  it("rejects bodies that are not Strava events", () => {
    expect(parseWebhookEvent(null, SUBSCRIPTION_ID)).toEqual({ status: "invalid" });
    expect(parseWebhookEvent("hello", SUBSCRIPTION_ID)).toEqual({ status: "invalid" });
    expect(parseWebhookEvent(event({ object_type: "club" }), SUBSCRIPTION_ID)).toEqual({ status: "invalid" });
    expect(parseWebhookEvent(event({ object_id: "1; DROP TABLE" }), SUBSCRIPTION_ID)).toEqual({ status: "invalid" });
    expect(parseWebhookEvent(event({ owner_id: -1 }), SUBSCRIPTION_ID)).toEqual({ status: "invalid" });
  });
});

describe("parseWebhookJob", () => {
  it("round-trips a job through its queue message", () => {
    const parsed = parseWebhookEvent(event(), SUBSCRIPTION_ID);
    if (parsed.status !== "accepted") throw new Error("expected an accepted event");

    expect(parseWebhookJob(JSON.stringify(parsed.job))).toEqual(parsed.job);
  });

  it("throws on malformed messages", () => {
    expect(() => parseWebhookJob("not json")).toThrow();
    expect(() => parseWebhookJob(JSON.stringify({ kind: "activity", activityId: "abc" }))).toThrow();
    expect(() => parseWebhookJob(JSON.stringify({ kind: "other" }))).toThrow();
  });
});

describe("describeWebhookJob", () => {
  it("names a job for logs", () => {
    expect(describeWebhookJob({ kind: "activity", activityId: "1", athleteId: "2", eventTime: 0 })).toBe(
      "activity 1 (athlete 2)"
    );
    expect(describeWebhookJob({ kind: "deauthorize", athleteId: "2", eventTime: 0 })).toBe(
      "deauthorize athlete 2"
    );
  });
});
