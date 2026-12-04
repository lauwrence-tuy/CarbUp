import * as cdk from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

/**
 * Lets GitHub Actions deploy the CarbUp stacks without stored AWS keys.
 *
 * GitHub's OIDC provider issues each workflow run a short-lived token naming
 * the repository and branch. This role trusts only tokens for one repo's main
 * branch, and may only assume the CDK bootstrap roles (which do the actual
 * deploy). Deploy this stack from a laptop; CI never deploys it.
 */

export const GITHUB_OIDC_URL = "https://token.actions.githubusercontent.com";

export type GithubDeployStackProps = cdk.StackProps & {
  /**
   * The start of the token's `sub` claim for the repository. This repo uses
   * GitHub's immutable subjects, which name the owner and repo with their
   * numeric IDs ("repo:owner@123/name@456"), so a deleted-and-recreated repo
   * with the same name can't deploy. See
   * `gh api repos/OWNER/REPO/actions/oidc/customization/sub`.
   */
  subjectPrefix: string;
  branch: string;
};

export class GithubDeployStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: GithubDeployStackProps) {
    super(scope, id, props);

    const provider = new iam.OidcProviderNative(this, "GitHubOidc", {
      url: GITHUB_OIDC_URL,
      clientIds: ["sts.amazonaws.com"]
    });

    const role = new iam.Role(this, "DeployRole", {
      roleName: "carbup-github-deploy",
      description: `GitHub Actions deploys (${props.branch} branch only)`,
      maxSessionDuration: cdk.Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(provider.oidcProviderArn, {
        StringEquals: {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": `${props.subjectPrefix}:ref:refs/heads/${props.branch}`
        }
      })
    });

    // Only the CDK bootstrap roles (deploy, file and image publishing,
    // lookups); they carry the permissions to change the stacks.
    role.addToPolicy(
      new iam.PolicyStatement({
        actions: ["sts:AssumeRole"],
        resources: [`arn:${this.partition}:iam::${this.account}:role/cdk-hnb659fds-*-${this.account}-${this.region}`]
      })
    );

    new cdk.CfnOutput(this, "DeployRoleArn", {
      value: role.roleArn,
      description: "role-to-assume for aws-actions/configure-aws-credentials"
    });
  }
}
