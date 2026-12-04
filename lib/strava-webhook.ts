import { z } from "zod";

/**
 * Strava webhook events (https://developers.strava.com/docs/webhooks/).
 *
 * Strava does not sign its events, so the ingest side only checks their shape
 * and subscription ID, and the worker never trusts what an event says: it asks
 * Strava for the current state before it writes or deletes anything.
 */

const stravaWebhookEventSchema = z.object({
  object_type: z.enum(["activity", "athlete"]),
  object_id: z.number().int().positive(),
  aspect_type: z.enum(["create", "update", "delete"]),
  owner_id: z.number().int().positive(),
  subscription_id: z.number().int().positive(),
  event_time: z.number().int().nonnegative(),
  // Values are strings, e.g. { "title": "Messy" } or { "authorized": "false" }.
  updates: z.record(z.string(), z.unknown()).optional()
});

export type StravaWebhookEvent = z.infer<typeof stravaWebhookEventSchema>;

/** What the worker is asked to do. Kept small: the worker re-reads Strava. */
export type WebhookJob =
  | { kind: "activity"; activityId: string; athleteId: string; eventTime: number }
  | { kind: "deauthorize"; athleteId: string; eventTime: number };

export type ChallengeResult =
  | { ok: true; body: { "hub.challenge": string } }
  | { ok: false };

/**
 * Strava's subscription handshake: a GET with hub.mode=subscribe, the verify
 * token we chose and a challenge to echo back as JSON.
 */
export function answerSubscriptionChallenge(
  query: Record<string, string | undefined>,
  verifyToken: string
): ChallengeResult {
  const challenge = query["hub.challenge"];

  if (
    query["hub.mode"] !== "subscribe" ||
    !challenge ||
    !verifyToken ||
    query["hub.verify_token"] !== verifyToken
  ) {
    return { ok: false };
  }

  return { ok: true, body: { "hub.challenge": challenge } };
}

export type ParsedEvent =
  | { status: "invalid" }
  | { status: "wrong-subscription" }
  | { status: "ignored"; event: StravaWebhookEvent }
  | { status: "accepted"; event: StravaWebhookEvent; job: WebhookJob };

/**
 * Validates a webhook body and turns it into a job for the queue. Events for
 * other subscriptions are rejected; athlete events other than "access revoked"
 * are accepted but ignored (CarbUp stores nothing from the athlete profile).
 */
export function parseWebhookEvent(
  body: unknown,
  expectedSubscriptionId: string
): ParsedEvent {
  const parsed = stravaWebhookEventSchema.safeParse(body);

  if (!parsed.success) {
    return { status: "invalid" };
  }

  const event = parsed.data;

  if (!expectedSubscriptionId || String(event.subscription_id) !== expectedSubscriptionId) {
    return { status: "wrong-subscription" };
  }

  const athleteId = String(event.owner_id);

  if (event.object_type === "activity") {
    return {
      status: "accepted",
      event,
      job: {
        kind: "activity",
        activityId: String(event.object_id),
        athleteId,
        eventTime: event.event_time
      }
    };
  }

  if (event.aspect_type === "update" && event.updates?.authorized === "false") {
    return {
      status: "accepted",
      event,
      job: { kind: "deauthorize", athleteId, eventTime: event.event_time }
    };
  }

  return { status: "ignored", event };
}

const webhookJobSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("activity"),
    activityId: z.string().regex(/^\d+$/),
    athleteId: z.string().regex(/^\d+$/),
    eventTime: z.number()
  }),
  z.object({
    kind: z.literal("deauthorize"),
    athleteId: z.string().regex(/^\d+$/),
    eventTime: z.number()
  })
]);

/** Reads a queue message back into a job; throws on anything malformed. */
export function parseWebhookJob(messageBody: string): WebhookJob {
  return webhookJobSchema.parse(JSON.parse(messageBody));
}

/** A short name for a job in logs. */
export function describeWebhookJob(job: WebhookJob) {
  return job.kind === "activity"
    ? `activity ${job.activityId} (athlete ${job.athleteId})`
    : `deauthorize athlete ${job.athleteId}`;
}
