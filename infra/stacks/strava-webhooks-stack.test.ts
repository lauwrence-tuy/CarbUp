import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { beforeAll, describe, expect, it } from "vitest";
import { MAX_RECEIVE_COUNT, StravaWebhooksStack } from "./strava-webhooks-stack";

let template: Template;

beforeAll(() => {
  // Skip esbuild bundling: these tests check the infrastructure, not the code.
  const app = new cdk.App({ context: { "aws:cdk:bundling-stacks": [] } });
  const stack = new StravaWebhooksStack(app, "TestStack", {
    env: { account: "123456789012", region: "us-east-2" },
    parameterPrefix: "/carbup",
    alertEmail: "alerts@example.com"
  });
  template = Template.fromStack(stack);
});

describe("StravaWebhooksStack", () => {
  it("sends events that keep failing to a dead-letter queue", () => {
    template.resourceCountIs("AWS::SQS::Queue", 2);
    template.hasResourceProperties("AWS::SQS::Queue", {
      VisibilityTimeout: 180,
      RedrivePolicy: { maxReceiveCount: MAX_RECEIVE_COUNT, deadLetterTargetArn: Match.anyValue() }
    });
    template.hasResourceProperties("AWS::SQS::Queue", { MessageRetentionPeriod: 14 * 24 * 60 * 60 });
  });

  it("retries only the failed jobs in a batch, two batches at a time", () => {
    template.hasResourceProperties("AWS::Lambda::EventSourceMapping", {
      BatchSize: 5,
      FunctionResponseTypes: ["ReportBatchItemFailures"],
      ScalingConfig: { MaximumConcurrency: 2 }
    });
  });

  it("runs every function on Node.js 22 on ARM", () => {
    const functions = template.findResources("AWS::Lambda::Function", {
      Properties: { Runtime: "nodejs22.x", Architectures: ["arm64"] }
    });
    expect(Object.keys(functions)).toHaveLength(4);
  });

  it("runs the catch-up every night at 3:00 Pacific, with retries", () => {
    template.hasResourceProperties("AWS::Scheduler::Schedule", {
      ScheduleExpression: "cron(0 3 * * ? *)",
      ScheduleExpressionTimezone: "America/Los_Angeles",
      State: "ENABLED",
      Target: Match.objectLike({ RetryPolicy: { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 3600 } })
    });
  });

  it("alarms when the nightly catch-up fails", () => {
    template.hasResourceProperties("AWS::CloudWatch::Alarm", {
      MetricName: "Errors",
      Namespace: "AWS/Lambda",
      Threshold: 1,
      AlarmActions: [Match.anyValue()]
    });
  });

  it("lets each function read only its own parameters", () => {
    const policies = Object.values(template.findResources("AWS::IAM::Policy"));
    const ssmResources = policies.flatMap((policy) =>
      (policy.Properties.PolicyDocument.Statement as Array<{ Action: string | string[]; Resource: unknown }>)
        .filter((statement) => statement.Action === "ssm:GetParameters")
        .flatMap((statement) => (Array.isArray(statement.Resource) ? statement.Resource : [statement.Resource]))
    );
    const names = JSON.stringify(ssmResources);

    // ingest 2, worker 4, catch-up 4, export 2
    expect(ssmResources).toHaveLength(12);
    expect(names).toContain("parameter/carbup/DATABASE_URL");
    expect(names).toContain("parameter/carbup/STRAVA_VERIFY_TOKEN");
    expect(names).not.toContain("parameter/carbup/*");
  });

  it("exposes GET and POST /strava/webhook, throttled", () => {
    template.hasResourceProperties("AWS::ApiGatewayV2::Route", { RouteKey: "GET /strava/webhook" });
    template.hasResourceProperties("AWS::ApiGatewayV2::Route", { RouteKey: "POST /strava/webhook" });
    template.hasResourceProperties("AWS::ApiGatewayV2::Stage", {
      DefaultRouteSettings: { ThrottlingRateLimit: 10, ThrottlingBurstLimit: 20 }
    });
  });

  it("alarms and emails as soon as one message reaches the dead-letter queue", () => {
    template.hasResourceProperties("AWS::CloudWatch::Alarm", {
      MetricName: "ApproximateNumberOfMessagesVisible",
      Threshold: 1,
      ComparisonOperator: "GreaterThanOrEqualToThreshold",
      TreatMissingData: "notBreaching",
      AlarmActions: [Match.anyValue()]
    });
    template.hasResourceProperties("AWS::SNS::Subscription", {
      Protocol: "email",
      Endpoint: "alerts@example.com"
    });
  });

  it("keeps exports in a private, encrypted bucket that deletes them after a day", () => {
    template.hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true
      },
      BucketEncryption: Match.objectLike({
        ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }]
      }),
      LifecycleConfiguration: { Rules: [Match.objectLike({ ExpirationInDays: 1, Status: "Enabled" })] }
    });
    template.hasResourceProperties("AWS::S3::BucketPolicy", {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({ Effect: "Deny", Condition: { Bool: { "aws:SecureTransport": "false" } } })
        ])
      })
    });
  });

  it("exposes GET /export", () => {
    template.hasResourceProperties("AWS::ApiGatewayV2::Route", { RouteKey: "GET /export" });
    template.hasOutput("ExportUrl", Match.anyValue());
  });

  it("keeps logs for a month", () => {
    template.allResourcesProperties("AWS::Logs::LogGroup", { RetentionInDays: 30 });
  });

  it("outputs the webhook URL to register with Strava", () => {
    template.hasOutput("WebhookUrl", Match.anyValue());
  });
});
