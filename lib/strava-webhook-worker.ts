import { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "./prisma";
import { getFreshStravaAccessToken, isRevokedTokenError } from "./strava";
import {
  getChangedFields,
  toActivityFields,
  type StravaActivity
} from "./strava-activities";
import type { WebhookJob } from "./strava-webhook";

const STRAVA_API = "https://www.strava.com/api/v3";

/** What a job did, for logs and tests. Anything that should retry throws. */
export type JobOutcome =
  | "created"
  | "updated"
  | "unchanged"
  | "deleted"
  | "not-found"
  | "unknown-athlete"
  | "other-athlete"
  | "token-revoked"
  | "user-deleted"
  | "still-authorized";

/** Thrown for answers worth retrying later (rate limits, Strava errors). */
export class RetryableJobError extends Error {
  name = "RetryableJobError";
}

type StravaActivityDetail = StravaActivity & { athlete?: { id?: number } };

const userTokenSelect = {
  id: true,
  accessToken: true,
  refreshToken: true,
  tokenExpiresAt: true
} as const;

function throwForStatus(response: Response, what: string): never {
  if (response.status === 429) {
    throw new RetryableJobError(`Strava rate limit reached while fetching ${what}.`);
  }

  throw new RetryableJobError(`Strava returned ${response.status} for ${what}.`);
}

/**
 * Brings one stored activity in line with Strava. The event only says which
 * activity changed: the worker fetches it, then creates, updates or deletes
 * the stored copy. Running the same job twice, or jobs out of order, ends in
 * the same state, so duplicate deliveries from the queue are harmless.
 */
async function reconcileActivity(job: Extract<WebhookJob, { kind: "activity" }>) {
  const user = await prisma.user.findUnique({
    where: { stravaId: job.athleteId },
    select: userTokenSelect
  });

  if (!user) {
    return "unknown-athlete" as const;
  }

  let accessToken: string;
  try {
    accessToken = await getFreshStravaAccessToken(user);
  } catch (error) {
    if (isRevokedTokenError(error)) {
      // The deauthorize event that follows removes the user.
      return "token-revoked" as const;
    }
    throw error;
  }

  const response = await fetch(`${STRAVA_API}/activities/${job.activityId}`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  if (response.status === 401) {
    return "token-revoked" as const;
  }

  if (response.status === 404) {
    // Deleted on Strava (or otherwise no longer readable by CarbUp).
    const { count } = await prisma.activity.deleteMany({
      where: { stravaActivityId: job.activityId, userId: user.id }
    });
    return count > 0 ? ("deleted" as const) : ("not-found" as const);
  }

  if (!response.ok) {
    throwForStatus(response, `activity ${job.activityId}`);
  }

  const detail = (await response.json()) as StravaActivityDetail;

  if (detail.athlete?.id !== undefined && String(detail.athlete.id) !== job.athleteId) {
    return "other-athlete" as const;
  }

  const fields = toActivityFields(detail);

  return saveActivity(user.id, job.activityId, fields);
}

async function saveActivity(
  userId: string,
  stravaActivityId: string,
  fields: ReturnType<typeof toActivityFields>,
  retried = false
): Promise<JobOutcome> {
  const stored = await prisma.activity.findUnique({
    where: { stravaActivityId },
    select: {
      userId: true,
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

  if (stored) {
    if (stored.userId !== userId) {
      return "other-athlete";
    }

    const changes = getChangedFields(stored, fields);
    if (!changes) {
      return "unchanged";
    }

    await prisma.activity.update({ where: { stravaActivityId }, data: changes });
    return "updated";
  }

  try {
    await prisma.activity.create({ data: { userId, stravaActivityId, ...fields } });
    return "created";
  } catch (error) {
    // Another delivery of the same event created it first: update instead.
    if (
      !retried &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return saveActivity(userId, stravaActivityId, fields, true);
    }
    throw error;
  }
}

/**
 * Strava does not sign webhook events, so "access revoked" is confirmed with
 * Strava before the user's data is deleted: their tokens must no longer work.
 */
async function handleDeauthorization(job: Extract<WebhookJob, { kind: "deauthorize" }>) {
  const user = await prisma.user.findUnique({
    where: { stravaId: job.athleteId },
    select: userTokenSelect
  });

  if (!user) {
    return "unknown-athlete" as const;
  }

  let revoked = false;
  try {
    const accessToken = await getFreshStravaAccessToken(user);
    const response = await fetch(`${STRAVA_API}/athlete`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (response.status === 401) {
      revoked = true;
    } else if (!response.ok) {
      throwForStatus(response, `athlete ${job.athleteId}`);
    }
  } catch (error) {
    if (!isRevokedTokenError(error)) {
      throw error;
    }
    revoked = true;
  }

  if (!revoked) {
    return "still-authorized" as const;
  }

  // Same as "Disconnect Strava" in settings: the user and their data go.
  // Only if their tokens are still the ones just checked: a sign-in or refresh
  // elsewhere in the meantime replaces them, so check again with the new ones.
  const { count } = await prisma.user.deleteMany({
    where: { id: user.id, refreshToken: user.refreshToken }
  });

  if (count === 0) {
    throw new RetryableJobError(`Tokens for athlete ${job.athleteId} changed during the check.`);
  }

  return "user-deleted" as const;
}

export async function processWebhookJob(job: WebhookJob): Promise<JobOutcome> {
  return job.kind === "activity" ? reconcileActivity(job) : handleDeauthorization(job);
}
