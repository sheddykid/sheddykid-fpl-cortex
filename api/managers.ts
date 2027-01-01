import type { VercelRequest, VercelResponse } from "../src/vercel-types.js";
import { metric } from "@vercel/functions";
import { authenticateBearer, SupabaseAuthServiceError } from "../src/fpl/auth.js";
import { checked, getDb, SupabaseConfigurationError } from "../src/fpl/db.js";
import { ManagerOwnershipConflictError, syncManager } from "../src/fpl/sync.js";

export const config = { maxDuration: 60 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const startedAt = performance.now();
  let outcome = "error";
  const reply = (status: number, body: unknown, resultOutcome?: string) => {
    outcome = resultOutcome ?? (status < 400 ? "success" : status === 401 ? "unauthorized" : "error");
    return res.status(status).json(body);
  };

  try {
    if (req.method !== "GET" && req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return reply(405, { error: "Method not allowed. Use GET or POST." });
    }

    const identity = await authenticateBearer(req.headers.authorization);
    if (!identity) return reply(401, { error: "A valid Supabase Auth bearer token is required." });

    if (req.method === "GET") {
      const managers = await checked<any[]>(
        getDb().from("managers").select("id,fpl_manager_id,display_name,created_at")
          .eq("owner_user_id", identity.userId).order("created_at", { ascending: true })
      );
      return reply(200, { managers });
    }

    const managerId = Number(req.body?.manager_id);
    const syncExisting = req.body?.sync === true;
    if (!Number.isSafeInteger(managerId) || managerId <= 0) {
      return reply(400, { error: "Request body must include a positive integer manager_id (public FPL Team ID)." });
    }

    const existing = await checked<any>(
      getDb().from("managers").select("owner_user_id")
        .eq("fpl_manager_id", managerId).maybeSingle()
    );
    if (existing?.owner_user_id === identity.userId) {
      if (syncExisting) {
        const result = await syncManager(managerId, identity.userId);
        return reply(200, { ok: true, ...result, already_linked: true }, result.warnings.length ? "partial" : "success");
      }
      return reply(200, { ok: true, manager_id: managerId, already_linked: true });
    }
    if (existing?.owner_user_id) {
      return reply(409, { error: "This FPL team is already linked to another account." });
    }

    const result = await syncManager(managerId, identity.userId);
    return reply(200, { ok: true, ...result }, result.warnings.length ? "partial" : "success");
  } catch (error) {
    if (error instanceof ManagerOwnershipConflictError) {
      return reply(409, { error: error.message });
    }
    if (error instanceof SupabaseConfigurationError) {
      return reply(503, { error: error.message }, "not_configured");
    }
    if (error instanceof SupabaseAuthServiceError) {
      return reply(502, { error: error.message }, "auth_service_error");
    }
    const message = error instanceof Error ? error.message : "Manager request failed.";
    return reply(message.includes("FPL API HTTP 404") ? 404 : 502, { error: message });
  } finally {
    metric("fpl.managers.requests", 1, { outcome });
    metric("fpl.managers.duration_ms", performance.now() - startedAt);
  }
}
