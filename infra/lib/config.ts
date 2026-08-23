export type Stage = "dev" | "test" | "uat" | "prod";

export interface StageConfig {
  stage: Stage;
  /** analytics.chesstronics.com for prod; stage-prefixed subdomains for lower environments. */
  domainName: string;
  hostedZoneDomain: string;
  auroraMinCapacity: number;
  auroraMaxCapacity: number;
  removalPolicyRetain: boolean;
  enableWaf: boolean;
  enableGuardDuty: boolean;
  logRetentionDays: number;
}

export const STAGE_CONFIGS: Record<Stage, StageConfig> = {
  dev: {
    stage: "dev",
    domainName: "dev.analytics.chesstronics.com",
    hostedZoneDomain: "chesstronics.com",
    auroraMinCapacity: 0.5,
    auroraMaxCapacity: 2,
    removalPolicyRetain: false,
    enableWaf: true,
    enableGuardDuty: false,
    logRetentionDays: 14,
  },
  test: {
    stage: "test",
    domainName: "test.analytics.chesstronics.com",
    hostedZoneDomain: "chesstronics.com",
    auroraMinCapacity: 0.5,
    auroraMaxCapacity: 2,
    removalPolicyRetain: false,
    enableWaf: true,
    enableGuardDuty: false,
    logRetentionDays: 30,
  },
  uat: {
    stage: "uat",
    domainName: "uat.analytics.chesstronics.com",
    hostedZoneDomain: "chesstronics.com",
    auroraMinCapacity: 0.5,
    auroraMaxCapacity: 4,
    removalPolicyRetain: true,
    enableWaf: true,
    enableGuardDuty: true,
    logRetentionDays: 90,
  },
  prod: {
    stage: "prod",
    domainName: "analytics.chesstronics.com",
    hostedZoneDomain: "chesstronics.com",
    auroraMinCapacity: 1,
    auroraMaxCapacity: 16,
    removalPolicyRetain: true,
    enableWaf: true,
    enableGuardDuty: true,
    logRetentionDays: 400,
  },
};

export function resolveStage(raw: string | undefined): Stage {
  const stage = (raw ?? "dev") as Stage;
  if (!(stage in STAGE_CONFIGS)) {
    throw new Error(`Unknown stage "${raw}". Expected one of: dev, test, uat, prod`);
  }
  return stage;
}
