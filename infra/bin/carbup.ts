import * as cdk from "aws-cdk-lib";
import { StravaWebhooksStack } from "../stacks/strava-webhooks-stack";

const app = new cdk.App();

new StravaWebhooksStack(app, "CarbUpStravaWebhooks", {
  // Same region as the production Neon database.
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-west-2" },
  parameterPrefix: app.node.tryGetContext("parameterPrefix") ?? "/carbup",
  // Pass with: pnpm cdk deploy -c alertEmail=you@example.com
  alertEmail: app.node.tryGetContext("alertEmail"),
  tags: { project: "carbup" }
});
