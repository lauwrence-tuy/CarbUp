import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { beforeAll, describe, expect, it } from "vitest";
import { GithubDeployStack } from "./github-deploy-stack";

let template: Template;

beforeAll(() => {
  const app = new cdk.App();
  const stack = new GithubDeployStack(app, "TestDeploy", {
    env: { account: "123456789012", region: "us-west-2" },
    subjectPrefix: "repo:owner@1/repo@2",
    branch: "main"
  });
  template = Template.fromStack(stack);
});

describe("GithubDeployStack", () => {
  it("trusts GitHub's OIDC provider for AWS STS", () => {
    template.hasResourceProperties("AWS::IAM::OIDCProvider", {
      Url: "https://token.actions.githubusercontent.com",
      ClientIdList: ["sts.amazonaws.com"]
    });
  });

  it("lets only the repo's main branch assume the deploy role", () => {
    template.hasResourceProperties("AWS::IAM::Role", {
      MaxSessionDuration: 3600,
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: "sts:AssumeRoleWithWebIdentity",
            Condition: {
              StringEquals: {
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
                "token.actions.githubusercontent.com:sub": "repo:owner@1/repo@2:ref:refs/heads/main"
              }
            }
          })
        ]
      }
    });
  });

  it("can only assume the CDK bootstrap roles", () => {
    const policies = Object.values(template.findResources("AWS::IAM::Policy"));

    expect(policies).toHaveLength(1);
    expect(policies[0].Properties.PolicyDocument.Statement).toEqual([
      {
        Action: "sts:AssumeRole",
        Effect: "Allow",
        Resource: {
          "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":iam::123456789012:role/cdk-hnb659fds-*-123456789012-us-west-2"]]
        }
      }
    ]);
  });
});
