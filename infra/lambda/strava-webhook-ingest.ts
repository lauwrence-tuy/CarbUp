import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import {
  answerSubscriptionChallenge,
  describeWebhookJob,
  parseWebhookEvent,
  type WebhookJob
} from "@/lib/strava-webhook";
import { loadParameters } from "./config";

/**
 * Strava webhook endpoint behind API Gateway. Strava wants an answer within
 * two seconds, so this only checks the event and puts a job on the queue; the
 * worker does the Strava and database calls.
 */

type Deps = {
  loadParameters: () => Promise<unknown>;
  enqueue: (job: WebhookJob) => Promise<void>;
};

let sqs: SQSClient | undefined;

const defaultDeps: Deps = {
  loadParameters: () => loadParameters(),
  enqueue: async (job) => {
    sqs ??= new SQSClient({});
    await sqs.send(
      new SendMessageCommand({
        QueueUrl: process.env.QUEUE_URL,
        MessageBody: JSON.stringify(job)
      })
    );
  }
};

function json(statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  };
}

function log(message: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ message, ...fields }));
}

function readBody(event: APIGatewayProxyEventV2): unknown {
  if (!event.body) return undefined;
  const text = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;

  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function createIngestHandler(deps: Deps = defaultDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    await deps.loadParameters();
    const method = event.requestContext.http.method;

    if (method === "GET") {
      const result = answerSubscriptionChallenge(
        event.queryStringParameters ?? {},
        process.env.STRAVA_VERIFY_TOKEN ?? ""
      );
      log(result.ok ? "subscription challenge answered" : "subscription challenge refused");
      return result.ok ? json(200, result.body) : json(403, { error: "Forbidden" });
    }

    if (method !== "POST") {
      return json(405, { error: "Method not allowed" });
    }

    const parsed = parseWebhookEvent(readBody(event), process.env.STRAVA_SUBSCRIPTION_ID ?? "");

    switch (parsed.status) {
      case "invalid":
        log("event rejected: invalid body");
        return json(400, { error: "Invalid event" });
      case "wrong-subscription":
        log("event rejected: unknown subscription");
        return json(403, { error: "Forbidden" });
      case "ignored":
        log("event ignored", {
          objectType: parsed.event.object_type,
          aspectType: parsed.event.aspect_type
        });
        return json(200, { ok: true });
      case "accepted":
        // A failed send returns 500, so Strava retries the event.
        await deps.enqueue(parsed.job);
        log("event queued", { job: describeWebhookJob(parsed.job), aspectType: parsed.event.aspect_type });
        return json(200, { ok: true });
    }
  };
}

export const handler = createIngestHandler();
