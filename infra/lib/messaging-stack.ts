import { Stack, type StackProps, Duration } from "aws-cdk-lib";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subscriptions from "aws-cdk-lib/aws-sns-subscriptions";
import * as kms from "aws-cdk-lib/aws-kms";
import type { Construct } from "constructs";
import type { StageConfig } from "./config";

export interface MessagingStackProps extends StackProps {
  config: StageConfig;
  kmsKey: kms.Key;
  /** Ops distribution list / PagerDuty integration email for CloudWatch alarm and batch-failure notifications. */
  alarmEmail?: string;
}

/**
 * Async messaging backbone: SQS queues (with dead-letter queues) for webhook and report-generation
 * processing so those handlers can respond to Stripe/Plaid quickly and do the real work off the
 * request path (docs/security-model.md "Webhook verification"), plus the SNS topic every stack's
 * CloudWatch alarms and the nightly batch's failure notification publish to.
 */
export class MessagingStack extends Stack {
  public readonly alarmTopic: sns.Topic;
  public readonly webhookQueue: sqs.Queue;
  public readonly reportQueue: sqs.Queue;

  constructor(scope: Construct, id: string, props: MessagingStackProps) {
    super(scope, id, props);
    const { config } = props;

    this.alarmTopic = new sns.Topic(this, "AlarmTopic", {
      topicName: `chesstronics-${config.stage}-alarms`,
      masterKey: props.kmsKey,
    });
    if (props.alarmEmail) {
      this.alarmTopic.addSubscription(new subscriptions.EmailSubscription(props.alarmEmail));
    }

    this.webhookQueue = this.makeQueueWithDlq("WebhookQueue", `chesstronics-${config.stage}-webhooks`, props.kmsKey);
    this.reportQueue = this.makeQueueWithDlq("ReportQueue", `chesstronics-${config.stage}-reports`, props.kmsKey);
  }

  private makeQueueWithDlq(id: string, name: string, kmsKey: kms.Key): sqs.Queue {
    const dlq = new sqs.Queue(this, `${id}Dlq`, {
      queueName: `${name}-dlq`,
      encryption: sqs.QueueEncryption.KMS,
      encryptionMasterKey: kmsKey,
      retentionPeriod: Duration.days(14),
    });
    return new sqs.Queue(this, id, {
      queueName: name,
      encryption: sqs.QueueEncryption.KMS,
      encryptionMasterKey: kmsKey,
      visibilityTimeout: Duration.seconds(90),
      deadLetterQueue: { queue: dlq, maxReceiveCount: 5 },
    });
  }
}
