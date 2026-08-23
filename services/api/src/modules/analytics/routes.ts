import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { franchiseScope, assertFranchiseAccess } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth);

const rangeSchema = z.object({
  franchiseId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});

function scopeClause(user: import("../auth/types").AuthenticatedUser, franchiseId: string | undefined, alias: string) {
  if (franchiseId) {
    assertFranchiseAccess(user, franchiseId);
    return { clause: `${alias}.franchise_id = $1`, params: [franchiseId] as unknown[] };
  }
  const scope = franchiseScope(user);
  if (scope === null) return { clause: "true", params: [] as unknown[] };
  return { clause: `${alias}.franchise_id = ANY($1)`, params: [scope] as unknown[] };
}

analyticsRouter.get(
  "/financial",
  asyncHandler(async (req, res) => {
    const q = rangeSchema.parse(req.query);
    const { clause, params } = scopeClause(req.user!, q.franchiseId, "rt");
    const { rows } = await pool.query(
      `SELECT date_trunc('month', transaction_date) AS month,
              SUM(gross_amount) AS gross_revenue, SUM(net_amount) AS net_revenue
       FROM revenue_transaction rt WHERE ${clause}
       GROUP BY month ORDER BY month`,
      params
    );

    const { clause: sClause, params: sParams } = scopeClause(req.user!, q.franchiseId, "s");
    const { rows: royalty } = await pool.query(
      `SELECT date_trunc('month', period_end) AS month, SUM(royalty_amount) AS royalty, SUM(net_settlement) AS franchise_earnings
       FROM settlement s WHERE ${sClause} GROUP BY month ORDER BY month`,
      sParams
    );

    res.json({ revenueTrend: rows, royaltyTrend: royalty });
  })
);

analyticsRouter.get(
  "/students",
  asyncHandler(async (req, res) => {
    const q = rangeSchema.parse(req.query);
    const { clause, params } = scopeClause(req.user!, q.franchiseId, "l");
    const { rows } = await pool.query(
      `SELECT COUNT(*) FILTER (WHERE s.status = 'ACTIVE') AS active_students,
              COUNT(*) FILTER (WHERE s.enrolled_at >= now() - interval '30 days') AS new_students,
              COUNT(*) FILTER (WHERE s.status = 'CHURNED') AS churned_students,
              ROUND(100.0 * COUNT(*) FILTER (WHERE s.status = 'ACTIVE') / GREATEST(COUNT(*),1), 1) AS retention_rate
       FROM student s JOIN franchise_location l ON l.id = s.location_id WHERE ${clause}`,
      params
    );
    res.json({ data: rows[0] });
  })
);

analyticsRouter.get(
  "/players",
  asyncHandler(async (req, res) => {
    const q = rangeSchema.parse(req.query);
    const { clause, params } = scopeClause(req.user!, q.franchiseId, "l");
    const { rows } = await pool.query(
      `SELECT COUNT(*) FILTER (WHERE p.status = 'ACTIVE') AS active_players,
              COUNT(*) FILTER (WHERE p.registered_at >= now() - interval '30 days') AS new_players,
              COUNT(DISTINCT r.player_id) AS repeat_players
       FROM player p JOIN franchise_location l ON l.id = p.location_id
       LEFT JOIN registration r ON r.player_id = p.id
       WHERE ${clause}`,
      params
    );
    res.json({ data: rows[0] });
  })
);

analyticsRouter.get(
  "/tournaments",
  asyncHandler(async (req, res) => {
    const q = rangeSchema.parse(req.query);
    const { clause, params } = scopeClause(req.user!, q.franchiseId, "l");
    const { rows } = await pool.query(
      `SELECT t.id, t.name, t.event_date, COUNT(r.id) AS registrations,
              COUNT(DISTINCT r.player_id) AS unique_players, SUM(t.entry_fee) AS revenue
       FROM tournament t JOIN franchise_location l ON l.id = t.location_id
       LEFT JOIN registration r ON r.tournament_id = t.id
       WHERE ${clause} GROUP BY t.id ORDER BY t.event_date DESC LIMIT 50`,
      params
    );
    res.json({ data: rows });
  })
);

analyticsRouter.get(
  "/franchises",
  asyncHandler(async (req, res) => {
    const scope = franchiseScope(req.user!);
    const { rows } = await pool.query(
      `SELECT f.id, f.name,
              COALESCE(SUM(rt.net_amount),0) AS revenue,
              COALESCE(SUM(s.royalty_amount),0) AS royalty_contribution,
              (SELECT COUNT(*) FROM student st JOIN franchise_location l ON l.id = st.location_id WHERE l.franchise_id = f.id AND st.status='ACTIVE') AS active_students
       FROM franchise f
       LEFT JOIN revenue_transaction rt ON rt.franchise_id = f.id
       LEFT JOIN settlement s ON s.franchise_id = f.id
       ${scope === null ? "" : "WHERE f.id = ANY($1)"}
       GROUP BY f.id ORDER BY revenue DESC`,
      scope === null ? [] : [scope]
    );
    res.json({ data: rows });
  })
);
