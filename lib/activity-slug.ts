/**
 * The last part of a workout's link: its name for people to read, then its
 * Strava ID, which is what the page looks up. Names alone aren't unique:
 * Strava calls every untitled morning ride "Morning Ride".
 */
export function getActivitySlug(activity: { name: string; stravaActivityId: string }) {
  const name = activity.name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return `${name || "activity"}-${activity.stravaActivityId}`;
}

/** The Strava activity ID at the end of a workout link, or null without one. */
export function getActivityIdFromSlug(slug: string) {
  return slug.match(/-(\d+)$/)?.[1] ?? null;
}
