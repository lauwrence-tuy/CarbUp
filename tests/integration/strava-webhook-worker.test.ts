import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/token-crypto";
import { processWebhookJob, RetryableJobError } from "@/lib/strava-webhook-worker";
import type { WebhookJob } from "@/lib/strava-webhook";
import { server } from "@/tests/msw/server";
import {
  invalidClientHandler,
  revokedRefreshTokenHandler,
  STRAVA,
  stravaActivity,
  stravaTokenResponse
} from "@/tests/msw/fixtures";
import { createUser } from "./helpers/factories";

function activityJob(athleteId: string, activityId = "42"): WebhookJob {
  return { kind: "activity", activityId, athleteId, eventTime: 1_700_000_000 };
}

function deauthorizeJob(athleteId: string): WebhookJob {
  return { kind: "deauthorize", athleteId, eventTime: 1_700_000_000 };
}

/** Strava's activity detail endpoint answering with one activity. */
function activityDetail(body: Record<string, unknown>, onRequest?: (request: Request) => void) {
  return http.get(STRAVA.activity, ({ request }) => {
    onRequest?.(request);
    return HttpResponse.json(body);
  });
}

function storedActivities() {
  return prisma.activity.findMany({
    orderBy: { stravaActivityId: "asc" },
    select: { stravaActivityId: true, userId: true, name: true, calories: true }
  });
}

describe("processWebhookJob: activity events", () => {
  it("creates the activity from Strava's detail, calories included", async () => {
    const user = await createUser();
    let authorization: string | null = null;
    server.use(
      activityDetail(
        { ...stravaActivity({ id: 42, calories: 720 }), athlete: { id: Number(user.stravaId) } },
        (request) => {
          authorization = request.headers.get("authorization");
        }
      )
    );

    expect(await processWebhookJob(activityJob(user.stravaId))).toBe("created");
    expect(authorization).toBe("Bearer stored-access-token");
    expect(await storedActivities()).toEqual([
      { stravaActivityId: "42", userId: user.id, name: "Ride 42", calories: 720 }
    ]);
  });

  it("is idempotent: the same event delivered twice stores one activity", async () => {
    const user = await createUser();
    server.use(activityDetail(stravaActivity({ id: 42, calories: 720 })));

    const outcomes = [
      await processWebhookJob(activityJob(user.stravaId)),
      await processWebhookJob(activityJob(user.stravaId))
    ];

    expect(outcomes).toEqual(["created", "unchanged"]);
    expect(await prisma.activity.count()).toBe(1);
  });

  it("handles two deliveries of the same event at once", async () => {
    const user = await createUser();
    server.use(activityDetail(stravaActivity({ id: 42, calories: 720 })));

    const outcomes = await Promise.all([
      processWebhookJob(activityJob(user.stravaId)),
      processWebhookJob(activityJob(user.stravaId))
    ]);

    expect(outcomes).toContain("created");
    expect(await prisma.activity.count()).toBe(1);
  });

  it("applies a rename without wiping stored calories", async () => {
    const user = await createUser();
    await prisma.activity.create({
      data: {
        userId: user.id,
        stravaActivityId: "42",
        name: "Morning Ride",
        type: "Ride",
        startDate: new Date(),
        calories: 900
      }
    });
    server.use(activityDetail(stravaActivity({ id: 42, name: "Hill repeats" })));

    expect(await processWebhookJob(activityJob(user.stravaId))).toBe("updated");
    expect(await storedActivities()).toEqual([
      { stravaActivityId: "42", userId: user.id, name: "Hill repeats", calories: 900 }
    ]);
  });

  it("deletes the stored activity when Strava no longer has it", async () => {
    const user = await createUser();
    await prisma.activity.create({
      data: { userId: user.id, stravaActivityId: "42", name: "Gone", type: "Ride", startDate: new Date() }
    });
    server.use(http.get(STRAVA.activity, () => HttpResponse.json({ message: "Record Not Found" }, { status: 404 })));

    expect(await processWebhookJob(activityJob(user.stravaId))).toBe("deleted");
    expect(await processWebhookJob(activityJob(user.stravaId))).toBe("not-found");
    expect(await prisma.activity.count()).toBe(0);
  });

  it("never deletes another user's activity", async () => {
    const owner = await createUser();
    const other = await createUser();
    await prisma.activity.create({
      data: { userId: owner.id, stravaActivityId: "42", name: "Mine", type: "Ride", startDate: new Date() }
    });
    server.use(http.get(STRAVA.activity, () => HttpResponse.json({}, { status: 404 })));

    expect(await processWebhookJob(activityJob(other.stravaId))).toBe("not-found");
    expect(await prisma.activity.count()).toBe(1);
  });

  it("skips an activity Strava says belongs to a different athlete", async () => {
    const user = await createUser();
    server.use(activityDetail({ ...stravaActivity({ id: 42 }), athlete: { id: 1 } }));

    expect(await processWebhookJob(activityJob(user.stravaId))).toBe("other-athlete");
    expect(await prisma.activity.count()).toBe(0);
  });

  it("does nothing for athletes who are not CarbUp users", async () => {
    // No Strava handler: any request would fail the test.
    expect(await processWebhookJob(activityJob("999999"))).toBe("unknown-athlete");
  });

  it("refreshes an expired token and stores the new one encrypted", async () => {
    const user = await createUser({ tokenExpiresAt: new Date(Date.now() - 1000) });
    let authorization: string | null = null;
    server.use(
      http.post(STRAVA.token, () => HttpResponse.json(stravaTokenResponse())),
      activityDetail(stravaActivity({ id: 42 }), (request) => {
        authorization = request.headers.get("authorization");
      })
    );

    expect(await processWebhookJob(activityJob(user.stravaId))).toBe("created");
    expect(authorization).toBe("Bearer new-access-token");
    const saved = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(decryptToken(saved.accessToken)).toBe("new-access-token");
  });

  it("stops without retrying when the athlete has revoked access", async () => {
    const user = await createUser({ tokenExpiresAt: new Date(Date.now() - 1000) });
    server.use(revokedRefreshTokenHandler());

    expect(await processWebhookJob(activityJob(user.stravaId))).toBe("token-revoked");
  });

  it("throws a retryable error when Strava rate-limits the call", async () => {
    const user = await createUser();
    server.use(http.get(STRAVA.activity, () => HttpResponse.json({}, { status: 429 })));

    await expect(processWebhookJob(activityJob(user.stravaId))).rejects.toBeInstanceOf(RetryableJobError);
    expect(await prisma.activity.count()).toBe(0);
  });

  it("throws a retryable error when Strava is down", async () => {
    const user = await createUser();
    server.use(http.get(STRAVA.activity, () => HttpResponse.json({}, { status: 503 })));

    await expect(processWebhookJob(activityJob(user.stravaId))).rejects.toThrow("Strava returned 503");
  });
});

