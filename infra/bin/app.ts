#!/usr/bin/env node
import "source-map-support/register";
import { App } from "aws-cdk-lib";
import { resolveStage, STAGE_CONFIGS } from "../lib/config";
import { SecurityStack } from "../lib/security-stack";
import { MessagingStack } from "../lib/messaging-stack";
import { DataStack } from "../lib/data-stack";
import { IdentityStack } from "../lib/identity-stack";
import { ApiStack } from "../lib/api-stack";
import { WorkflowStack } from "../lib/workflow-stack";
import { EdgeStack } from "../lib/edge-stack";

const app = new App();
const stage = resolveStage(app.node.tryGetContext("stage") ?? process.env.CDK_STAGE);
const config = STAGE_CONFIGS[stage];

const account = process.env.CDK_DEFAULT_ACCOUNT;
// CloudFront + its ACM certificate + CLOUDFRONT-scope WAF must live in us-east-1; everything else
// is deployed in the same region here for simplicity (one account, one region per environment) —
// see the note in edge-stack.ts if you later split API compute into a different region.
const region = "us-east-1";
const env = { account, region };
const tags = { project: "chesstronics", stage };

const security = new SecurityStack(app, `Chesstronics-${stage}-Security`, { env, config, tags });
const data = new DataStack(app, `Chesstronics-${stage}-Data`, { env, config, tags });
const messaging = new MessagingStack(app, `Chesstronics-${stage}-Messaging`, {
  env,
  config,
  kmsKey: data.kmsKey,
  alarmEmail: app.node.tryGetContext("alarmEmail"),
  tags,
});
messaging.addDependency(data);

const identity = new IdentityStack(app, `Chesstronics-${stage}-Identity`, { env, config, tags });

const api = new ApiStack(app, `Chesstronics-${stage}-Api`, {
  env,
  config,
  vpc: data.vpc,
  dbSecret: data.dbSecret,
  dbHost: data.dbCluster.clusterEndpoint.hostname,
  reportsBucket: data.reportsBucket,
  idempotencyTable: data.idempotencyTable,
  kmsKey: data.kmsKey,
  identity,
  regionalWebAcl: security.regionalWebAcl,
  alarmTopic: messaging.alarmTopic,
  tags,
});
api.addDependency(data);
api.addDependency(identity);
api.addDependency(security);
api.addDependency(messaging);

const workflow = new WorkflowStack(app, `Chesstronics-${stage}-Workflow`, {
  env,
  config,
  vpc: data.vpc,
  dbSecret: data.dbSecret,
  dbHost: data.dbCluster.clusterEndpoint.hostname,
  reportsBucket: data.reportsBucket,
  kmsKey: data.kmsKey,
  alarmTopic: messaging.alarmTopic,
  tags,
});
workflow.addDependency(data);
workflow.addDependency(messaging);

const edge = new EdgeStack(app, `Chesstronics-${stage}-Edge`, { env, config, httpApi: api.httpApi, tags });
edge.addDependency(api);
