import * as cdk from "aws-cdk-lib";
import { GithubDeployStack } from "../stacks/github-deploy-stack";
import { StravaWebhooksStack } from "../stacks/strava-webhooks-stack";

const app = new cdk.App();

// Pinned so a deploy can never land in another account or region by mistake.
// us-west-2 is where the Neon database is.
const env = { account: "656089613288", region: "us-west-2" };

new StravaWebhooksStack(app, "CarbUpStravaWebhooks", {
  env,
  parameterPrefix: app.node.tryGetContext("parameterPrefix") ?? "/carbup",
  // Locally: infra/cdk.context.json (gitignored), { "alertEmail": "…" }.
  // In GitHub Actions: the ALERT_EMAIL repository variable.
  alertEmail: app.node.tryGetContext("alertEmail"),
  tags: { project: "carbup" }
});

// Deployed from a laptop only; the deploy workflow deploys CarbUpStravaWebhooks.
new GithubDeployStack(app, "CarbUpGithubDeploy", {
  env,
  // GitHub immutable subject: owner and repo with their numeric IDs.
  subjectPrefix: "repo:lauwrence-tuy@311897877/CarbUp@1319627124",
  branch: "main",
  tags: { project: "carbup" }
});
