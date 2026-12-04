import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as exportRoute } from "@/app/api/export/route";
import { buildActivitiesCsv, buildFoodLogCsv } from "@/lib/data-export";
import { verifyExportToken } from "@/lib/export-token";
import { prisma } from "@/lib/prisma";
import { createUser, request, signInAs } from "./helpers/factories";

const EXPORT_URL = "https://abc.execute-api.us-east-2.amazonaws.com/export";
const SECRET = "integration-export-secret";

function configureExports() {
  vi.stubEnv("EXPORT_API_URL", EXPORT_URL);
  vi.stubEnv("EXPORT_SIGNING_SECRET", SECRET);
}

function addFood(userId: string, name: string, dateKey = "2026-12-01") {
  return prisma.foodLog.create({
    data: {
      userId,
      dateKey,
      meal: "breakfast",
      name,
      serving: "1 cup",
      baseGrams: 100,
      grams: 240,
      calories: 307.25,
      protein: 10.04,
      carbs: 54.9,
      fat: 5.3
    }
  });
}

describe("GET /api/export", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("requires a session", async () => {
    configureExports();
    expect((await exportRoute(request("/api/export?kind=activities"))).status).toBe(401);
  });

  it("rejects unknown exports", async () => {
    configureExports();
    signInAs((await createUser()).id);

    expect((await exportRoute(request("/api/export?kind=tokens"))).status).toBe(400);
    expect((await exportRoute(request("/api/export"))).status).toBe(400);
  });

  it("answers 503 until exports are configured", async () => {
    signInAs((await createUser()).id);

    expect((await exportRoute(request("/api/export?kind=activities"))).status).toBe(503);
  });

  it("redirects to the AWS export endpoint with a token for this user and file", async () => {
    configureExports();
    const user = await createUser();
    signInAs(user.id);

    const response = await exportRoute(request("/api/export?kind=food-log"));
    const location = new URL(response.headers.get("location")!);

    expect(response.status).toBe(303);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(`${location.origin}${location.pathname}`).toBe(EXPORT_URL);
    expect(verifyExportToken(location.searchParams.get("token") ?? undefined, SECRET)).toEqual({
      userId: user.id,
      kind: "food-log"
    });
  });
});

describe("CSV exports", () => {
  it("exports only the user's own activities, oldest first", async () => {
    const user = await createUser();
    const other = await createUser();
    await prisma.activity.createMany({
      data: [
        { userId: user.id, stravaActivityId: "2", name: "Hills, again", type: "Ride", startDate: new Date("2026-12-02T15:00:00Z"), distance: 40000, movingTime: 5400, calories: 900 },
        { userId: user.id, stravaActivityId: "1", name: "Easy spin", type: "Ride", startDate: new Date("2026-12-01T15:00:00Z") },
        { userId: other.id, stravaActivityId: "3", name: "Not yours", type: "Run", startDate: new Date("2026-12-01T15:00:00Z") }
      ]
    });

    const csv = await buildActivitiesCsv(user.id);

    expect(csv.split("\r\n")).toEqual([
      "strava_activity_id,start_time_utc,name,type,distance_m,moving_time_s,calories_kcal,relative_effort",
      "1,2026-12-01T15:00:00.000Z,Easy spin,Ride,,,,",
      '2,2026-12-02T15:00:00.000Z,"Hills, again",Ride,40000,5400,900,',
      ""
    ]);
  });

  it("exports only the user's own food log, rounded to one decimal", async () => {
    const user = await createUser();
    const other = await createUser();
    await addFood(user.id, "Oatmeal");
    await addFood(other.id, "Someone else's toast");

    const csv = await buildFoodLogCsv(user.id);

    expect(csv.split("\r\n")).toEqual([
      "date,meal,food,brand,serving,grams,calories_kcal,protein_g,carbs_g,fat_g",
      "2026-12-01,breakfast,Oatmeal,,1 cup,240,307.3,10,54.9,5.3",
      ""
    ]);
  });

  it("exports just the header for a user with no data", async () => {
    const user = await createUser();

    expect(await buildFoodLogCsv(user.id)).toBe(
      "date,meal,food,brand,serving,grams,calories_kcal,protein_g,carbs_g,fat_g\r\n"
    );
  });
});
