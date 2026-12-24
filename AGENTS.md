<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project gotchas

- **Meal prompt or schema** (`lib/ai/meal-parser.ts`): when you change either,
  bump `MEAL_PARSER_VERSION` and re-record with
  `pnpm eval:meals --live --record` (paid API calls, needs
  `ANTHROPIC_API_KEY`). The version is part of the cache key, and CI fails when
  the recording's version doesn't match.
- **Date logic**: run `TZ=UTC pnpm test` as well as `pnpm test` before pushing.
  CI runs in UTC, and day boundaries use the app's time zone (`APP_TIMEZONE`,
  default `America/Los_Angeles`).
- **Type checking**: run `pnpm exec tsc --noEmit` after changing test files.
  `next build` skips them, so nothing else type-checks them.
- **`DIRECT_URL`**: use Neon's direct, non-pooled URL. Production migrations run
  against it, and Prisma Migrate's advisory lock doesn't work through the
  pooler.
