# CarbUp on AWS: Strava webhooks, nightly catch-up and exports

Strava tells CarbUp when an activity is created, changed or deleted, or when
an athlete revokes access. Those events flow through AWS instead of waiting
for someone to press **Sync**:

```
Strava ──POST──▶ API Gateway (HTTP API) ──▶ ingest Lambda ──▶ SQS queue ──▶ worker Lambda ──▶ Neon Postgres
                 GET /strava/webhook          checks the event               fetches the activity
                 POST /strava/webhook         answers in < 2 s               from Strava and saves it
                                                                   │
                                                     5 failed tries ▼
                                                   dead-letter queue ──▶ CloudWatch alarm ──▶ email
```

- **Ingest** (`lambda/strava-webhook-ingest.ts`) answers Strava's subscription
  handshake, checks each event's shape and subscription ID
  (`lib/strava-webhook.ts`) and queues a small job. Strava wants a reply within
  two seconds, so it does nothing else.
- **Worker** (`lambda/strava-webhook-worker.ts`, logic in
  `lib/strava-webhook-worker.ts`) never trusts an event's contents. It asks
  Strava for the activity's current state, then creates, updates or deletes
  the stored copy. Running a job twice, or jobs out of order, ends in the same
  state, so duplicate deliveries are harmless. "Access revoked" deletes the
  user only after Strava confirms that their token no longer works.
- **Retries**: a failed job is retried (only that job, not its whole batch)
  every 3 minutes. After 5 tries it moves to the dead-letter queue, which
  raises an alarm.
- **Nightly catch-up** (`lambda/strava-catch-up.ts`, logic in
  `lib/strava-catch-up.ts`): EventBridge Scheduler runs it at 3 a.m. Pacific.
  For each connected user it lists the last 3 days of Strava activities and
  queues a worker job for anything missing, changed, missing calories, or
  deleted on Strava, so a webhook Strava never delivered is fixed by morning.
  It queues at most 60 jobs a run, stops early if Strava rate-limits it, and
  queues a revoke check for users whose token no longer works. A failed run
  raises a second alarm.
- **Data export** (`lambda/data-export.ts`, CSVs built by `lib/data-export.ts`):
  Settings → **Export your data** goes to `/api/export` on the website, which
  signs a one-minute token for that user and file (`lib/export-token.ts`) and
  redirects to `GET /export` here. The Lambda checks the token, writes the CSV
  to a private S3 bucket and redirects to a download link that works for
  15 minutes. The bucket deletes files after a day.
- **Settings** live in SSM Parameter Store under `/carbup/`. Each function may
  read only the parameters it needs.

The stack is AWS CDK in TypeScript (`stacks/strava-webhooks-stack.ts`) and
deploys to account `656089613288` in `us-west-2` (Oregon), the same region as
the Neon database. Both are pinned in `bin/carbup.ts`, so a deploy can't land
anywhere else. A second stack, `CarbUpGithubDeploy`
(`stacks/github-deploy-stack.ts`), holds the role GitHub Actions uses to deploy.

## One-time setup

You need the AWS CLI signed in as an admin IAM user, not root
(`aws login --profile carbup`, then `export AWS_PROFILE=carbup`), and the
project's dependencies installed (`pnpm install`).

### 1. Bootstrap CDK in the account

```bash
pnpm cdk bootstrap "aws://$(aws sts get-caller-identity --query Account --output text)/us-west-2"
```

### 2. Store the settings in Parameter Store

The loop (zsh) prompts for each value, so secrets never land in your shell
history. `DATABASE_URL` is Neon's **pooled** production URL (host contains
`-pooler`) with `&pgbouncer=true&connection_limit=1` added at the end.
`STRAVA_VERIFY_TOKEN` is any long random string you choose. Strava echoes it
back during the handshake.

```bash
for name in DATABASE_URL TOKEN_ENCRYPTION_KEY STRAVA_CLIENT_SECRET STRAVA_VERIFY_TOKEN EXPORT_SIGNING_SECRET; do
  read -rs "value?$name: " && echo
  aws ssm put-parameter --name "/carbup/$name" --type SecureString --value "$value" --overwrite
done
```

```bash
aws ssm put-parameter --name /carbup/STRAVA_CLIENT_ID --type String --value "<your Strava client ID>" --overwrite
```

`TOKEN_ENCRYPTION_KEY` and the Strava values must match the ones in Vercel's
Production settings: the worker decrypts the tokens the website stored.
`EXPORT_SIGNING_SECRET` is another long random string, and it must match
Vercel's too: the website signs export tokens with it and the export Lambda
checks them. One way to make one without it showing on screen:

