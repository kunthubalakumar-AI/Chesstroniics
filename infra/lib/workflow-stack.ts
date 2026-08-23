import { Stack, type StackProps, Duration } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as sfn from "aws-cdk-lib/aws-stepfunctions";
import * as tasks from "aws-cdk-lib/aws-stepfunctions-tasks";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import * as iam from "aws-cdk-lib/aws-iam";
import * as sns from "aws-cdk-lib/aws-sns";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as kms from "aws-cdk-lib/aws-kms";
import path from "node:path";
import type { Construct } from "constructs";
import type { StageConfig } from "./config";
import { nearestLogRetentionDays } from "./log-retention";

export interface WorkflowStackProps extends StackProps {
  config: StageConfig;
  vpc: ec2.Vpc;
  dbSecret: secretsmanager.ISecret;
  dbHost: string;
  reportsBucket: s3.Bucket;
  kmsKey: kms.Key;
  alarmTopic: sns.Topic;
}

/**
 * Nightly batch orchestration: EventBridge Scheduler fires at 23:30 in the business timezone every
 * night (docs/architecture.md section 18) and starts a Step Functions execution that chains
 * Validate -> Aggregate -> Calculate -> Reconcile -> Generate Reports -> Deliver Reports ->
 * Update Audit -> Notify. Each state invokes the same batch-step Lambda
 * (services/api/src/batch/stepHandler.ts) with a different `step` name, threading the accumulated
 * BatchContext through `context` so later steps see what earlier ones found.
 */
export class WorkflowStack extends Stack {
  constructor(scope: Construct, id: string, props: WorkflowStackProps) {
    super(scope, id, props);
    const { config } = props;

    const batchStepFn = new nodejs.NodejsFunction(this, "BatchStepFunction", {
      functionName: `chesstronics-${config.stage}-batch-step`,
      entry: path.join(__dirname, "../../services/api/src/batch/stepHandler.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 512,
      timeout: Duration.minutes(5),
      vpc: props.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      environment: {
        NODE_ENV: config.stage === "prod" ? "production" : config.stage,
        AWS_SECRETS_ENABLED: "true",
        DB_SECRET_ARN: props.dbSecret.secretArn,
        DB_HOST: props.dbHost,
        REPORTS_S3_BUCKET: props.reportsBucket.bucketName,
        SES_USE_MOCK: config.stage === "prod" ? "false" : "true",
        BUSINESS_TIMEZONE: "America/New_York",
      },
      projectRoot: path.join(__dirname, "../.."),
      depsLockFilePath: path.join(__dirname, "../../package-lock.json"),
      bundling: { minify: true, sourceMap: true, target: "node20" },
      logRetention: nearestLogRetentionDays(config.logRetentionDays),
    });
    props.dbSecret.grantRead(batchStepFn);
    props.reportsBucket.grantReadWrite(batchStepFn);
    props.kmsKey.grantEncryptDecrypt(batchStepFn);

    const invoke = (name: string, step: string) =>
      new tasks.LambdaInvoke(this, name, {
        lambdaFunction: batchStepFn,
        payload: sfn.TaskInput.fromObject({ step, context: sfn.JsonPath.entirePayload }),
        outputPath: "$.Payload",
        retryOnServiceExceptions: true,
      });

    const validate = invoke("Validate", "VALIDATE");
    const aggregate = invoke("Aggregate", "AGGREGATE");
    const calculate = invoke("Calculate", "CALCULATE");
    const reconcile = invoke("Reconcile", "RECONCILE");
    const generateReports = invoke("GenerateAndDeliverReports", "GENERATE_AND_DELIVER_REPORTS");
    const notify = invoke("Notify", "NOTIFY");

    const notifyOpsOfFailure = new tasks.SnsPublish(this, "NotifyOpsOfBatchFailure", {
      topic: props.alarmTopic,
      message: sfn.TaskInput.fromText("Chesstronics nightly batch failed — see Step Functions execution history."),
    });

    const definition = validate
      .addCatch(notifyOpsOfFailure, { resultPath: "$.error" })
      .next(aggregate.addCatch(notifyOpsOfFailure, { resultPath: "$.error" }))
      .next(calculate.addCatch(notifyOpsOfFailure, { resultPath: "$.error" }))
      .next(reconcile.addCatch(notifyOpsOfFailure, { resultPath: "$.error" }))
      .next(generateReports.addCatch(notifyOpsOfFailure, { resultPath: "$.error" }))
      .next(notify.addCatch(notifyOpsOfFailure, { resultPath: "$.error" }));

    const stateMachine = new sfn.StateMachine(this, "NightlyBatchStateMachine", {
      stateMachineName: `chesstronics-${config.stage}-nightly-batch`,
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      timeout: Duration.hours(2),
      tracingEnabled: true,
    });

    const schedulerRole = new iam.Role(this, "SchedulerRole", {
      assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com"),
    });
    stateMachine.grantStartExecution(schedulerRole);

    new scheduler.CfnSchedule(this, "NightlySchedule", {
      name: `chesstronics-${config.stage}-nightly-batch`,
      // 23:30 in the configured business timezone, handled natively by EventBridge Scheduler
      // (rather than EventBridge Rules, which only run in UTC) — see docs/architecture.md section 18.
      scheduleExpression: "cron(30 23 * * ? *)",
      scheduleExpressionTimezone: "America/New_York",
      flexibleTimeWindow: { mode: "OFF" },
      target: {
        arn: stateMachine.stateMachineArn,
        roleArn: schedulerRole.roleArn,
        // Empty BatchContext — the execution's initial $ input. The Validate task below wraps this
        // as { step: "VALIDATE", context: $ } for the first Lambda invocation.
        input: JSON.stringify({}),
        retryPolicy: { maximumRetryAttempts: 2, maximumEventAgeInSeconds: 3600 },
      },
    });
  }
}
