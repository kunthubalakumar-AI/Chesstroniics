import { Stack, type StackProps, RemovalPolicy, Duration } from "aws-cdk-lib";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as targets from "aws-cdk-lib/aws-route53-targets";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as wafv2 from "aws-cdk-lib/aws-wafv2";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import path from "node:path";
import type { Construct } from "constructs";
import type { StageConfig } from "./config";

export interface EdgeStackProps extends StackProps {
  config: StageConfig;
  httpApi: apigwv2.HttpApi;
}

/**
 * Engagement layer edge: Route 53 -> CloudFront -> private S3 (React SPA, Origin Access Control) with
 * /api/* forwarded to API Gateway, HTTPS-only, fronted by a CloudFront-scoped WAF WebACL.
 *
 * IMPORTANT: CloudFront distributions and their ACM certificates must be created in us-east-1, and a
 * CLOUDFRONT-scope WAFv2 WebACL must also live in us-east-1 — this stack's `env.region` must be set
 * to "us-east-1" in bin/app.ts regardless of which region the rest of the platform runs in.
 */
export class EdgeStack extends Stack {
  constructor(scope: Construct, id: string, props: EdgeStackProps) {
    super(scope, id, props);
    const { config } = props;
    const removalPolicy = config.removalPolicyRetain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY;

    const siteBucket = new s3.Bucket(this, "SpaBucket", {
      bucketName: `chesstronics-${config.stage}-spa-${this.account}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy,
      autoDeleteObjects: !config.removalPolicyRetain,
    });

    const hostedZone = route53.HostedZone.fromLookup(this, "HostedZone", { domainName: config.hostedZoneDomain });

    const certificate = new acm.Certificate(this, "SiteCertificate", {
      domainName: config.domainName,
      validation: acm.CertificateValidation.fromDns(hostedZone),
    });

    const cloudFrontWebAcl = new wafv2.CfnWebACL(this, "CloudFrontWebAcl", {
      name: `chesstronics-${config.stage}-cf-waf`,
      scope: "CLOUDFRONT",
      defaultAction: { allow: {} },
      visibilityConfig: {
        sampledRequestsEnabled: true,
        cloudWatchMetricsEnabled: true,
        metricName: `chesstronics-${config.stage}-cf-waf`,
      },
      rules: [
        {
          name: "AWSManagedRulesCommonRuleSet",
          priority: 0,
          overrideAction: { none: {} },
          statement: { managedRuleGroupStatement: { vendorName: "AWS", name: "AWSManagedRulesCommonRuleSet" } },
          visibilityConfig: {
            sampledRequestsEnabled: true,
            cloudWatchMetricsEnabled: true,
            metricName: "CommonRuleSet",
          },
        },
      ],
    });

    const apiDomain = `${props.httpApi.apiId}.execute-api.${Stack.of(props.httpApi).region}.amazonaws.com`;

    const distribution = new cloudfront.Distribution(this, "Distribution", {
      domainNames: [config.domainName],
      certificate,
      webAclId: cloudFrontWebAcl.attrArn,
      defaultRootObject: "index.html",
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      additionalBehaviors: {
        "/api/*": {
          origin: new origins.HttpOrigin(apiDomain, { protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        },
      },
      errorResponses: [
        // SPA client-side routing: unknown paths fall back to index.html instead of CloudFront's 403/404.
        { httpStatus: 403, responseHttpStatus: 200, responsePagePath: "/index.html", ttl: Duration.seconds(0) },
        { httpStatus: 404, responseHttpStatus: 200, responsePagePath: "/index.html", ttl: Duration.seconds(0) },
      ],
    });

    new route53.ARecord(this, "AliasRecord", {
      zone: hostedZone,
      recordName: config.domainName,
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution)),
    });

    // Deploys the built apps/web/dist bundle. Run `npm run build -w apps/web` before `cdk deploy`.
    new s3deploy.BucketDeployment(this, "DeploySpa", {
      sources: [s3deploy.Source.asset(path.join(__dirname, "../../apps/web/dist"))],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ["/*"],
    });
  }
}
