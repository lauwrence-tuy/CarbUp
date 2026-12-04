"use client";

import Link from "next/link";
import { useActionState, useState, type ReactNode } from "react";
import {
  Activity,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Flame,
  LogOut,
  Mail,
  Scale,
  Shield,
  Target
} from "lucide-react";
import { Tag, Tile } from "@carbon/react";
import type { SettingsActionState } from "@/app/settings/actions";
import { APP_VERSION } from "@/lib/app-meta";
import {
  calculateBaseTdee,
  GOAL_ADJUSTMENTS,
  POUNDS_PER_KILOGRAM,
  type GoalType
} from "@/lib/calorie-settings";

type SettingsFormProps = {
  action: (
    state: SettingsActionState,
    formData: FormData
  ) => Promise<SettingsActionState>;
  initialSettings: {
    maintenanceCalories: number | null;
    goalType: string;
    goalAdjustment: number;
    everydayActivity: string;
    weight: number | null;
    units: string;
  };
  isStravaConnected: boolean;
  /** Show the CSV export links (only when the export service is configured). */
  isExportEnabled?: boolean;
};

const exportLinks = [
  { kind: "activities", label: "Activities" },
  { kind: "food-log", label: "Food log" }
];

const appVersion = APP_VERSION;

const initialActionState: SettingsActionState = {
  status: "idle",
  message: ""
};

const goals: Array<{
  value: GoalType;
  label: string;
  weeklyKg: number;
}> = [
  {
    value: "maintain",
    label: "Maintain",
    weeklyKg: 0
  },
  {
    value: "lose_slow",
    label: "Lose slow",
    weeklyKg: 0.25
  },
  {
    value: "lose_steady",
    label: "Lose steady",
    weeklyKg: 0.5
  },
  {
    value: "lose_fast",
    label: "Lose fast",
    weeklyKg: 0.75
  }
];

const activityOptions = [
  {
    value: "sedentary",
    label: "Sedentary",
    description: "Mostly seated days"
  },
  {
    value: "light",
    label: "Light",
    description: "Light walking or errands"
  },
  {
    value: "active",
    label: "Active",
    description: "On your feet often"
  },
  {
    value: "very_active",
    label: "Very active",
    description: "Physical job or busy days"
  }
];

const unitOptions = [
  {
    value: "imperial",
    label: "Imperial",
    description: "Pounds",
    unit: "lb"
  },
  {
    value: "metric",
    label: "Metric",
    description: "Kilograms",
    unit: "kg"
  }
];

const settingsLinks = [
  { href: "/settings/changelog", label: "What's New" },
  { href: "/settings/help-support", label: "Help & Support" },
  { href: "/settings/send-feedback", label: "Send Feedback" },
  { href: "/settings/privacy-policy", label: "Privacy Policy" },
  { href: "/settings/terms-of-use", label: "Terms of Use" }
];

function Panel({
  title,
  description,
  children,
  className = ""
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Tile className={`!p-6 ${className}`}>
      <div>
        <h2 className="cu-heading-02">{title}</h2>
        {description ? <p className="cu-helper mt-1 max-w-[36rem]">{description}</p> : null}
      </div>
      <div className="mt-5">{children}</div>
    </Tile>
  );
}

function Field({
  label,
  children
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-[0.72rem] font-bold uppercase tracking-[0.14em] text-cds-text-secondary">
        {label}
      </span>
      <div className="mt-2 rounded-[16px] border border-white/[0.06] bg-black/30 px-4 py-3">
        {children}
      </div>
    </label>
  );
}

