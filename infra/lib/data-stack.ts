import { Stack, type StackProps, RemovalPolicy, Duration } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as rds from "aws-cdk-lib/aws-rds";
import * as kms from "aws-cdk-lib/aws-kms";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import type { Construct } from "constructs";
import type { StageConfig } from "./config";

export interface DataStackProps extends StackProps {
  config: StageConfig;
}

/**
 * Data & Governance layer: Aurora PostgreSQL Serverless v2 (operational database), a DynamoDB table
 * for high-volume idempotency/event tracking where a KV store fits better than Postgres, the
 * KMS-encrypted S3 bucket for generated reports/statements, and the customer-managed KMS key used to
 * encrypt all of the above plus Secrets Manager and CloudWatch Logs.
 */
export class DataStack extends Stack {
  public readonly kmsKey: kms.Key;
  public readonly dbCluster: rds.DatabaseCluster;
  public readonly dbSecret: secretsmanager.ISecret;
  public readonly reportsBucket: s3.Bucket;
  public readonly idempotencyTable: dynamodb.Table;
  public readonly vpc: ec2.Vpc;

  constructor(scope: Construct, id: string, props: DataStackProps) {
    super(scope, id, props);
    const { config } = props;
    const removalPolicy = config.removalPolicyRetain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY;

    this.kmsKey = new kms.Key(this, "PlatformKey", {
      alias: `chesstronics-${config.stage}-platform`,
      enableKeyRotation: true,
      removalPolicy,
    });

    this.vpc = new ec2.Vpc(this, "Vpc", {
      maxAzs: 2,
      natGateways: config.stage === "prod" || config.stage === "uat" ? 1 : 0,
      subnetConfiguration: [
        { name: "public", subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
        { name: "private", subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 24 },
        { name: "isolated", subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
      ],
    });

    this.dbCluster = new rds.DatabaseCluster(this, "AuroraCluster", {
      engine: rds.DatabaseClusterEngine.auroraPostgres({ version: rds.AuroraPostgresEngineVersion.VER_15_5 }),
      vpc: this.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      storageEncryptionKey: this.kmsKey,
      credentials: rds.Credentials.fromGeneratedSecret("chesstronics_app", { encryptionKey: this.kmsKey }),
      defaultDatabaseName: "chesstronics",
      serverlessV2MinCapacity: config.auroraMinCapacity,
      serverlessV2MaxCapacity: config.auroraMaxCapacity,
      writer: rds.ClusterInstance.serverlessV2("writer"),
      readers: config.stage === "prod" ? [rds.ClusterInstance.serverlessV2("reader", { scaleWithWriter: true })] : [],
      backup: { retention: Duration.days(config.stage === "prod" ? 35 : 7) },
      removalPolicy,
      deletionProtection: config.stage === "prod",
    });
    this.dbSecret = this.dbCluster.secret!;

    this.reportsBucket = new s3.Bucket(this, "ReportsBucket", {
      bucketName: `chesstronics-${config.stage}-reports-${this.account}`,
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: this.kmsKey,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      versioned: true,
      lifecycleRules: [{ expiration: Duration.days(400), noncurrentVersionExpiration: Duration.days(30) }],
      removalPolicy,
      autoDeleteObjects: !config.removalPolicyRetain,
    });

    // Idempotency/high-volume event store (webhook replay protection, payment idempotency cache) —
    // Postgres already enforces this via unique constraints in this reference implementation
    // (see services/api/src/db/migrations/0001_init.sql), but DynamoDB is provisioned here per the
    // architecture for workloads that outgrow a single Aurora writer.
    this.idempotencyTable = new dynamodb.Table(this, "IdempotencyTable", {
      tableName: `chesstronics-${config.stage}-idempotency`,
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.CUSTOMER_MANAGED,
      encryptionKey: this.kmsKey,
      timeToLiveAttribute: "ttl",
      removalPolicy,
    });
  }
}
