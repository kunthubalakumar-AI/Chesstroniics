import { Stack, type StackProps, RemovalPolicy, Duration } from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import type { Construct } from "constructs";
import type { StageConfig } from "./config";
import { ROLES } from "../../packages/shared/src/roles";

export interface IdentityStackProps extends StackProps {
  config: StageConfig;
}

/**
 * Amazon Cognito identity provider. Cognito Groups map 1:1 to application roles (see
 * docs/security-model.md #1). MFA is required for Corporate Admin / Finance Approver / Finance
 * Manager at the group-policy level and is re-checked per-action server-side. SAML/OIDC federation
 * (Google Workspace, Microsoft Entra ID) is added later purely as additional
 * UserPoolIdentityProvider constructs — no application code changes required.
 */
export class IdentityStack extends Stack {
  public readonly userPool: cognito.UserPool;
  public readonly userPoolClient: cognito.UserPoolClient;

  constructor(scope: Construct, id: string, props: IdentityStackProps) {
    super(scope, id, props);
    const { config } = props;

    this.userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName: `chesstronics-${config.stage}`,
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      autoVerify: { email: true },
      mfa: cognito.Mfa.OPTIONAL,
      mfaSecondFactor: { sms: false, otp: true },
      passwordPolicy: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
        tempPasswordValidity: Duration.days(3),
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: config.removalPolicyRetain ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    });

    this.userPoolClient = this.userPool.addClient("WebClient", {
      authFlows: { userSrp: true, custom: true },
      oAuth: {
        flows: { authorizationCodeGrant: true },
        callbackUrls: [`https://${config.domainName}/callback`],
        logoutUrls: [`https://${config.domainName}/login`],
      },
      accessTokenValidity: Duration.minutes(15),
      idTokenValidity: Duration.minutes(15),
      refreshTokenValidity: Duration.days(7),
      preventUserExistenceErrors: true,
    });

    this.userPool.addDomain("HostedDomain", {
      cognitoDomain: { domainPrefix: `chesstronics-${config.stage}` },
    });

    for (const role of ROLES) {
      new cognito.CfnUserPoolGroup(this, `Group${role}`, {
        userPoolId: this.userPool.userPoolId,
        groupName: role,
        description: `Chesstronics application role: ${role}`,
      });
    }

    // Federation extension point (not enabled by default): once Chesstronics IT provides SAML
    // metadata or an OIDC client for Google Workspace / Microsoft Entra ID, register it here, e.g.:
    //
    // new cognito.UserPoolIdentityProviderSaml(this, "EntraId", {
    //   userPool: this.userPool,
    //   metadata: cognito.UserPoolIdentityProviderSamlMetadata.url("https://.../federationmetadata.xml"),
    // });
  }
}
