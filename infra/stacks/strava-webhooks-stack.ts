import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import * as cdk from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cloudwatchActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as schedulerTargets from "aws-cdk-lib/aws-scheduler-targets";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subscriptions from "aws-cdk-lib/aws-sns-subscriptions";
import * as sqs from "aws-cdk-lib/aws-sqs";
import type { Construct } from "constructs";

const ROOT = join(__dirname, "..", "..");
const LAMBDA_DIR = join(ROOT, "infra", "lambda");

/** Prisma's query engine for Lambda's Amazon Linux 2023 on ARM. */
const PRISMA_ENGINE = "libquery_engine-linux-arm64-openssl-3.0.x.so.node";

/** Worker timeout; the queue's visibility timeout is six times this (AWS's advice). */
const WORKER_TIMEOUT = cdk.Duration.seconds(30);
/** Deliveries before a job moves to the dead-letter queue. */
export const MAX_RECEIVE_COUNT = 5;

export type StravaWebhooksStackProps = cdk.StackProps & {
  /** SSM Parameter Store prefix holding the settings, e.g. /carbup. */
  parameterPrefix: string;
  /** Where the dead-letter alarm emails go. Optional. */
  alertEmail?: string;
};

/** Folder of the generated Prisma client (pnpm keeps it inside .pnpm). */
function prismaClientDir() {
  // Follow pnpm's symlink first: .prisma sits next to the real package.
  const clientPackage = realpathSync(join(ROOT, "node_modules", "@prisma", "client", "package.json"));
  const fromClient = createRequire(clientPackage);
  return dirname(fromClient.resolve(".prisma/client/index.js"));
}

/**
 * Event-driven Strava ingestion:
 * Strava → API Gateway (HTTP API) → ingest Lambda → SQS → worker Lambda → Postgres,
 * with a dead-letter queue and an alarm on it.
 */
export class StravaWebhooksStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: StravaWebhooksStackProps) {
    super(scope, id, props);

    const { parameterPrefix } = props;

    // --- Queues -----------------------------------------------------------
    const deadLetterQueue = new sqs.Queue(this, "StravaEventsDlq", {
      retentionPeriod: cdk.Duration.days(14),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true
    });

    const queue = new sqs.Queue(this, "StravaEventsQueue", {
      visibilityTimeout: cdk.Duration.seconds(WORKER_TIMEOUT.toSeconds() * 6),
      retentionPeriod: cdk.Duration.days(4),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
      deadLetterQueue: { queue: deadLetterQueue, maxReceiveCount: MAX_RECEIVE_COUNT }
    });

    // --- Functions --------------------------------------------------------
    const parameterArn = (name: string) =>
      cdk.Arn.format(
        { service: "ssm", resource: "parameter", resourceName: `${parameterPrefix.replace(/^\//, "")}/${name}` },
        this
      );

    const readParameters = (fn: lambda.IFunction, names: string[]) => {
      fn.addToRolePolicy(
        new iam.PolicyStatement({
          actions: ["ssm:GetParameters"],
          resources: names.map(parameterArn)
        })
      );
    };

    const sharedFunctionProps = {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: ROOT,
      depsLockFilePath: join(ROOT, "pnpm-lock.yaml")
    } satisfies Partial<nodejs.NodejsFunctionProps>;

    const sharedBundling = {
      minify: true,
      sourceMap: true,
      target: "node22",
      tsconfig: join(ROOT, "tsconfig.json"),
      // The AWS SDK v3 ships with the Node.js runtime.
      externalModules: ["@aws-sdk/*"]
    } satisfies nodejs.BundlingOptions;

