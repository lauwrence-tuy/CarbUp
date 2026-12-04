# CarbUp on AWS: Strava webhooks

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
- **Settings** live in SSM Parameter Store under `/carbup/`. Each function may
  read only the parameters it needs.

The stack is AWS CDK in TypeScript (`stacks/strava-webhooks-stack.ts`) and
deploys to `us-east-2` (Ohio). This AWS account only allows regional services
there: Lambda, CloudFormation and Parameter Store are denied in other regions.
The database is in us-west-2, so each worker query crosses the country. That adds
roughly a third of a second per event, which doesn't matter for a background job.

## One-time setup

You need the AWS CLI signed in (`aws login --region us-east-2`) and the
project's dependencies installed (`pnpm install`).

### 1. Bootstrap CDK in the account

```bash
pnpm cdk bootstrap "aws://$(aws sts get-caller-identity --query Account --output text)/us-east-2"
```

### 2. Store the settings in Parameter Store

The loop (zsh) prompts for each value, so secrets never land in your shell
history. `DATABASE_URL` is Neon's **pooled** production URL (host contains
`-pooler`) with `&pgbouncer=true&connection_limit=1` added at the end.
`STRAVA_VERIFY_TOKEN` is any long random string you choose. Strava echoes it
back during the handshake.

```bash
for name in DATABASE_URL TOKEN_ENCRYPTION_KEY STRAVA_CLIENT_SECRET STRAVA_VERIFY_TOKEN; do
  read -rs "value?$name: " && echo
  aws ssm put-parameter --name "/carbup/$name" --type SecureString --value "$value" --overwrite
done
```

```bash
aws ssm put-parameter --name /carbup/STRAVA_CLIENT_ID --type String --value "<your Strava client ID>" --overwrite
```

`TOKEN_ENCRYPTION_KEY` and the Strava values must match the ones in Vercel's
Production settings: the worker decrypts the tokens the website stored.

### 3. Deploy

Save the alarm email once in `infra/cdk.context.json`. CDK reads that file on
every run, and it's gitignored, so the address stays out of the repo:

```json
{ "alertEmail": "you@example.com" }
```

Without it, a deploy removes the email subscription.

```bash
pnpm cdk diff
pnpm cdk deploy
```

The output `WebhookUrl` is the callback to give Strava. AWS emails you a link
to confirm the alarm subscription. Click it, or the alarm emails won't arrive.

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

## Day to day

| Task | Command |
|---|---|
| See what a change would do | `pnpm cdk diff` |
| Deploy | `pnpm cdk deploy` |
| Worker logs | `aws logs tail <WorkerLogGroup output> --follow` (ingest: `IngestLogGroup`) |
| Messages in the dead-letter queue | `aws sqs get-queue-attributes --queue-url <url> --attribute-names ApproximateNumberOfMessages` |
| Retry dead-lettered events | `aws sqs start-message-move-task --source-arn <dead-letter queue ARN>` |
| Strava subscription | `curl -G https://www.strava.com/api/v3/push_subscriptions -d client_id=… -d client_secret=…` |

## Notes

- The worker bundles Prisma's Linux ARM query engine
  (`binaryTargets` in `prisma/schema.prisma`). esbuild bundles the code, and
  the engine and `schema.prisma` are copied next to it.
- The queue feeds at most two worker instances at a time, to stay within
  Strava's shared rate limit (100 requests per 15 minutes) and Neon's
  connection limits.
- The **Sync** button in the app still works as a manual catch-up.
- This account was made with AWS's newer sign-up, whose built-in policies
  block creating an IAM OIDC provider. So GitHub Actions can't deploy with
  OIDC yet, and deploys run from a signed-in laptop for now.
