export interface SendEmailInput {
  to: string;
  subject: string;
  bodyText: string;
  bodyHtml?: string;
}

export interface SesClient {
  sendEmail(input: SendEmailInput): Promise<{ messageId: string }>;
}
