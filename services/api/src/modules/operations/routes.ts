import { Router } from "express";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { franchiseScope } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";

/** Read-only listings for the Operations nav group (Students, Players, Classes, Tournaments). */
function scopedListRouter(table: string, orderBy: string, franchiseColumn: "location_id" | "direct" = "location_id") {
  const router = Router();
  router.use(requireAuth);
  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const scope = franchiseScope(req.user!);
      const joinScope =
        franchiseColumn === "location_id"
          ? `JOIN franchise_location l ON l.id = t.location_id`
          : "";
      const where = scope === null ? "" : franchiseColumn === "location_id" ? "WHERE l.franchise_id = ANY($1)" : "WHERE t.franchise_id = ANY($1)";
      const { rows } = await pool.query(
        `SELECT t.* FROM ${table} t ${joinScope} ${where} ORDER BY ${orderBy} LIMIT 500`,
        scope === null ? [] : [scope]
      );
      res.json({ data: rows });
    })
  );
  return router;
}

export const studentsRouter = scopedListRouter("student", "t.last_name");
export const playersRouter = scopedListRouter("player", "t.last_name");
export const tournamentsRouter = scopedListRouter("tournament", "t.event_date DESC");

export const classesRouter = Router();
classesRouter.use(requireAuth);
classesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const scope = franchiseScope(req.user!);
    const { rows } = await pool.query(
      `SELECT c.*, p.name AS program_name FROM class c
       JOIN program p ON p.id = c.program_id
       JOIN franchise_location l ON l.id = p.location_id
       ${scope === null ? "" : "WHERE l.franchise_id = ANY($1)"}
       ORDER BY c.name LIMIT 500`,
      scope === null ? [] : [scope]
    );
    res.json({ data: rows });
  })
);