describe("processWebhookJob: revoked access", () => {
  it("deletes the user and their activities once Strava confirms the token is dead", async () => {
    const user = await createUser();
    await prisma.activity.create({
      data: { userId: user.id, stravaActivityId: "42", name: "Ride", type: "Ride", startDate: new Date() }
    });
    server.use(http.get(STRAVA.athlete, () => HttpResponse.json({ message: "Authorization Error" }, { status: 401 })));

    expect(await processWebhookJob(deauthorizeJob(user.stravaId))).toBe("user-deleted");
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.activity.count()).toBe(0);
  });

  it("deletes the user when their refresh token no longer works", async () => {
    const user = await createUser({ tokenExpiresAt: new Date(Date.now() - 1000) });
    server.use(revokedRefreshTokenHandler());

    expect(await processWebhookJob(deauthorizeJob(user.stravaId))).toBe("user-deleted");
    expect(await prisma.user.count()).toBe(0);
  });

  it.each([400, 401] as const)(
    "keeps the user when Strava rejects CarbUp's own credentials (%i)",
    async (status) => {
      const user = await createUser({ tokenExpiresAt: new Date(Date.now() - 1000) });
      server.use(invalidClientHandler(status));

      await expect(processWebhookJob(deauthorizeJob(user.stravaId))).rejects.toThrow("Application");
      expect(await prisma.user.count()).toBe(1);
    }
  );

  it("keeps the user when their tokens were replaced during the check", async () => {
    const user = await createUser();
    server.use(
      http.get(STRAVA.athlete, async () => {
        await prisma.user.update({ where: { id: user.id }, data: { refreshToken: "replaced" } });
        return HttpResponse.json({}, { status: 401 });
      })
    );

    await expect(processWebhookJob(deauthorizeJob(user.stravaId))).rejects.toBeInstanceOf(RetryableJobError);
    expect(await prisma.user.count()).toBe(1);
  });

  it("keeps the user when Strava still accepts their token (a forged event)", async () => {
    const user = await createUser();
    server.use(http.get(STRAVA.athlete, () => HttpResponse.json({ id: Number(user.stravaId) })));

    expect(await processWebhookJob(deauthorizeJob(user.stravaId))).toBe("still-authorized");
    expect(await prisma.user.count()).toBe(1);
  });

  it("retries when Strava cannot answer", async () => {
    const user = await createUser();
    server.use(http.get(STRAVA.athlete, () => HttpResponse.json({}, { status: 500 })));

    await expect(processWebhookJob(deauthorizeJob(user.stravaId))).rejects.toBeInstanceOf(RetryableJobError);
    expect(await prisma.user.count()).toBe(1);
  });

  it("does nothing for athletes who are not CarbUp users", async () => {
    expect(await processWebhookJob(deauthorizeJob("999999"))).toBe("unknown-athlete");
  });
});
