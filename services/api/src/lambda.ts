import serverlessHttp from "serverless-http";
import { createApp } from "./app";

/**
 * AWS Lambda entrypoint behind API Gateway (see docs/architecture.md, section 22). The same Express
 * app used by `npm run dev` / server.ts runs here unmodified — only the transport differs. API
 * Gateway's Cognito JWT Authorizer sits in front of this handler in production; requireAuth
 * (modules/auth/authMiddleware.ts) still re-validates the token so behavior is identical to local
 * dev where there is no authorizer in front of Express.
 */
export const handler = serverlessHttp(createApp());
