import { Stack, type StackProps, Duration } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as authorizers from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as wafv2 from "aws-cdk-lib/aws-wafv2";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as kms from "aws-cdk-lib/aws-kms";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as cwActions from "aws-cdk-lib/aws-cloudwatch-actions";
import * as sns from "aws-cdk-lib/aws-sns";
import path from "node:path";
import type { Construct } from "constructs";
import type { StageConfig } from "./config";
import { nearestLogRetentionDays } from "./log-retention";
import type { IdentityStack } from "./identity-stack";

export interface ApiStackProps extends StackProps {
  config: StageConfig;
  vpc: ec2.Vpc;
  dbSecret: secretsmanager.ISecret;
  dbHost: string;
  reportsBucket: s3.Bucket;
  idempotencyTable: dynamodb.Table;
  kmsKey: kms.Key;
  identity: IdentityStack;
  regionalWebAcl: wafv2.CfnWebACL;
  alarmTopic: sns.Topic;
}

/**
 * The Business Services + Integration layer: one Lambda function running the full Express app
 * (services/api/src/lambda.ts, the same app.ts used by `npm run dev`) behind an HTTP API secured by
 * a Cognito JWT authorizer. Splitting into fully separate per-domain Lambdas (user/franchise/revenue/
 * settlement/royalty/approval/payment/plaid/stripe/reporting/notification/audit, per
 * docs/architecture.md section 22) is a mechanical follow-up once traffic patterns justify
 * independent scaling/deploy cadences — the Express router boundaries in services/api/src/modules/*
 * already match those service boundaries 1:1, so splitting later does not require re-architecting
 * the application code.
 */
export class ApiStack extends Stack {
  public readonly httpApi: apigwv2.HttpApi;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const { config } = props;

    const fn = new nodejs.NodejsFunction(this, "ApiFunction", {
      functionName: `chesstronics-${config.stage}-api`,
      entry: path.join(__dirname, "../../services/api/src/lambda.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_20_X,
      memorySize: 512,
      timeout: Duration.seconds(29), // API Gateway's own hard limit
      vpc: props.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      environment: {
        NODE_ENV: config.stage === "prod" ? "production" : config.stage,
        AUTH_PROVIDER: "cognito",
        AWS_SECRETS_ENABLED: "true",
        DB_SECRET_ARN: props.dbSecret.secretArn,
        DB_HOST: props.dbHost,
        WEB_APP_ORIGIN: `https://${config.domainName}`,
        SELF_BASE_URL: `https://${config.domainName}`,
        REPORTS_S3_BUCKET: props.reportsBucket.bucketName,
        IDEMPOTENCY_TABLE: props.idempotencyTable.tableName,
        COGNITO_USER_POOL_ID: props.identity.userPool.userPoolId,
        COGNITO_CLIENT_ID: props.identity.userPoolClient.userPoolClientId,
        PLAID_USE_MOCK: config.stage === "prod" ? "false" : "true",
        STRIPE_USE_MOCK: config.stage === "prod" ? "false" : "true",
        SES_USE_MOCK: config.stage === "prod" ? "false" : "true",
        BUSINESS_TIMEZONE: "America/New_York",
      },
      // The Lambda's entry file lives in the services/api workspace, not this infra workspace, so
      // esbuild's project-root/lockfile inference needs an explicit push to the monorepo root —
      // otherwise it cannot resolve the @chesstronics/shared workspace dependency while bundling.
      projectRoot: path.join(__dirname, "../.."),
      depsLockFilePath: path.join(__dirname, "../../package-lock.json"),
      bundling: { minify: true, sourceMap: true, target: "node20" },
      logRetention: nearestLogRetentionDays(config.logRetentionDays),
    });

    props.dbSecret.grantRead(fn);
    props.reportsBucket.grantReadWrite(fn);
    props.idempotencyTable.grantReadWriteData(fn);
    props.kmsKey.grantEncryptDecrypt(fn);

    const authorizer = new authorizers.HttpUserPoolAuthorizer("CognitoAuthorizer", props.identity.userPool, {
      userPoolClients: [props.identity.userPoolClient],
    });

    this.httpApi = new apigwv2.HttpApi(this, "HttpApi", {
      apiName: `chesstronics-${config.stage}-api`,
      corsPreflight: {
        allowOrigins: [`https://${config.domainName}`],
        allowMethods: [apigwv2.CorsHttpMethod.ANY],
        allowHeaders: ["Authorization", "Content-Type", "Idempotency-Key", "X-Correlation-Id"],
      },
      defaultAuthorizer: authorizer,
      defaultIntegration: new integrations.HttpLambdaIntegration("DefaultIntegration", fn),
    });

    // Webhook + auth routes are intentionally NOT behind the Cognito authorizer (Stripe/Plaid sign
    // their own payloads; login precedes having a token) — the Express app still re-validates
    // everything else per-route via requireAuth/requireRole regardless of what reaches it.
    for (const publicPath of ["/api/webhooks/{proxy+}", "/api/auth/{proxy+}"]) {
      this.httpApi.addRoutes({
        path: publicPath,
        methods: [apigwv2.HttpMethod.ANY],
        integration: new integrations.HttpLambdaIntegration(`Public${publicPath.replace(/[^a-zA-Z]/g, "")}`, fn),
        authorizer: new apigwv2.HttpNoneAuthorizer(),
      });
    }

    new wafv2.CfnWebACLAssociation(this, "ApiWafAssociation", {
      resourceArn: `arn:aws:apigateway:${this.region}::/apis/${this.httpApi.apiId}/stages/$default`,
      webAclArn: props.regionalWebAcl.attrArn,
    });

    // Alert on Lambda errors and throttles — one of the required CloudWatch alarms from
    // docs/architecture.md section 34 ("API 5xx", "Lambda errors").
    fn.metricErrors({ period: Duration.minutes(5) })
      .createAlarm(this, "ApiFunctionErrorsAlarm", {
        alarmName: `chesstronics-${config.stage}-api-lambda-errors`,
        threshold: 5,
        evaluationPeriods: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      })
      .addAlarmAction(new cwActions.SnsAction(props.alarmTopic));
  }
}