```bash
openssl rand -base64 48 | tr -d '\n' | pbcopy
```

### 3. Deploy

Save the alarm email once in `infra/cdk.context.json`. CDK reads that file on
every run, and it's gitignored, so the address stays out of the repo:

```json
{ "alertEmail": "you@example.com" }
```

Without it, a deploy removes the email subscription.

```bash
pnpm cdk diff
pnpm cdk deploy --all
```

`--all` also deploys `CarbUpGithubDeploy`. After this first time, merges to
`main` deploy `CarbUpStravaWebhooks` on their own (see below).

The output `WebhookUrl` is the callback to give Strava. AWS emails you a link
to confirm the alarm subscription. Click it, or the alarm emails won't arrive.

To turn on exports, add two Production environment variables in Vercel and
redeploy the website:

- `EXPORT_API_URL`: the `ExportUrl` output
- `EXPORT_SIGNING_SECRET`: the same value you stored in Parameter Store

Until both are set, Settings doesn't show the export links.

### 4. Subscribe to Strava's webhooks

Strava allows one subscription per app. This call makes Strava send the GET
handshake to the ingest Lambda, so step 2's verify token must already be stored.

```bash
curl -X POST https://www.strava.com/api/v3/push_subscriptions \
  -F client_id=<client id> \
  -F client_secret=<client secret> \
  -F callback_url=<WebhookUrl> \
  -F verify_token=<the STRAVA_VERIFY_TOKEN you stored>
```

Strava replies `{"id": 123456}`. Store that ID, so the ingest Lambda accepts
the subscription's events (it picks up the new value within five minutes):

```bash
aws ssm put-parameter --name /carbup/STRAVA_SUBSCRIPTION_ID --type String --value 123456 --overwrite
```

## Deploys from GitHub

`.github/workflows/deploy-aws.yml` deploys `CarbUpStravaWebhooks` when a push
to `main` changes `infra/`, `lib/`, `prisma/` or the dependencies, and on
demand (Actions → Deploy AWS → Run workflow).

- **No stored AWS keys.** GitHub gives each run a short-lived OIDC token
  naming the repo and branch. The role `carbup-github-deploy` trusts only
  tokens for `lauwrence-tuy/CarbUp` on `main`, sessions last at most an hour,
  and it can only assume the CDK bootstrap roles, which do the deploy.
- **The alarm email** comes from the `ALERT_EMAIL` repository variable
  (Settings → Secrets and variables → Actions → Variables). The workflow
  stops before deploying if it's missing, since a deploy without it removes
  the email subscription.
- `CarbUpGithubDeploy` itself is only deployed by hand
  (`pnpm cdk deploy CarbUpGithubDeploy`), so CI can't widen its own access.
- Pull requests never deploy. CI's **AWS stack synth** job builds the template
  and bundles with no AWS credentials.

## Day to day

| Task | Command |
|---|---|
| See what a change would do | `pnpm cdk diff` |
| Deploy | merge to `main`, or `pnpm cdk deploy CarbUpStravaWebhooks` |
| Worker logs | `aws logs tail <WorkerLogGroup output> --follow` (also `IngestLogGroup`, `CatchUpLogGroup`, `ExportLogGroup`) |
| Run the catch-up now | `aws lambda invoke --function-name <CatchUpFunction name> /dev/stdout` |
| Messages in the dead-letter queue | `aws sqs get-queue-attributes --queue-url <url> --attribute-names ApproximateNumberOfMessages` |
| Retry dead-lettered events | `aws sqs start-message-move-task --source-arn <dead-letter queue ARN>` |
| Strava subscription | `curl -G https://www.strava.com/api/v3/push_subscriptions -d client_id=… -d client_secret=…` |

## Notes

- Prisma 7's client is plain TypeScript plus a WebAssembly query compiler
  and talks to Postgres through `pg`, so esbuild bundles everything into one
  `index.js`: there's no engine binary to copy.
- The queue feeds at most two worker instances at a time, to stay within
  Strava's shared rate limit (100 requests per 15 minutes) and Neon's
  connection limits.
- The **Sync** button in the app still works as a manual catch-up.
- CI's **AWS stack synth** job builds the template and bundles on each PR with
  no AWS credentials, then loads every bundle in Node to catch packaging
  errors (a missing module, `import.meta` in a CommonJS bundle) before deploy.
