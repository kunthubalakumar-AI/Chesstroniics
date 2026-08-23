import { Stack, type StackProps, RemovalPolicy } from "aws-cdk-lib";
import * as wafv2 from "aws-cdk-lib/aws-wafv2";
import * as cloudtrail from "aws-cdk-lib/aws-cloudtrail";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as guardduty from "aws-cdk-lib/aws-guardduty";
import type { Construct } from "constructs";
import type { StageConfig } from "./config";

export interface SecurityStackProps extends StackProps {
  config: StageConfig;
}

/**
 * Perimeter and account-level security: AWS WAF (regional, for API Gateway — the CloudFront-scoped
 * WebACL is created in edge-stack.ts since CLOUDFRONT-scope WebACLs must live in us-east-1),
 * CloudTrail for full API audit history, and GuardDuty for threat detection in higher environments.
 * Security Hub aggregation is enabled at the AWS Organization level and is intentionally not
 * duplicated per-stack here.
 */
export class SecurityStack extends Stack {
  public readonly regionalWebAcl: wafv2.CfnWebACL;

  constructor(scope: Construct, id: string, props: SecurityStackProps) {
    super(scope, id, props);
    const { config } = props;

    this.regionalWebAcl = new wafv2.CfnWebACL(this, "ApiWebAcl", {
      name: `chesstronics-${config.stage}-api-waf`,
      scope: "REGIONAL",
      defaultAction: { allow: {} },
      visibilityConfig: {
        sampledRequestsEnabled: true,
        cloudWatchMetricsEnabled: true,
        metricName: `chesstronics-${config.stage}-api-waf`,
      },
      rules: [
        managedRuleGroup("AWSManagedRulesCommonRuleSet", 0),
        managedRuleGroup("AWSManagedRulesSQLiRuleSet", 1),
        managedRuleGroup("AWSManagedRulesKnownBadInputsRuleSet", 2),
        {
          name: "RateLimitPerIp",
          priority: 3,
          action: { block: {} },
          statement: { rateBasedStatement: { limit: 2000, aggregateKeyType: "IP" } },
          visibilityConfig: {
            sampledRequestsEnabled: true,
            cloudWatchMetricsEnabled: true,
            metricName: `chesstronics-${config.stage}-rate-limit`,
          },
        },
      ],
    });

    const trailBucket = new s3.Bucket(this, "CloudTrailBucket", {
      bucketName: `chesstronics-${config.stage}-cloudtrail-${this.account}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: config.removalPolicyRetain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      autoDeleteObjects: !config.removalPolicyRetain,
    });

    new cloudtrail.Trail(this, "AccountTrail", {
      trailName: `chesstronics-${config.stage}-trail`,
      bucket: trailBucket,
      isMultiRegionTrail: true,
      enableFileValidation: true,
      sendToCloudWatchLogs: true,
    });

    if (config.enableGuardDuty) {
      new guardduty.CfnDetector(this, "Detector", { enable: true, findingPublishingFrequency: "FIFTEEN_MINUTES" });
    }
  }
}

function managedRuleGroup(name: string, priority: number): wafv2.CfnWebACL.RuleProperty {
  return {
    name,
    priority,
    overrideAction: { none: {} },
    statement: { managedRuleGroupStatement: { vendorName: "AWS", name } },
    visibilityConfig: { sampledRequestsEnabled: true, cloudWatchMetricsEnabled: true, metricName: name },
  };
}
