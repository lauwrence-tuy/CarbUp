import { DAY_TYPE_LABELS, formatMinutes, type FuelingPlan } from "@/lib/fueling";

/**
 * The coach's plain-sentence explanation, built from the plan without the
 * model. No server-only imports, so client components (the sample dashboard)
 * can use it too.
 */

export type CoachMessage = {
  headline: string;
  advice: string;
  actions: string[];
};

export const COACH_DISCLAIMER =
  "General sports-nutrition guidance from your logged rides and food. Not medical or dietary advice.";

export const MAX_ACTIONS = 3;

/** The same explanation without the model: used when AI is off, limited or fails. */
export function templateCoach(plan: FuelingPlan): CoachMessage {
  const { carbs, protein, recovery, duringRide } = plan;
  const dayLabel = DAY_TYPE_LABELS[plan.dayType].toLowerCase();
  const trained =
    plan.trainingMinutes > 0 ? `${formatMinutes(plan.trainingMinutes)} of training` : "no training logged";

  const headline =
    plan.isToday && carbs.remainingG > 0
      ? `About ${carbs.remainingG} g of carbs still to go today.`
      : `${carbs.eatenG} g of ${carbs.targetG} g carbs on this ${dayLabel}.`;

  const advice = [
    `With ${trained}, this is a ${dayLabel}: ${carbs.perKgMin}–${carbs.perKgMax} g of carbs per kg, about ${carbs.minG}–${carbs.maxG} g for you.`,
    `Protein target is ${protein.targetG} g (${protein.perKg} g/kg), and you've logged ${protein.eatenG} g.`
  ].join(" ");

  const actions: string[] = [];

  if (recovery) {
    actions.push(`After a ride like this, have about ${recovery.carbsG} g of carbs and ${recovery.proteinG} g of protein within the first hour.`);
  }

  if (duringRide) {
    actions.push(`On rides of ${formatMinutes(duringRide.rideMinutes)}, take in ${duringRide.carbsPerHourMin}–${duringRide.carbsPerHourMax} g of carbs per hour.`);
  }

  if (plan.weightIsDefault) {
    actions.push("Set your weight in Settings so these targets fit you.");
  }

  return { headline, advice, actions: actions.slice(0, MAX_ACTIONS) };
}
