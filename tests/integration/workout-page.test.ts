import { describe, expect, it, vi } from "vitest";
import ActivityRoute from "@/app/workout/[activitySlug]/page";
import { getActivitySlug } from "@/lib/activity-slug";
import { prisma } from "@/lib/prisma";
import { createUser, signInAs } from "./helpers/factories";

vi.mock("@/components/workouts/activity-detail-page", () => ({ ActivityDetailPage: () => null }));
// The map and charts come from Strava; these tests are about which workout opens.
vi.mock("@/lib/activity-visual-cache", () => ({ getActivityVisualData: vi.fn(async () => null) }));

function addRide(userId: string, stravaActivityId: string, startDate: string, calories: number) {
  return prisma.activity.create({
    data: {
      userId,
      stravaActivityId,
      name: "Morning Ride",
      type: "Ride",
      calories,
      startDate: new Date(startDate)
    }
  });
}

const open = (activitySlug: string) => ActivityRoute({ params: Promise.resolve({ activitySlug }) });

describe("/workout/[activitySlug]", () => {
  it("opens the workout that was clicked when several share a name", async () => {
    const user = await createUser();
    signInAs(user.id);
    const older = await addRide(user.id, "1001", "2026-06-01T15:00:00Z", 400);
    const newer = await addRide(user.id, "1002", "2026-06-08T15:00:00Z", 900);

    expect((await open(getActivitySlug(older))).props.activity.calories).toBe(400);
    expect((await open(getActivitySlug(newer))).props.activity.calories).toBe(900);
  });

  it("does not open another user's workout", async () => {
    const owner = await createUser();
    const ride = await addRide(owner.id, "1001", "2026-06-01T15:00:00Z", 400);
    signInAs((await createUser()).id);

    await expect(open(getActivitySlug(ride))).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("answers 404 for a link without an activity ID", async () => {
    signInAs((await createUser()).id);

    await expect(open("morning-ride")).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });
});
