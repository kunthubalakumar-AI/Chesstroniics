import { Router } from "express";
import { z } from "zod";
import { login, refresh, issueAccessTokenForUser } from "./mockCognito";
import { requireAuth } from "./authMiddleware";
import { asyncHandler } from "../../lib/asyncHandler";

export const authRouter = Router();

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const ip = req.ip ?? "unknown";
    const result = await login(email, password, ip, req.correlationId);
    res.json({
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      requiresMfaStepUp: result.requiresMfaStepUp,
      user: result.user,
    });
  })
);

const refreshSchema = z.object({ refreshToken: z.string() });

authRouter.post(
  "/refresh",
  asyncHandler(async (req, res) => {
    const { refreshToken } = refreshSchema.parse(req.body);
    const { sub } = refresh(refreshToken);
    const { accessToken, user } = await issueAccessTokenForUser(sub);
    res.json({ accessToken, user });
  })
);

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ user: req.user });
  })
);
