import { prisma } from "./prisma";
import { getFreshStravaAccessToken, StravaRequestError } from "./strava";
import { getChangedFields, toActivityFields, type StravaActivity } from "./strava-activities";
import type { WebhookJob } from "./strava-webhook";

/**
 * Nightly catch-up for missed webhooks. Strava stops retrying an event after
 * three failed deliveries, so one can be lost for good. Once a night this
 * compares each user's last few days on Strava with what CarbUp stored and
 * queues a normal webhook job for every activity that is missing, different,
 * still without calories, or gone from Strava. The webhook worker then does
 * the actual fetching and writing, with its usual retries and dead-letter
 * queue, so this job itself never writes activity data.
 */

const STRAVA_ACTIVITIES_URL = "https://www.strava.com/api/v3/athlete/activities";
const DAY_SECONDS = 24 * 60 * 60;
export const LOOKBACK_DAYS = 3;
// Each queued job costs the worker one Strava request (100 per 15 minutes,
// shared with the website), so one night never queues more than this.
export const MAX_JOBS_PER_RUN = 60;

export type CatchUpSummary = {
  users: number;
  usersChecked: number;
  activitiesSeen: number;
  queued: number;
  revoked: number;
  failed: number;
  /** Strava throttled us: the remaining users wait for the next night. */
  rateLimited: boolean;
  /** Stopped at MAX_JOBS_PER_RUN; the rest is picked up the next night. */
  capped: boolean;
};

type Enqueue = (jobs: WebhookJob[]) => Promise<void>;

function isRevokedTokenError(error: unknown) {
  return error instanceof StravaRequestError && (error.status === 400 || error.status === 401);
}

/** Which of one user's recent activities need a worker job. */
export function findActivitiesToReconcile(
  summaries: StravaActivity[],
  stored: Array<{
    stravaActivityId: string;
    name: string;
    type: string;
    startDate: Date;
    distance: number | null;
    movingTime: number | null;
    calories: number | null;
    sufferScore: number | null;
  }>
) {
  const storedById = new Map(stored.map((activity) => [activity.stravaActivityId, activity]));
  const onStrava = new Set(summaries.map((activity) => String(activity.id)));
  const ids: string[] = [];

  for (const summary of summaries) {
    const id = String(summary.id);
    const saved = storedById.get(id);

    if (!saved || saved.calories === null || getChangedFields(saved, toActivityFields(summary))) {
      ids.push(id);
    }
  }

  // Stored but no longer listed: deleted (or hidden) on Strava. The worker
  // confirms with Strava before it deletes anything.
  for (const activity of stored) {
    if (!onStrava.has(activity.stravaActivityId)) {
      ids.push(activity.stravaActivityId);
    }
  }

  return ids;
}

export async function runStravaCatchUp({
  enqueue,
  now = new Date(),
  maxJobs = MAX_JOBS_PER_RUN
}: {
  enqueue: Enqueue;
  now?: Date;
  maxJobs?: number;
}): Promise<CatchUpSummary> {
  const windowStartSeconds = Math.floor(now.getTime() / 1000) - LOOKBACK_DAYS * DAY_SECONDS;
  const eventTime = Math.floor(now.getTime() / 1000);
  const users = await prisma.user.findMany({
    select: { id: true, stravaId: true, accessToken: true, refreshToken: true, tokenExpiresAt: true },
    orderBy: { createdAt: "asc" }
  });
  const summary: CatchUpSummary = {
    users: users.length,
    usersChecked: 0,
    activitiesSeen: 0,
    queued: 0,
    revoked: 0,
    failed: 0,
    rateLimited: false,
    capped: false
  };

  for (const user of users) {
    if (summary.queued >= maxJobs) {
      summary.capped = true;
      break;
    }

    let accessToken: string;
    try {
      accessToken = await getFreshStravaAccessToken(user);
    } catch (error) {
      if (isRevokedTokenError(error)) {
        // The worker confirms the revocation with Strava before deleting.
        await enqueue([{ kind: "deauthorize", athleteId: user.stravaId, eventTime }]);
        summary.revoked += 1;
        summary.queued += 1;
        continue;
      }
      summary.failed += 1;
      continue;
    }

    const url = new URL(STRAVA_ACTIVITIES_URL);
    url.searchParams.set("after", String(windowStartSeconds));
    url.searchParams.set("per_page", "200");
    const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });

    if (response.status === 429) {
      summary.rateLimited = true;
      break;
    }
    if (!response.ok) {
      summary.failed += 1;
      continue;
    }

    const summaries = (await response.json()) as StravaActivity[];
    const stored = await prisma.activity.findMany({
      where: { userId: user.id, startDate: { gte: new Date(windowStartSeconds * 1000) } },
      select: {
        stravaActivityId: true,
        name: true,
        type: true,
        startDate: true,
        distance: true,
        movingTime: true,
        calories: true,
        sufferScore: true
      }
    });

    summary.usersChecked += 1;
    summary.activitiesSeen += summaries.length;

    const ids = findActivitiesToReconcile(summaries, stored);
    const room = maxJobs - summary.queued;
    if (ids.length > room) {
      summary.capped = true;
    }

    const jobs: WebhookJob[] = ids.slice(0, room).map((activityId) => ({
      kind: "activity",
      activityId,
      athleteId: user.stravaId,
      eventTime
    }));

    if (jobs.length > 0) {
      await enqueue(jobs);
      summary.queued += jobs.length;
    }
  }

  return summary;
}
