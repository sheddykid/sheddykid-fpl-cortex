import type { VercelRequest, VercelResponse } from "../src/vercel-types.js";
import { metric } from "@vercel/functions";
import { getDb, checked } from "../src/fpl/db.js";
import { syncManager } from "../src/fpl/sync.js";

export const config = { maxDuration: 300 };

async function run(managerId: number, res: VercelResponse) {
  try {
    const result = await syncManager(managerId);
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    return res.status(502).json({
      ok: false,
      error: error instanceof Error ? error.message : "FPL sync failed."
    });
  }
}

async function runAllLinkedManagers(res: VercelResponse) {
  const managers = await checked<Array<{ fpl_manager_id: number }>>(
    getDb().from("managers").select("fpl_manager_id").not("owner_user_id", "is", null)
      .order("created_at", { ascending: true })
  );
  const results: Array<Record<string, unknown>> = [];
  for (const manager of managers) {
    try {
      results.push({ ok: true, ...(await syncManager(Number(manager.fpl_manager_id))) });
    } catch (error) {
      results.push({
        ok: false,
        manager_id: Number(manager.fpl_manager_id),
        error: error instanceof Error ? error.message : "FPL sync failed."
      });
    }
  }
  return res.status(200).json({
    ok: results.every(result => result.ok),
    managers_found: managers.length,
    managers_succeeded: results.filter(result => result.ok).length,
    managers_failed: results.filter(result => !result.ok).length,
    results
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const startedAt = performance.now();
  let outcome = "error";
  try {
    const response = await handleRequest(req, res);
    outcome = res.statusCode >= 400 ? "error" : "success";
    return response;
  } finally {
    metric("fpl.sync.requests", 1, { outcome });
    metric("fpl.sync.duration_ms", performance.now() - startedAt);
  }
}

async function handleRequest(req: VercelRequest, res: VercelResponse) {
  const authorization = req.headers.authorization;

  // Vercel Cron invokes this GET route with the configured CRON_SECRET.
  if (req.method === "GET") {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || authorization !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ error: "Unauthorized cron request." });
    }
    return runAllLinkedManagers(res);
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed. Use authenticated GET (cron) or POST (manual sync)." });
  }

  const secret = process.env.FPL_SYNC_SECRET;
  if (!secret) return res.status(503).json({ error: "FPL sync is not configured: FPL_SYNC_SECRET is missing." });
  if (authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "Unauthorized." });

  const managerId = Number(req.body?.manager_id);
  if (!Number.isSafeInteger(managerId) || managerId <= 0) {
    return res.status(400).json({ error: "Request body must include a positive integer manager_id (public FPL Team ID)." });
  }
  return run(managerId, res);
}
