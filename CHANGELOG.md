# Changelog

All notable changes to CarbUp are recorded here. Versioning is
[semver](https://semver.org/); the app is pre-1.0, so minor versions carry
feature work.

## [0.6.4] — Safer accounts and five fixes

### Added
- `tests/e2e/disconnect.spec.ts` and `tests/e2e/barcode-scanner.spec.ts`
  (canvas stream and stub `BarcodeDetector`), with the shared sign-in moved to
  `tests/e2e/session.ts`; `tests/integration/workout-page.test.ts`.

### Changed
- `components/settings/disconnect-strava.tsx`: Disconnect Strava asks for
  confirmation and lists what is deleted before posting to
  `/api/strava/disconnect`.
- Workout links are `/workout/<name>-<stravaActivityId>` (`getActivitySlug`),
  and the page looks up the ID for the signed-in user
  (`getActivityIdFromSlug`). Links without an ID now answer 404.

### Fixed
- `isRevokedTokenError` (now in `lib/strava.ts`, shared by the webhook worker
  and the nightly catch-up) treated every 400/401 from Strava's token endpoint
  as the athlete revoking access, so a wrong `STRAVA_CLIENT_SECRET` could
  delete users. It now needs an error naming the refresh token. Anything else
  is retried by the worker (then dead-letter queue and alarm) or counted as
  failed by the catch-up (its alarm). `StravaRequestError` carries the
  response `body`.
- `handleDeauthorization` only deletes the user while the refresh token it
  checked is still the stored one, so a sign-in during the check is safe.
- Workouts sharing a name all opened the newest one.
- Trends compared a 6-day bucket with a 12-day one: 90 days split into 8
  buckets. Weekly calories, Momentum and the insights use
  `buildTrailingWeeklyBuckets` with 8 full weeks ending today; it takes a
  `count` and an `endDateKey` instead of ending on the latest activity.
- `components/nutrition/barcode-scanner.tsx` attached the camera stream before
  its `<video>` was rendered, so nothing showed and the scan loop stopped. The
  element is now always rendered while the scanner is open.

## [0.6.3] — Upkeep

### Changed
- Prisma 5.22 → 7.10. The schema uses the new `prisma-client` generator
  (CommonJS output to `lib/generated/prisma`, gitignored, generated on
  install) and the CLI reads `prisma.config.ts`, which loads `.env` with
  `dotenv`. `lib/prisma.ts` connects through `@prisma/adapter-pg` with a
  5-second connect timeout (Prisma 5's default) and rewrites `sslmode=require`
  to `verify-full`, which is what `pg` already does, to keep its warning out
  of the logs (`withExplicitSslMode`, 5 tests).
- No query engine binary any more: the Lambda bundles are a single
  `index.js`, and `infra/stacks/strava-webhooks-stack.ts` no longer copies the
  engine or `schema.prisma`. CI's **AWS stack synth** job now loads every
  bundle in Node instead of checking for the engine file.
- Next 15.5 → 16.5 (Turbopack builds) and `eslint-config-next` 16. ESLint
  uses the config's native flat exports, so `@eslint/eslintrc` is gone; ESLint
  stays on 9 because the plugins Next bundles don't support 10 yet. The new
  `react-hooks/purity` and `react-hooks/set-state-in-effect` rules are
  warnings for now (6 spots). `tsconfig.json` takes Next 16's `jsx:
  "react-jsx"`.
- Vitest 3.2 → 5.1 (with `@vitest/coverage-v8`). `poolOptions` is gone, so
  the integration project runs one file at a time with `maxWorkers: 1`.
  Coverage on `lib/` reads 93.0% lines / 86.6% branches: v8 coverage now
  maps branches from the source AST, so branch counts aren't comparable with
  earlier releases.
- msw 2 → 3. `onUnhandledRequest` is now `onUnhandledFrame`
  (`tests/msw/server.ts`); under the old name msw 3 would only have warned
  about real network requests from tests instead of failing them.

### Fixed
- Cleared four `postcss` advisories (2 high, 2 moderate:
  GHSA-qx2v-qp2m-jg93, GHSA-fxqj-rqcc-2cmp and two earlier ones). Next pins
  `postcss@8.4.31`; an `overrides` entry in `pnpm-workspace.yaml` lifts every
  copy to `^8.5.23`.
- The Prisma 7 CLI brought in `cross-spawn` 7.0.6 (1 critical, 1 high,
  Windows-only) and `effect` 3.20.0 (1 high, ReDoS); Tailwind 3 brings
  `postcss-selector-parser` <6.1.5 (moderate). Overrides lift them to
  `^7.1.0`, `^3.22.1` and `^6.1.5`. `pnpm audit` is clean, dev dependencies
  included.

## [0.6.2] — Deploy sign-in fix

### Fixed
- The deploy role now trusts GitHub's immutable OIDC subject
  (`repo:lauwrence-tuy@311897877/CarbUp@1319627124:ref:refs/heads/main`),
  which this repo uses, instead of the name-only form; the first
  `deploy-aws.yml` run was refused by STS. `GithubDeployStackProps` takes
  `subjectPrefix` instead of `repository`.

## [0.6.1] — AWS deploys from GitHub

### Changed
- The AWS stack moved to a standalone account (`656089613288`) in
  `us-west-2`, next to the Neon database, so worker queries no longer cross
  the country. Account and region are pinned in `infra/bin/carbup.ts`. The
  Strava webhook subscription now points at the new API, and Vercel's
  `EXPORT_API_URL` at its `/export` route.
- `README.md` lists the five CI jobs; `infra/README.md` covers the new
  account, GitHub deploys and `ALERT_EMAIL`.

### Added
- `.github/workflows/deploy-aws.yml`: deploys `CarbUpStravaWebhooks` on
  pushes to `main` that touch `infra/`, `lib/`, `prisma/` or dependencies, and
  on demand. Signs in with GitHub OIDC through
  `aws-actions/configure-aws-credentials@v6`; no AWS keys are stored. Stops
  if the `ALERT_EMAIL` repository variable is missing.
- `CarbUpGithubDeploy` stack (`infra/stacks/github-deploy-stack.ts`): the
  GitHub OIDC provider and role `carbup-github-deploy`, trusted only for
  `repo:lauwrence-tuy/CarbUp:ref:refs/heads/main`, 1-hour sessions, allowed
  only to assume the CDK bootstrap roles. Deployed by hand, never by CI.
  3 CDK assertion tests.

## [0.6.0] — Nightly catch-up and data export

### Added
- Nightly Strava catch-up (`infra/lambda/strava-catch-up.ts`,
  `lib/strava-catch-up.ts`): an EventBridge Scheduler schedule runs it at
  03:00 America/Los_Angeles (2 retries, 1-hour max event age). For each
  connected user it lists the last 3 days of activities
  (`findActivitiesToReconcile`) and sends a worker job to the existing queue
  for any that are missing, changed, missing calories, or stored but gone
  from Strava. Capped at 60 jobs a run, stops on HTTP 429, and queues a
  deauthorize job when a user's token is revoked (the worker confirms it
  before deleting). Jobs go out with `SendMessageBatch` in groups of 10.
  A second CloudWatch alarm emails when a run fails.
- CSV export via S3. `GET /api/export?kind=activities|food-log`
  (`app/api/export/route.ts`) signs a 60-second HMAC-SHA256 token for the
  signed-in user and file (`lib/export-token.ts`) and redirects (303) to
  `GET /export` on the AWS HTTP API. The export Lambda
  (`infra/lambda/data-export.ts`) checks the token, builds the CSV
  (`lib/data-export.ts`: CRLF, RFC 4180 quoting, formula-injection guard,
  macros rounded to 0.1), writes it under
  `exports/{userId}/{uuid}/` in a private, SSE-S3, TLS-only bucket that
  expires objects after 1 day, and redirects to a presigned URL valid for
  15 minutes.
- Settings shows an "Export your data" section when `EXPORT_API_URL` and
  `EXPORT_SIGNING_SECRET` are set (`isExportConfigured`). New SSM parameter
  `/carbup/EXPORT_SIGNING_SECRET`; stack outputs `ExportUrl`,
  `CatchUpLogGroup`, `ExportLogGroup`.
- CI job "AWS stack synth": runs `pnpm cdk synth` with no AWS credentials
  on every PR and fails if a Prisma-using Lambda bundle lacks the
  linux-arm64 query engine.
- Tests: catch-up unit and integration tests, export token, CSV and route
  tests, handler tests for catch-up, `sendJobs` and export, and CDK
  assertions for the schedule, alarm, bucket and `/export` route.

### Changed
- The stack shares one Prisma bundling config across the worker, catch-up
  and export functions. `@aws-sdk/client-s3` and
  `@aws-sdk/s3-request-presigner` added as dev dependencies (bundled into the
  export Lambda).
- `infra/README.md` covers the catch-up, exports, the new secret, Vercel's
  `EXPORT_*` variables and the options for deploying from CI.
- Dependency updates from Dependabot: GitHub Actions group (checkout v7,
  pnpm/action-setup v6 and others) and 18 npm minor and patch updates.

## [0.5.0] — Automatic Strava updates

### Added
- Event-driven Strava ingestion on AWS (`infra/`, AWS CDK in TypeScript,
  stack `CarbUpStravaWebhooks` in us-east-2): API Gateway HTTP API
  (`GET`/`POST /strava/webhook`, throttled to 10 req/s) → ingest Lambda →
  SQS → worker Lambda → Postgres, replacing button-only polling.
- Ingest Lambda (`infra/lambda/strava-webhook-ingest.ts`): answers Strava's
  subscription handshake, validates events with Zod and checks the
  subscription ID (`lib/strava-webhook.ts`), and queues a job; replies well
  inside Strava's 2-second limit.
- Worker Lambda (`infra/lambda/strava-webhook-worker.ts`,
  `lib/strava-webhook-worker.ts`): re-reads each activity from Strava and
  creates, updates or deletes the stored row. Idempotent on the Strava
  activity ID (duplicate and concurrent deliveries end in one row; a unique
  violation becomes an update). Unsigned "access revoked" events delete the
  user only after Strava rejects their token. Reports partial batch failures,
  so only failed jobs retry; rate limits and Strava 5xx retry.
- Dead-letter queue after 5 deliveries (14-day retention) and a CloudWatch
  alarm on its depth that emails through SNS (`-c alertEmail=`). Queues are
  SQS-encrypted and TLS-only; logs kept 30 days.
- Lambda settings in SSM Parameter Store under `/carbup/`, loaded at cold
  start and refreshed every 5 minutes (`infra/lambda/config.ts`); each
  function's role can read only its own parameter names.
- `pnpm cdk` script, `infra/README.md` (deploy and Strava subscription
  steps), and 48 new tests: event parsing, handlers, worker integration tests
  on Postgres, and CDK assertion tests for the DLQ, retries, IAM and alarm.

### Changed
- `prisma/schema.prisma` also generates the `linux-arm64-openssl-3.0.x`
  engine, which is copied into the worker bundle.
- `lib/strava.ts` throws `StravaRequestError` (with the HTTP status) from
  token requests; `lib/strava-activities.ts` exports the activity field
  mapping and change detection for the worker to share.

## [0.4.1] — Coach on Haiku

### Changed
- The fueling coach has its own model setting, `ANTHROPIC_COACH_MODEL`
  (`getCoachModel` in `lib/ai/fueling-coach.ts`), defaulting to
  `claude-haiku-5-5`. Meal logging keeps `ANTHROPIC_MODEL`, so it can use a
  stronger model while the coach, which only explains numbers `lib/fueling.ts`
  already worked out, stays on the cheapest one. The cache key includes the
  model, so earlier answers from another model are not reused.

## [0.4.0] — AI fueling

### Added
- Describe a meal (`components/nutrition/describe-meal.tsx`,
  `/api/ai/parse-meal`): one sentence goes to Claude with structured outputs,
  comes back as Zod-validated foods (`lib/ai/meal-parser.ts`), is matched
  against the USDA catalog (`lib/ai/meal-resolver.ts`), and is shown for the
  user to adjust and confirm before anything is saved.
- Fueling coach card on the dashboard (`components/carbon/fueling-coach-card.tsx`):
  carb and protein targets from training time, load and body weight
  (`lib/fueling.ts`, sports-nutrition g/kg bands), a recovery snack after long
  or hard rides, and carbs per hour for rides over an hour.
- "Explain my day" (`/api/ai/fueling-coach`): the server rebuilds the plan,
  sends Claude only its numbers, and drops any answer that quotes a figure the
  plan doesn't contain. With no key, past the limits or on a rejected answer,
  the template explanation (`lib/fueling-coach-template.ts`) is returned.
- Sample dashboard and landing preview: "Explain my day" shows the template
  explanation for the sample day, labelled as an example, without calling
  the API.
- AI guardrails (`lib/ai/guardrails.ts`, `AiRequest` table): 30-day response
  cache, 20 live calls per user per hour and 60 per day, and an app-wide
  monthly spend cap priced from token counts.
- Meal-parsing eval (`evals/meals.json`, 30 cases) replayed from recorded
  outputs in CI, plus a live run on main and on demand (`ai-eval.yml`).
- CI (`ci.yml`): type checks, unit tests, Postgres-backed integration tests
  and Playwright end-to-end tests. Prisma migrations run on production
  deploys only. Dependabot skips major npm versions.

### Changed
- Dashboard Fuel card and Nutrition summary use the fueling plan's carb and
  protein targets (`getDayMacroTargets`) instead of 52% and 18% of calories;
  fat stays at 30% of the calorie target.
- Training-load and calorie-target math moved into tested `lib/` functions.

### Fixed
- AI meal parsing counted some foods twice (a repeated item, a latte's milk,
  a burrito's own fillings); exact repeats are dropped and the prompt says a
  named dish includes its parts (`meal-parse-v2`).
- Strava sync stays under the API rate limit; food search uses the trigram
  index.

## [0.3.0] — The redesign

### Changed
- Every page rebuilt on IBM Carbon React components (`@carbon/react`,
  `@carbon/styles`, `@carbon/icons-react`), re-skinned to the CarbUp look in
  `app/carbon.scss`: black background, rounded `#17181c` cards, bold type,
  yellow pill buttons. Tailwind stays for layout, mapped to the theme's CSS
  custom properties (`cds-*` colours).
- Shared page frame (`components/carbon/page-shell.tsx`: `PageShell`,
  `PageTitle`, `StatTile`, `PillGroup`) and header
  (`components/carbon/carbon-header.tsx`) with a phone menu.
- Landing page (`/`) is a marketing page: hero with a "today" panel, features,
  dashboard preview, how it works, FAQ. Signed-in visitors are redirected to
  `/dashboard`.
- Dashboard: full-width `WeekBar` (`components/carbon/week-bar.tsx`) is the
  page heading; Fuel card (remaining, eaten, base + rides = target, macros);
  new Today's meals card (foods per meal, from `mealsByDate`); Workouts with
  time and distance. Day intensity tag uses `getEffortBadge` on the day's
  total load (was a separate weekly scale).
- Nutrition: the same `WeekBar` with kcal eaten per day and week paging
  (stops at the current week; replaces `DaySpreadWidget`, which re-centred on
  every click and showed future days). Portion panel moved into a Selected
  food card above the diary; Create a food and Scan a barcode on one row.
- Macro bars: carbs yellow, protein blue, fat purple.
- Workouts: Carbon Search, pill date-range and type filters, structured list
  with intensity tags. Workout detail, Trends, Settings, the five Settings info
  pages, 404 and error pages moved to the shared frame.
- Trends cards in equal-height paired rows; "Monthly load" renamed "Load by
  period" (its buckets are about two weeks).
- Settings: one-column flow with an "Account & integrations" card replacing
  the sidebar and the separate Integrations card.
- The app's address is now `carbup.dev` (`metadataBase` in `app/layout.tsx`,
  README, `.env.example`); `carb-up-lilac.vercel.app` redirects there.
- Faster pages: each page loads only the rows and columns it shows
  (Dashboard: the week's activities and food logs; Nutrition: the last 12
  weeks, which is now how far week paging goes; Trends/Workouts: only the
  columns they use, no tokens). Date formatters in `lib/date.ts` are created
  once instead of on every call.
- Strava sync is incremental: after the first 183-day import it fetches from
  7 days before the newest stored activity, and writes only new activities
  (one `createMany`) and changed ones, instead of re-upserting every row.
- Workout detail renders its stats immediately and streams the route map and
  charts (`Suspense` + `use`). Route and streams are thinned and rounded on
  the server (the page was ~5 MB of HTML, now ~330 KB) and cached per
  activity for 30 days (`lib/activity-visual-cache.ts`, `unstable_cache`).

### Added
- Loading screens (`loading.tsx`) for Dashboard, Nutrition, Workouts, Trends,
  workout detail and Settings, built from `components/carbon/skeleton.tsx`
  and `components/carbon/page-skeletons.tsx`.
- `/sample`: full dashboard with sample data anchored on the current date
  (`lib/sample-day.ts`); sample meals sum to the sample's eaten calories.
- `lib/dashboard-types.ts` (`Workout`, `CalendarDay`, `MealEntry`,
  `MealsByDate`).

### Fixed
- Nutrition: weeks more than about 30 activities back lost their ride
  calories (the page only loaded the 30 most recent activities).
- Settings: React 19 resets the form after a server action, snapping the goal
  radios back to the page-load value, so a second Save stored the old goal.
  The goal is now submitted through a hidden input.
- Header and Settings "Connect Strava" used `next/link` to `/api/strava/auth`;
  the client fetch plus fallback navigation hit the route twice and could
  mismatch the OAuth state ("login session expired"). Now plain links.
- Trends hydration error: the chart dot `<title>` had several text children.
- Fitness & Freshness hover tooltip and activity dots were distorted by the
  stretched SVG (`preserveAspectRatio="none"`); both are now HTML overlays.
- Nutrition: duplicate React keys when a food lists the same serving twice;
  the portion dropdown now shows each serving once.
- Old landing page: hardcoded "Friday 19" date, exercise calories that
  disagreed with the workouts total, and a stretched empty card.
- Carbon's reset set `border-style: none`, hiding every Tailwind border
  utility; `app/globals.css` restores the solid style.
- Accessibility: names for the Settings dropdown buttons, keyboard-focusable
  chart activity dots, visible focus outlines on custom controls.

### Removed
- Unused components: old app header, old dashboard and its cards, metric card,
  status badge, floating action button, old Sync button, `DaySpreadWidget`.
- Unused Tailwind palettes (ember, pine, ink, old greys, shadows) and old CSS
  variables. Carbon packages' install scripts (IBM telemetry) are blocked in
  `pnpm-workspace.yaml`.

## [0.2.2] — Consistency and cleanup

### Changed
- Training load uses Strava's suffer score (Relative Effort) when present on
  every page, not just Trends; effort numbers and badges on the Dashboard,
  Workouts, and workout detail pages can change for those workouts.
- Shared navigation header (`components/app-header.tsx`) on every page; the
  nav is labelled "Main navigation" and marks the current page with
  `aria-current`.
- The saved-meal delete button is labelled "Delete saved meal …".
- Nutrition API routes validate request bodies with zod and return 400 with
  the failing fields instead of a 500 or storing coerced zeros.
- Internal: shared helpers in `lib/`, nutrition and trends pages split into
  components and hooks, components grouped by feature, theme colors instead
  of hardcoded hex values, unused components and images removed.

### Fixed
- `formatDuration` showed 59m59s as "60 min" and 1h59m59s as "1h 60m".

### Added
- Vitest unit tests (`pnpm test`), run in CI.

## [0.2.1] — Strava calorie sync fix

### Fixed
- Activity sync fired an unthrottled detail request for every activity in the
  183-day window, exhausting Strava's shared 100-request/15-minute read limit.
  The resulting 429s fell back to the activity summary (which carries no
  `calories`), and the upsert then overwrote previously-synced calorie values
  with `null`. Sync now skips the detail call when calories are already stored,
  spaces the remaining detail batches out, stops calling the detail endpoint on
  a 429 or as usage nears the limit, and never overwrites a stored
  `calories` / `sufferScore` with `null`.

## [0.2.0] — Food database

### Added
- **Food catalog + search.** The nutrition page searches a real catalog
  instead of a hardcoded list. A local `Food` / `FoodServing` store is seeded
  with ~7,800 USDA generic foods (`pnpm seed:foods`); branded items are fetched
  from USDA FoodData Central and Open Food Facts on a cache miss and written
  back locally (`GET /api/nutrition/foods/search`).
- **Serving picker.** Named servings ("1 cup (240 g)", "100 g", …) plus a
  manual gram amount when adding a food.
- **Recent / Frequent / Mine tabs.** Browse recently and most-often logged
  foods before searching; `Food.usageCount` feeds search ranking.
- **Barcode scanning.** `BarcodeScanner` component (native `BarcodeDetector`
  with a manual-entry fallback) → `GET /api/nutrition/foods/barcode` → Open
  Food Facts lookup with cache-through.
- **Custom foods.** Create / edit / delete your own foods with per-serving
  macros (`/api/nutrition/foods`, `source: "custom"`).
- **Trigram fuzzy search.** `pg_trgm` extension + GIN index on `Food.name`;
  typo-tolerant retrieval via `word_similarity`.

### Changed
- `FoodLog` macro columns widened from `Int` to `Float`.
- Static `food-calorie-library.ts` removed.

### Database
- Migrations `20260826000000_add_food_catalog` and
  `20260827000000_food_name_trgm`.

## [0.1.1] — Dashboard target fix

### Fixed
- The dashboard showed `Target: 0` and empty `0g / 0g` macro bars for anyone
  without a saved maintenance-calorie value; it now falls back to 2,400 kcal
  until weight/goal are set, matching the nutrition page.

### Changed
- Target fallback and the macro split (18/52/30 P/C/F) moved to
  `lib/nutrition-targets.ts` so the dashboard and nutrition page share one
  implementation.

## [0.1.0] — Initial release

- Strava OAuth connection and ride-calorie import.
- Daily calorie and macro targets from base TDEE, weight, units, and goal mode.
- Food diary with meals and saved meals.
