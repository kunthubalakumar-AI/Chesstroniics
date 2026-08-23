import { randomUUID } from "node:crypto";
import { log } from "../../lib/observability";
import type { SendEmailInput, SesClient } from "./SesClient";

/** Logs emails instead of sending them. Swap for a real @aws-sdk/client-sesv2 adapter in production. */
export class MockSesClient implements SesClient {
  async sendEmail(input: SendEmailInput): Promise<{ messageId: string }> {
    const messageId = `mock-ses-${randomUUID()}`;
    log("info", "mock_email_sent", { messageId, to: input.to, subject: input.subject });
    return { messageId };
  }
}
