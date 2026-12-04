import type { APIGatewayProxyEventV2, SQSEvent, SQSRecord } from "aws-lambda";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebhookJob } from "@/lib/strava-webhook";
import { loadParameters, resetParameterCache } from "./config";
import { createIngestHandler } from "./strava-webhook-ingest";
import { createWorkerHandler } from "./strava-webhook-worker";

function httpEvent(
  method: string,
  init: { query?: Record<string, string>; body?: string; base64?: boolean } = {}
) {
  return {
    requestContext: { http: { method } },
    queryStringParameters: init.query,
    body: init.body,
    isBase64Encoded: init.base64 ?? false
  } as unknown as APIGatewayProxyEventV2;
}

const stravaEvent = {
  object_type: "activity",
  object_id: 42,
  aspect_type: "create",
  owner_id: 7,
  subscription_id: 555,
  event_time: 1_700_000_000,
  updates: {}
};

describe("ingest handler", () => {
  const enqueue = vi.fn<(job: WebhookJob) => Promise<void>>();
  const handler = createIngestHandler({ loadParameters: async () => ({}), enqueue });

  beforeEach(() => {
    vi.stubEnv("STRAVA_VERIFY_TOKEN", "verify-me");
    vi.stubEnv("STRAVA_SUBSCRIPTION_ID", "555");
    vi.spyOn(console, "log").mockImplementation(() => {});
    enqueue.mockReset().mockResolvedValue();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("answers Strava's subscription challenge", async () => {
    const response = await handler(
      httpEvent("GET", {
        query: { "hub.mode": "subscribe", "hub.challenge": "abc", "hub.verify_token": "verify-me" }
      })
    );

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body!)).toEqual({ "hub.challenge": "abc" });
  });

  it("refuses a challenge with the wrong verify token", async () => {
    const response = await handler(
      httpEvent("GET", { query: { "hub.mode": "subscribe", "hub.challenge": "abc", "hub.verify_token": "nope" } })
    );

    expect(response.statusCode).toBe(403);
  });

  it("queues an activity event and answers 200", async () => {
    const response = await handler(httpEvent("POST", { body: JSON.stringify(stravaEvent) }));

    expect(response.statusCode).toBe(200);
    expect(enqueue).toHaveBeenCalledWith({
      kind: "activity",
      activityId: "42",
      athleteId: "7",
      eventTime: 1_700_000_000
    });
  });

  it("reads base64-encoded bodies", async () => {
    const body = Buffer.from(JSON.stringify(stravaEvent)).toString("base64");
    const response = await handler(httpEvent("POST", { body, base64: true }));

    expect(response.statusCode).toBe(200);
    expect(enqueue).toHaveBeenCalledOnce();
  });

  it("rejects invalid bodies and other subscriptions without queueing", async () => {
    expect((await handler(httpEvent("POST", { body: "not json" }))).statusCode).toBe(400);
    expect((await handler(httpEvent("POST"))).statusCode).toBe(400);
    expect(
      (await handler(httpEvent("POST", { body: JSON.stringify({ ...stravaEvent, subscription_id: 1 }) }))).statusCode
    ).toBe(403);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("acknowledges athlete events it has no use for", async () => {
    const body = JSON.stringify({ ...stravaEvent, object_type: "athlete", aspect_type: "update", updates: {} });

    expect((await handler(httpEvent("POST", { body }))).statusCode).toBe(200);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("refuses other methods", async () => {
    expect((await handler(httpEvent("PUT"))).statusCode).toBe(405);
  });

  it("fails (so Strava retries) when the queue is unavailable", async () => {
    enqueue.mockRejectedValue(new Error("SQS down"));

    await expect(handler(httpEvent("POST", { body: JSON.stringify(stravaEvent) }))).rejects.toThrow("SQS down");
  });
});

describe("worker handler", () => {
  function record(messageId: string, body: unknown): SQSRecord {
    return {
      messageId,
      body: typeof body === "string" ? body : JSON.stringify(body),
      attributes: { ApproximateReceiveCount: "1" }
    } as unknown as SQSRecord;
  }

  const job: WebhookJob = { kind: "activity", activityId: "42", athleteId: "7", eventTime: 1 };

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("processes every record and reports only the failed ones", async () => {
    const processJob = vi
      .fn()
      .mockResolvedValueOnce("created")
      .mockRejectedValueOnce(new Error("Strava rate limit"))
      .mockResolvedValueOnce("unchanged");
    const handler = createWorkerHandler({ loadParameters: async () => ({}), processJob });

    const result = await handler({
      Records: [record("m1", job), record("m2", job), record("m3", job)]
    } as SQSEvent);

    expect(processJob).toHaveBeenCalledTimes(3);
    expect(result).toEqual({ batchItemFailures: [{ itemIdentifier: "m2" }] });
  });

  it("reports malformed messages as failures, so they end up in the dead-letter queue", async () => {
    const processJob = vi.fn();
    const handler = createWorkerHandler({ loadParameters: async () => ({}), processJob });

    const result = await handler({ Records: [record("bad", "{")] } as SQSEvent);

    expect(processJob).not.toHaveBeenCalled();
    expect(result).toEqual({ batchItemFailures: [{ itemIdentifier: "bad" }] });
  });
});

describe("loadParameters", () => {
  beforeEach(() => {
    resetParameterCache();
    vi.stubEnv("PARAMETER_NAMES", "DATABASE_URL, STRAVA_SUBSCRIPTION_ID");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetParameterCache();
  });

  it("copies the named parameters into process.env", async () => {
    const read = vi.fn(async (names: string[]) => Object.fromEntries(names.map((name) => [name, `value-of-${name}`])));

    await loadParameters(read, 0);

    expect(read).toHaveBeenCalledWith(["DATABASE_URL", "STRAVA_SUBSCRIPTION_ID"]);
    expect(process.env.STRAVA_SUBSCRIPTION_ID).toBe("value-of-STRAVA_SUBSCRIPTION_ID");
  });

  it("reads Parameter Store again only after five minutes", async () => {
    const read = vi.fn(async () => ({}));

    await loadParameters(read, 0);
    await loadParameters(read, 4 * 60 * 1000);
    expect(read).toHaveBeenCalledTimes(1);

    await loadParameters(read, 6 * 60 * 1000);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
