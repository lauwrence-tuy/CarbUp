import * as cdk from "aws-cdk-lib";
import { StravaWebhooksStack } from "../stacks/strava-webhooks-stack";

const app = new cdk.App();

new StravaWebhooksStack(app, "CarbUpStravaWebhooks", {
  // The only region this AWS account allows for Lambda, CloudFormation and
  // SSM. The database is in us-west-2; the worker runs in the background, so
  // the extra round trips don't matter.
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-2" },
  parameterPrefix: app.node.tryGetContext("parameterPrefix") ?? "/carbup",
  // Set once in infra/cdk.context.json (gitignored): { "alertEmail": "…" }
  alertEmail: app.node.tryGetContext("alertEmail"),
  tags: { project: "carbup" }
});
