import { SendMessageBatchCommand, SQSClient } from "@aws-sdk/client-sqs";
import type { WebhookJob } from "@/lib/strava-webhook";
import type { CatchUpSummary } from "@/lib/strava-catch-up";
import { loadParameters } from "./config";

/**
 * Nightly catch-up (EventBridge Scheduler): queues worker jobs for activities
 * whose webhook was missed. Throws when a user could not be checked, so the
 * function's error alarm tells you; a rate-limited or capped night is normal
 * and resumes the next night.
 */

type Deps = {
  loadParameters: () => Promise<unknown>;
  run: (enqueue: (jobs: WebhookJob[]) => Promise<void>) => Promise<CatchUpSummary>;
  enqueue: (jobs: WebhookJob[]) => Promise<void>;
};

// SendMessageBatch takes at most 10 messages.
const BATCH_SIZE = 10;
let sqs: SQSClient | undefined;

export async function sendJobs(jobs: WebhookJob[], client: Pick<SQSClient, "send"> = (sqs ??= new SQSClient({}))) {
  for (let start = 0; start < jobs.length; start += BATCH_SIZE) {
    const batch = jobs.slice(start, start + BATCH_SIZE);
    const result = await client.send(
      new SendMessageBatchCommand({
        QueueUrl: process.env.QUEUE_URL,
        Entries: batch.map((job, index) => ({ Id: String(index), MessageBody: JSON.stringify(job) }))
      })
    );

    if (result.Failed && result.Failed.length > 0) {
      throw new Error(`Could not queue ${result.Failed.length} of ${batch.length} catch-up jobs.`);
    }
  }
}

const defaultDeps: Deps = {
  loadParameters: () => loadParameters(),
  // Imported after loadParameters so Prisma sees DATABASE_URL.
  run: async (enqueue) => {
    const { runStravaCatchUp } = await import("@/lib/strava-catch-up");
    return runStravaCatchUp({ enqueue });
  },
  enqueue: (jobs) => sendJobs(jobs)
};

export function createCatchUpHandler(deps: Deps = defaultDeps) {
  return async () => {
    await deps.loadParameters();
    const summary = await deps.run(deps.enqueue);
    console.log(JSON.stringify({ message: "catch-up done", ...summary }));

    if (summary.failed > 0) {
      throw new Error(`Catch-up could not check ${summary.failed} of ${summary.users} users.`);
    }

    return summary;
  };
}

export const handler = createCatchUpHandler();
