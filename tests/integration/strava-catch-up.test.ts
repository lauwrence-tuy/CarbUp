import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { LOOKBACK_DAYS, runStravaCatchUp } from "@/lib/strava-catch-up";
import type { WebhookJob } from "@/lib/strava-webhook";
import { server } from "@/tests/msw/server";
import {
  invalidClientHandler,
  revokedRefreshTokenHandler,
  STRAVA,
  stravaActivitiesHandler,
  stravaActivity
} from "@/tests/msw/fixtures";
import { createUser } from "./helpers/factories";

const DAY_MS = 24 * 60 * 60 * 1000;
// One start time for the stored copy and Strava's copy of each activity.
const START = new Date(Date.now() - 2 * DAY_MS).toISOString();
const ride = (id: number, overrides: Record<string, unknown> = {}) =>
  stravaActivity({ id, start_date: START, ...overrides });

function collector() {
  const jobs: WebhookJob[] = [];
  const enqueue = vi.fn(async (batch: WebhookJob[]) => {
    jobs.push(...batch);
  });
  return { jobs, enqueue };
}

async function storeActivity(userId: string, id: number, overrides: Record<string, unknown> = {}) {
  const activity = ride(id);
  return prisma.activity.create({
    data: {
      userId,
      stravaActivityId: String(id),
      name: activity.name,
      type: activity.sport_type!,
      startDate: new Date(activity.start_date),
      distance: activity.distance,
      movingTime: activity.moving_time,
      calories: 700,
      ...overrides
    }
  });
}

describe("runStravaCatchUp", () => {
  it("queues missing, changed and deleted activities, and nothing else", async () => {
    const user = await createUser();
    await storeActivity(user.id, 1);
    await storeActivity(user.id, 2);
    await storeActivity(user.id, 3);
    let after: string | null = null;
    server.use(
      stravaActivitiesHandler(
        [ride(1), ride(2, { name: "Renamed" }), ride(4)],
        (request) => {
          after = new URL(request.url).searchParams.get("after");
        }
      )
    );
    const { jobs, enqueue } = collector();
    const now = new Date();

    const summary = await runStravaCatchUp({ enqueue, now });

    expect(Number(after)).toBe(Math.floor(now.getTime() / 1000) - LOOKBACK_DAYS * 24 * 60 * 60);
    expect(jobs.map((job) => (job.kind === "activity" ? job.activityId : job.kind)).sort()).toEqual(["2", "3", "4"]);
    expect(jobs.every((job) => job.athleteId === user.stravaId)).toBe(true);
    expect(summary).toMatchObject({ users: 1, usersChecked: 1, activitiesSeen: 3, queued: 3, failed: 0 });
    // The catch-up job only queues; the worker does the writing.
    expect(await prisma.activity.count()).toBe(3);
  });

  it("ignores activities older than the look-back window", async () => {
    const user = await createUser();
    await storeActivity(user.id, 1, { startDate: new Date(Date.now() - (LOOKBACK_DAYS + 2) * DAY_MS) });
    server.use(stravaActivitiesHandler([]));
    const { jobs, enqueue } = collector();

    await runStravaCatchUp({ enqueue });

    expect(jobs).toEqual([]);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("queues a deauthorize job when a user's refresh token no longer works", async () => {
    const user = await createUser({ tokenExpiresAt: new Date(Date.now() - 1000) });
    server.use(revokedRefreshTokenHandler());
    const { jobs, enqueue } = collector();

    const summary = await runStravaCatchUp({ enqueue });

    expect(jobs).toEqual([{ kind: "deauthorize", athleteId: user.stravaId, eventTime: expect.any(Number) }]);
    expect(summary).toMatchObject({ revoked: 1, usersChecked: 0 });
  });

  it.each([400, 401] as const)(
    "queues no deletions when Strava rejects CarbUp's own credentials (%i)",
    async (status) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      await createUser({ tokenExpiresAt: new Date(Date.now() - 1000) });
      await createUser({ tokenExpiresAt: new Date(Date.now() - 1000) });
      server.use(invalidClientHandler(status));
      const { jobs, enqueue } = collector();

      const summary = await runStravaCatchUp({ enqueue });

      // Failed users make the Lambda throw, which raises the catch-up alarm.
      expect(jobs).toEqual([]);
      expect(summary).toMatchObject({ revoked: 0, failed: 2 });
    }
  );

  it("stops for the night when Strava rate-limits, leaving the rest for tomorrow", async () => {
    await createUser();
    await createUser();
    let calls = 0;
    server.use(
      http.get(STRAVA.activities, () => {
        calls += 1;
        return HttpResponse.json({}, { status: 429 });
      })
    );
    const { enqueue } = collector();

    const summary = await runStravaCatchUp({ enqueue });

    expect(calls).toBe(1);
    expect(summary).toMatchObject({ users: 2, usersChecked: 0, rateLimited: true });
  });

  it("counts a failed user and carries on with the next", async () => {
    await createUser();
    await createUser();
    let calls = 0;
    server.use(
      http.get(STRAVA.activities, () => {
        calls += 1;
        return calls === 1 ? HttpResponse.json({}, { status: 500 }) : HttpResponse.json([stravaActivity({ id: 5 })]);
      })
    );
    const { jobs, enqueue } = collector();

    const summary = await runStravaCatchUp({ enqueue });

    expect(summary).toMatchObject({ failed: 1, usersChecked: 1, queued: 1 });
    expect(jobs).toHaveLength(1);
  });

  it("never queues more than the nightly cap", async () => {
    await createUser();
    server.use(stravaActivitiesHandler([1, 2, 3, 4, 5].map((id) => stravaActivity({ id }))));
    const { jobs, enqueue } = collector();

    const summary = await runStravaCatchUp({ enqueue, maxJobs: 3 });

    expect(jobs).toHaveLength(3);
    expect(summary).toMatchObject({ queued: 3, capped: true });
  });

  it("does nothing when there are no users", async () => {
    const { enqueue } = collector();

    expect(await runStravaCatchUp({ enqueue })).toMatchObject({ users: 0, queued: 0 });
    expect(enqueue).not.toHaveBeenCalled();
  });
});
