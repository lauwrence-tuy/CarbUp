import type { ExportKind } from "./export-token";
import { prisma } from "./prisma";

/** CSV exports of a user's own data: every activity, and every food log entry. */

type Cell = string | number | null | undefined | Date;

function escapeCell(value: Cell) {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  // Spreadsheet apps run cells starting with = + - @ as formulas: prefix them
  // so a food or ride name can't become one (CSV injection).
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;

  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(header: string[], rows: Cell[][]) {
  return [header, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}

export async function buildActivitiesCsv(userId: string) {
  const activities = await prisma.activity.findMany({
    where: { userId },
    orderBy: { startDate: "asc" },
    select: {
      stravaActivityId: true,
      startDate: true,
      name: true,
      type: true,
      distance: true,
      movingTime: true,
      calories: true,
      sufferScore: true
    }
  });

  return toCsv(
    ["strava_activity_id", "start_time_utc", "name", "type", "distance_m", "moving_time_s", "calories_kcal", "relative_effort"],
    activities.map((a) => [a.stravaActivityId, a.startDate, a.name, a.type, a.distance, a.movingTime, a.calories, a.sufferScore])
  );
}

export async function buildFoodLogCsv(userId: string) {
  const entries = await prisma.foodLog.findMany({
    where: { userId },
    orderBy: [{ dateKey: "asc" }, { createdAt: "asc" }],
    select: {
      dateKey: true,
      meal: true,
      name: true,
      brand: true,
      serving: true,
      grams: true,
      calories: true,
      protein: true,
      carbs: true,
      fat: true
    }
  });

  const round = (value: number) => Math.round(value * 10) / 10;

  return toCsv(
    ["date", "meal", "food", "brand", "serving", "grams", "calories_kcal", "protein_g", "carbs_g", "fat_g"],
    entries.map((e) => [
      e.dateKey,
      e.meal,
      e.name,
      e.brand,
      e.serving,
      round(e.grams),
      round(e.calories),
      round(e.protein),
      round(e.carbs),
      round(e.fat)
    ])
  );
}

export function buildExportCsv(userId: string, kind: ExportKind) {
  return kind === "activities" ? buildActivitiesCsv(userId) : buildFoodLogCsv(userId);
}

export function exportFileName(kind: ExportKind, now = new Date()) {
  return `carbup-${kind}-${now.toISOString().slice(0, 10)}.csv`;
}
