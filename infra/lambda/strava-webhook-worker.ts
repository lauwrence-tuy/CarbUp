import type { SQSBatchResponse, SQSEvent } from "aws-lambda";
import { describeWebhookJob, parseWebhookJob, type WebhookJob } from "@/lib/strava-webhook";
import type { JobOutcome } from "@/lib/strava-webhook-worker";
import { loadParameters } from "./config";

/**
 * Queue consumer: brings CarbUp's copy of each activity in line with Strava.
 * Jobs that fail are reported one by one (partial batch response), so only
 * they are retried; after the queue's retry limit they move to the
 * dead-letter queue, which has an alarm.
 */

type Deps = {
  loadParameters: () => Promise<unknown>;
  processJob: (job: WebhookJob) => Promise<JobOutcome>;
};

const defaultDeps: Deps = {
  loadParameters: () => loadParameters(),
  // Imported only after loadParameters has put DATABASE_URL in process.env:
  // the Prisma client reads it when it is created.
  processJob: async (job) => {
    const { processWebhookJob } = await import("@/lib/strava-webhook-worker");
    return processWebhookJob(job);
  }
};

function log(message: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ message, ...fields }));
}

export function createWorkerHandler(deps: Deps = defaultDeps) {
  return async (event: SQSEvent): Promise<SQSBatchResponse> => {
    await deps.loadParameters();
    const batchItemFailures: SQSBatchResponse["batchItemFailures"] = [];

    // One at a time: Strava's rate limit and the database pool are shared.
    for (const record of event.Records) {
      const attempt = Number(record.attributes.ApproximateReceiveCount ?? "1");

      try {
        const job = parseWebhookJob(record.body);
        const outcome = await deps.processJob(job);
        log("job done", { job: describeWebhookJob(job), outcome, attempt });
      } catch (error) {
        log("job failed", {
          messageId: record.messageId,
          attempt,
          error: error instanceof Error ? `${error.name}: ${error.message}` : String(error)
        });
        batchItemFailures.push({ itemIdentifier: record.messageId });
      }
    }

    return { batchItemFailures };
  };
}

export const handler = createWorkerHandler();