    const ingestLogs = new logs.LogGroup(this, "IngestLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });
    const workerLogs = new logs.LogGroup(this, "WorkerLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    const ingestParameters = ["STRAVA_VERIFY_TOKEN", "STRAVA_SUBSCRIPTION_ID"];
    const ingestFunction = new nodejs.NodejsFunction(this, "IngestFunction", {
      ...sharedFunctionProps,
      description: "Checks Strava webhook events and queues them",
      entry: join(LAMBDA_DIR, "strava-webhook-ingest.ts"),
      memorySize: 256,
      timeout: cdk.Duration.seconds(5),
      environment: {
        QUEUE_URL: queue.queueUrl,
        PARAMETER_PREFIX: parameterPrefix,
        PARAMETER_NAMES: ingestParameters.join(","),
        NODE_OPTIONS: "--enable-source-maps"
      },
      bundling: sharedBundling,
      logGroup: ingestLogs
    });
    queue.grantSendMessages(ingestFunction);
    readParameters(ingestFunction, ingestParameters);

    const prismaDir = prismaClientDir();
    // For functions that use the database: Prisma loads its engine and schema
    // from next to the bundle.
    const prismaBundling = {
      ...sharedBundling,
      commandHooks: {
        beforeBundling: () => [],
        beforeInstall: () => [],
        afterBundling: (_inputDir: string, outputDir: string) => [
          `cp "${join(prismaDir, PRISMA_ENGINE)}" "${outputDir}/"`,
          `cp "${join(prismaDir, "schema.prisma")}" "${outputDir}/"`
        ]
      }
    } satisfies nodejs.BundlingOptions;
    const workerParameters = [
      "DATABASE_URL",
      "TOKEN_ENCRYPTION_KEY",
      "STRAVA_CLIENT_ID",
      "STRAVA_CLIENT_SECRET"
    ];
    const workerFunction = new nodejs.NodejsFunction(this, "WorkerFunction", {
      ...sharedFunctionProps,
      description: "Applies queued Strava events to the CarbUp database",
      entry: join(LAMBDA_DIR, "strava-webhook-worker.ts"),
      memorySize: 512,
      timeout: WORKER_TIMEOUT,
      environment: {
        PARAMETER_PREFIX: parameterPrefix,
        PARAMETER_NAMES: workerParameters.join(","),
        NODE_OPTIONS: "--enable-source-maps"
      },
      bundling: prismaBundling,
      logGroup: workerLogs
    });
    readParameters(workerFunction, workerParameters);

    workerFunction.addEventSource(
      new SqsEventSource(queue, {
        batchSize: 5,
        maxBatchingWindow: cdk.Duration.seconds(5),
        reportBatchItemFailures: true,
        // Two at most: Strava's rate limit and Neon's connections are shared
        // with the website.
        maxConcurrency: 2
      })
    );

    // --- Nightly catch-up --------------------------------------------------
    // Strava gives up on a webhook after three failed deliveries. Each night
    // this compares recent activities with what's stored and queues worker
    // jobs for anything missed.
    const catchUpLogs = new logs.LogGroup(this, "CatchUpLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });
    const catchUpFunction = new nodejs.NodejsFunction(this, "CatchUpFunction", {
      ...sharedFunctionProps,
      description: "Nightly: queues Strava activities whose webhook was missed",
      entry: join(LAMBDA_DIR, "strava-catch-up.ts"),
      memorySize: 512,
      timeout: cdk.Duration.minutes(2),
      environment: {
        QUEUE_URL: queue.queueUrl,
        PARAMETER_PREFIX: parameterPrefix,
        PARAMETER_NAMES: workerParameters.join(","),
        NODE_OPTIONS: "--enable-source-maps"
      },
      bundling: prismaBundling,
      logGroup: catchUpLogs
    });
    queue.grantSendMessages(catchUpFunction);
    readParameters(catchUpFunction, workerParameters);

    new scheduler.Schedule(this, "NightlyCatchUp", {
      description: "Runs the Strava catch-up every night at 3:00 Pacific",
      schedule: scheduler.ScheduleExpression.cron({
        minute: "0",
        hour: "3",
        timeZone: cdk.TimeZone.AMERICA_LOS_ANGELES
      }),
      target: new schedulerTargets.LambdaInvoke(catchUpFunction, {
        retryAttempts: 2,
        maxEventAge: cdk.Duration.hours(1)
      })
    });

    // --- HTTP endpoint ----------------------------------------------------
    const api = new apigwv2.HttpApi(this, "StravaWebhookApi", {
      description: "Strava webhook callback and data export for CarbUp"
    });
    const integration = new HttpLambdaIntegration("IngestIntegration", ingestFunction);
    api.addRoutes({
      path: "/strava/webhook",
      methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      integration
    });

    // --- Data export ------------------------------------------------------
    // Settings → Export sends the browser here with a one-minute token signed
    // by the website. The function writes the CSV to S3 and redirects to a
    // 15-minute download link; the bucket deletes every file after a day.
    const exportBucket = new s3.Bucket(this, "ExportBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      lifecycleRules: [{ expiration: cdk.Duration.days(1) }],
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true
    });
    const exportParameters = ["DATABASE_URL", "EXPORT_SIGNING_SECRET"];
    const exportLogs = new logs.LogGroup(this, "ExportLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });
    const exportFunction = new nodejs.NodejsFunction(this, "ExportFunction", {
      ...sharedFunctionProps,
      description: "Writes a user's CSV export to S3 and redirects to a download link",
      entry: join(LAMBDA_DIR, "data-export.ts"),
      memorySize: 512,
      timeout: cdk.Duration.seconds(30),
      environment: {
        EXPORT_BUCKET: exportBucket.bucketName,
        PARAMETER_PREFIX: parameterPrefix,
        PARAMETER_NAMES: exportParameters.join(","),
        NODE_OPTIONS: "--enable-source-maps"
      },
      // Bundle the S3 client and presigner instead of relying on the runtime's copy.
      bundling: { ...prismaBundling, externalModules: [] },
      logGroup: exportLogs
    });
    exportBucket.grantPut(exportFunction);
    // Presigned links are signed with the function's role, so it needs read access.
    exportBucket.grantRead(exportFunction);
    readParameters(exportFunction, exportParameters);

    api.addRoutes({
      path: "/export",
      methods: [apigwv2.HttpMethod.GET],
      integration: new HttpLambdaIntegration("ExportIntegration", exportFunction)
    });

    // Strava sends a handful of events a day; anything far above that is noise.
    const defaultStage = api.defaultStage?.node.defaultChild as apigwv2.CfnStage;
    defaultStage.defaultRouteSettings = { throttlingRateLimit: 10, throttlingBurstLimit: 20 };

    // --- Alarm ------------------------------------------------------------
    const alarmTopic = new sns.Topic(this, "AlarmTopic", {
      displayName: "CarbUp Strava pipeline alarms"
    });
    if (props.alertEmail) {
      alarmTopic.addSubscription(new subscriptions.EmailSubscription(props.alertEmail));
    }

    const dlqAlarm = new cloudwatch.Alarm(this, "DeadLetterAlarm", {
      alarmDescription:
        "A Strava event failed every retry and is in the dead-letter queue. Check the worker's logs.",
      metric: deadLetterQueue.metricApproximateNumberOfMessagesVisible({
        period: cdk.Duration.minutes(5),
        statistic: cloudwatch.Stats.MAXIMUM
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING
    });
    dlqAlarm.addAlarmAction(new cloudwatchActions.SnsAction(alarmTopic));

    const catchUpAlarm = new cloudwatch.Alarm(this, "CatchUpFailedAlarm", {
      alarmDescription:
        "The nightly Strava catch-up failed for at least one user. Check the catch-up logs.",
      metric: catchUpFunction.metricErrors({
        period: cdk.Duration.hours(1),
        statistic: cloudwatch.Stats.SUM
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING
    });
    catchUpAlarm.addAlarmAction(new cloudwatchActions.SnsAction(alarmTopic));

    // --- Outputs ----------------------------------------------------------
    new cdk.CfnOutput(this, "WebhookUrl", {
      description: "Callback URL to register with Strava",
      value: `${api.apiEndpoint}/strava/webhook`
    });
    new cdk.CfnOutput(this, "ExportUrl", {
      description: "EXPORT_API_URL for Vercel",
      value: `${api.apiEndpoint}/export`
    });
    new cdk.CfnOutput(this, "QueueName", { value: queue.queueName });
    new cdk.CfnOutput(this, "IngestLogGroup", { value: ingestLogs.logGroupName });
    new cdk.CfnOutput(this, "WorkerLogGroup", { value: workerLogs.logGroupName });
    new cdk.CfnOutput(this, "CatchUpLogGroup", { value: catchUpLogs.logGroupName });
    new cdk.CfnOutput(this, "ExportLogGroup", { value: exportLogs.logGroupName });
    new cdk.CfnOutput(this, "DeadLetterQueueName", { value: deadLetterQueue.queueName });
  }
}
