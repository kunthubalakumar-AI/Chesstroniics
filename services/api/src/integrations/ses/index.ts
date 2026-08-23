import { config } from "../../config";
import type { SesClient } from "./SesClient";
import { MockSesClient } from "./mockSesClient";

function createRealSesClient(): SesClient {
  throw new Error("Real SES client not configured. Implement integrations/ses/realSesClient.ts using @aws-sdk/client-sesv2.");
}

export const sesClient: SesClient = config.ses.useMock ? new MockSesClient() : createRealSesClient();
export type { SesClient, SendEmailInput } from "./SesClient";