function AppSelect({
  label,
  name,
  options,
  value,
  onChange
}: {
  label: string;
  name: string;
  options: Array<{
    value: string;
    label: string;
    description: string;
  }>;
  value: string;
  onChange: (value: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const selected = options.find((option) => option.value === value) ?? options[0];

  return (
    <div className="relative">
      <input name={name} type="hidden" value={value} />
      <span className="text-[0.72rem] font-bold uppercase tracking-[0.14em] text-cds-text-secondary">
        {label}
      </span>
      <button
        className="mt-2 flex min-h-[58px] w-full items-center justify-between gap-4 rounded-[16px] border border-white/[0.06] bg-black/30 px-4 py-3 text-left transition hover:border-cds-interactive hover:bg-black/40"
        onBlur={() => window.setTimeout(() => setIsOpen(false), 120)}
        onClick={() => setIsOpen((current) => !current)}
        type="button"
        aria-label={`${label}: ${selected.label}`}
        aria-expanded={isOpen}
      >
        <span className="min-w-0">
          <span className="block truncate text-base font-bold text-white">
            {selected.label}
          </span>
          <span className="mt-0.5 block truncate text-xs font-semibold text-cds-text-helper">
            {selected.description}
          </span>
        </span>
        <ChevronDown
          className={`size-5 shrink-0 text-cds-interactive transition ${
            isOpen ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen ? (
        <div className="absolute left-0 right-0 top-full z-20 mt-2 overflow-hidden rounded-[18px] border border-white/[0.08] bg-cds-layer-2 p-1.5 shadow-[var(--cu-shadow-card)]">
          {options.map((option) => {
            const selectedOption = option.value === value;

            return (
              <button
                className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-[14px] px-3 py-2 text-left transition ${
                  selectedOption
                    ? "bg-cds-interactive text-black"
                    : "text-white hover:bg-white/[0.08]"
                }`}
                key={option.value}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
                type="button"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">
                    {option.label}
                  </span>
                  <span
                    className={`mt-0.5 block truncate text-xs font-semibold ${
                      selectedOption ? "text-black/65" : "text-cds-text-helper"
                    }`}
                  >
                    {option.description}
                  </span>
                </span>
                {selectedOption ? (
                  <Check className="size-4 shrink-0" aria-hidden="true" />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  tone = "white"
}: {
  label: string;
  value: string;
  tone?: "white" | "green" | "blue" | "yellow" | "purple";
}) {
  const toneClass = {
    white: "text-white",
    green: "text-cds-interactive",
    blue: "text-app-blue",
    yellow: "text-cds-interactive",
    purple: "text-app-purple"
  }[tone];

  return (
    <div className="rounded-[18px] border border-white/[0.05] bg-black/30 p-4">
      <p className="text-[0.68rem] font-bold uppercase tracking-[0.14em] text-cds-text-secondary">
        {label}
      </p>
      <p className={`mt-2 text-3xl font-bold tracking-[-0.04em] ${toneClass}`}>
        {value}
      </p>
    </div>
  );
}

function formatWeightInput(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function getGoalDescription(weeklyKg: number, units: string) {
  if (weeklyKg === 0) {
    return "Hold current weight";
  }

  if (units === "metric") {
    return `About ${weeklyKg.toLocaleString()} kg per week`;
  }

  return `About ${(weeklyKg * POUNDS_PER_KILOGRAM).toFixed(1)} lb per week`;
}

export function SettingsForm({
  action,
  initialSettings,
  isStravaConnected,
  isExportEnabled = false
}: SettingsFormProps) {
  const initialGoal = goals.some((goal) => goal.value === initialSettings.goalType)
    ? (initialSettings.goalType as GoalType)
    : "maintain";
  const [goalType, setGoalType] = useState<GoalType>(initialGoal);
  const [everydayActivity, setEverydayActivity] = useState(
    initialSettings.everydayActivity || "active"
  );
  const [units, setUnits] = useState(initialSettings.units || "imperial");
  const [weight, setWeight] = useState(String(initialSettings.weight ?? 140));
  const [state, formAction, pending] = useActionState(action, initialActionState);

  const weightNumber = Number(weight) || 0;
  const displayUnit = units === "metric" ? "kg" : "lb";
  const baseTdee =
    weightNumber > 0
      ? calculateBaseTdee({ everydayActivity, units, weight: weightNumber })
      : 0;
  const protein = Math.round(weightNumber * (units === "metric" ? 1.8 : 0.8));
  const fat = Math.round(weightNumber * (units === "metric" ? 1 : 0.45));
  const goalAdjustment = GOAL_ADJUSTMENTS[goalType];
  const calorieBudget = Math.max(baseTdee + goalAdjustment, 0);
  const carbs = Math.max(
    Math.round((calorieBudget - protein * 4 - fat * 9) / 4),
    0
  );
  const canSave = baseTdee >= 1000 && weightNumber > 0;

  function updateUnits(nextUnits: string) {
    if (nextUnits === units) {
      return;
    }

    const currentWeight = Number(weight);

    if (Number.isFinite(currentWeight) && currentWeight > 0) {
      const convertedWeight =
        nextUnits === "metric"
          ? currentWeight / POUNDS_PER_KILOGRAM
          : currentWeight * POUNDS_PER_KILOGRAM;

      setWeight(formatWeightInput(convertedWeight));
    }

    setUnits(nextUnits);
  }

  return (
    <div className="space-y-4">
      {state.message ? (
        <div
          role="status"
          className={`rounded-[24px] border px-5 py-4 ${
            state.status === "success"
              ? "cu-banner text-white"
              : "border-app-red/20 bg-app-red/10 text-app-red"
          }`}
        >
          <p className="text-sm font-bold">{state.message}</p>
        </div>
      ) : null}

    <form action={formAction}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Profile"
          description="Activity level is separate from Strava workouts. Rides are added on top of your target automatically."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <AppSelect
              label="Activity Level"
              name="everydayActivity"
              onChange={setEverydayActivity}
              options={activityOptions}
              value={everydayActivity}
            />

            <AppSelect
              label="Units"
              name="units"
              onChange={updateUnits}
              options={unitOptions}
              value={units}
            />

            <Field label="Weight">
              <div className="flex items-center gap-2">
                <Scale className="size-5 text-cds-interactive" aria-hidden="true" />
                <input
                  className="min-w-0 flex-1 bg-transparent text-base font-semibold text-white outline-none"
                  inputMode="decimal"
                  name="weight"
                  onChange={(event) => setWeight(event.target.value)}
                  type="number"
                  value={weight}
                />
                <span className="text-sm font-semibold text-cds-text-secondary">
                  {displayUnit}
                </span>
              </div>
            </Field>

            <Field label="Base TDEE">
              <div className="flex items-center gap-2">
                <Flame className="size-5 text-cds-interactive" aria-hidden="true" />
                <input
                  name="maintenanceCalories"
                  type="hidden"
                  value={baseTdee}
                />
                <span className="min-w-0 flex-1 text-base font-bold text-white">
                  {baseTdee > 0 ? baseTdee.toLocaleString() : "--"}
                </span>
                <span className="text-sm font-semibold text-cds-text-secondary">
                  kcal
                </span>
              </div>
            </Field>
          </div>
        </Panel>

        <Panel title="Your Goal" description="Sets the base calorie adjustment before activity calories are added.">
          {/* Submitted value. React 19 resets the form after the action runs, which
              snaps the radios back to the goal the page loaded with; a hidden input
              always carries the current choice (same pattern as AppSelect). */}
          <input name="goalType" type="hidden" value={goalType} />
          <div className="grid gap-3 sm:grid-cols-2">
            {goals.map((goal) => {
              const selected = goal.value === goalType;

              return (
                <label
                  key={goal.value}
                  className={`cursor-pointer rounded-[18px] border p-4 transition hover:bg-cds-layer-hover ${
                    selected
                      ? "border-cds-interactive bg-white/[0.06]"
                      : "border-white/[0.05] bg-black/30"
                  }`}
                >
                  <input
                    checked={selected}
                    className="sr-only"
                    name="goalTypeChoice"
                    onChange={() => setGoalType(goal.value)}
                    type="radio"
                    value={goal.value}
                  />
                  <span className="flex items-start justify-between gap-3">
                    <span>
                      <span className="block text-base font-bold text-white">
                        {goal.label}
                      </span>
                      <span className="mt-1 block text-sm leading-5 text-cds-text-secondary">
                        {getGoalDescription(goal.weeklyKg, units)}
                      </span>
                    </span>
                    {selected ? (
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-cds-interactive text-black">
                        <Check className="size-4" aria-hidden="true" />
                      </span>
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>
        </Panel>

        <Panel title="Nutrition Preview" className="lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-4">
            <Stat
              label="Daily Target"
              value={calorieBudget.toLocaleString()}
              tone="green"
            />
            <Stat label="Protein" value={`${protein}g`} tone="blue" />
            <Stat label="Carbs" value={`${carbs}g`} tone="yellow" />
            <Stat label="Fat" value={`${fat}g`} tone="purple" />
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-white/[0.05] bg-black/30 p-4">
            <div className="flex items-center gap-3">
              <Target className="size-5 text-cds-interactive" aria-hidden="true" />
              <span className="text-sm font-semibold text-cds-text-secondary">
                {baseTdee.toLocaleString()} base{" "}
                {goalAdjustment === 0
                  ? "+ 0 goal"
                  : `${goalAdjustment > 0 ? "+" : "-"} ${Math.abs(goalAdjustment).toLocaleString()} goal`}{" "}
                = {calorieBudget.toLocaleString()} kcal before Strava
              </span>
            </div>
            <button
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-cds-interactive px-6 text-sm font-bold text-black shadow-[var(--cu-shadow-glow)] transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={pending || !canSave}
              type="submit"
            >
              {pending ? "Saving" : "Save Settings"}
            </button>
          </div>
        </Panel>
      </div>
    </form>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Account & integrations">
          <div className="grid gap-3">
            <div className="rounded-[18px] border border-white/[0.05] bg-black/30 p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Activity className="size-5 text-cds-interactive" aria-hidden="true" />
                  <div>
                    <p className="text-base font-bold text-white">Strava</p>
                    <p className="text-sm text-cds-text-secondary">
                      {isStravaConnected
                        ? "Syncing rides and activity calories"
                        : "Connect to import ride calories"}
                    </p>
                  </div>
                </div>
                <Tag type={isStravaConnected ? "green" : "cool-gray"} size="sm" className="shrink-0">
                  {isStravaConnected ? "Connected" : "Not connected"}
                </Tag>
              </div>

              {isStravaConnected ? (
                <form action="/api/strava/disconnect" className="mt-4" method="post">
                  <button
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-app-red/12 px-5 text-sm font-bold text-app-red transition hover:bg-app-red hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cds-focus"
                    type="submit"
                  >
                    <LogOut className="size-4" aria-hidden="true" />
                    Disconnect Strava
                  </button>
                </form>
              ) : (
                // Plain <a>: a Next <Link> to an API route fires a client fetch first,
                // which hits /api/strava/auth twice and can mismatch the OAuth state.
                <a
                  className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-cds-interactive px-5 text-sm font-bold text-black shadow-[var(--cu-shadow-glow)] transition hover:-translate-y-0.5"
                  href="/api/strava/auth"
                >
                  Connect Strava
                  <ChevronRight className="size-4" aria-hidden="true" />
                </a>
              )}
            </div>

            {isExportEnabled ? (
              <div className="rounded-[18px] border border-white/[0.05] bg-black/30 p-4">
                <div className="flex items-center gap-3">
                  <Download className="size-5 text-cds-interactive" aria-hidden="true" />
                  <div>
                    <p className="text-base font-bold text-white">Export your data</p>
                    <p className="text-sm text-cds-text-secondary">
                      Download a spreadsheet (CSV) of everything CarbUp has stored
                    </p>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  {exportLinks.map((item) => (
                    // Plain <a>: the route redirects to a file download, which a
                    // Next <Link> would try to fetch as a page.
                    <a
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-white/10 px-4 text-sm font-bold text-white transition hover:bg-cds-layer-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cds-focus"
                      href={`/api/export?kind=${item.kind}`}
                      key={item.kind}
                    >
                      <Download className="size-4" aria-hidden="true" />
                      {item.label}
                    </a>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex min-h-16 items-center justify-between gap-4 rounded-[18px] border border-white/[0.05] bg-black/30 px-4 py-3 opacity-70">
              <div className="flex items-center gap-3">
                <Shield className="size-5 text-cds-text-secondary" aria-hidden="true" />
                <div>
                  <p className="text-base font-bold text-white">TrainingPeaks</p>
                  <p className="text-sm text-cds-text-secondary">Calendar import support</p>
                </div>
              </div>
              <span className="text-sm font-bold text-cds-text-secondary">Coming soon</span>
            </div>

            <Link
              href="/settings/changelog"
              className="group flex min-h-16 items-center justify-between gap-4 rounded-[18px] border border-white/[0.05] bg-black/30 px-4 py-3 transition hover:bg-cds-layer-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cds-focus"
            >
              <div>
                <p className="cu-label">Version</p>
                <p className="mt-1 text-base font-bold text-white">
                  {appVersion} <span className="font-semibold text-cds-text-secondary">· See what&apos;s new</span>
                </p>
              </div>
              <ChevronRight
                className="size-5 text-cds-text-secondary transition group-hover:translate-x-0.5 group-hover:text-cds-interactive"
                aria-hidden="true"
              />
            </Link>
          </div>
        </Panel>

        <Panel title="Support & legal">
          <div className="grid gap-3">
            {settingsLinks.map((item) => (
              <Link
                className="group flex min-h-16 items-center justify-between gap-4 rounded-[18px] border border-white/[0.05] bg-black/30 px-4 py-3 transition hover:bg-cds-layer-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cds-focus"
                href={item.href}
                key={item.href}
              >
                <span className="flex items-center gap-3 text-base font-bold text-white">
                  {item.label === "Send Feedback" ? (
                    <Mail className="size-5 text-cds-interactive" aria-hidden="true" />
                  ) : (
                    <Shield className="size-5 text-cds-interactive" aria-hidden="true" />
                  )}
                  {item.label}
                </span>
                <ChevronRight
                  className="size-5 text-cds-text-secondary transition group-hover:translate-x-0.5 group-hover:text-cds-interactive"
                  aria-hidden="true"
                />
              </Link>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
