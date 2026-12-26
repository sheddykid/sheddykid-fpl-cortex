import type { VercelRequest, VercelResponse } from "@vercel/node";
import { metric } from "@vercel/functions";
import { syncManager } from "../src/fpl/sync.js";

export const config = { maxDuration: 60 };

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
    const managerId = Number(process.env.FPL_MANAGER_ID);
    if (!cronSecret || authorization !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ error: "Unauthorized cron request." });
    }
    if (!Number.isSafeInteger(managerId) || managerId <= 0) {
      return res.status(503).json({ error: "FPL_MANAGER_ID is not configured." });
    }
    return run(managerId, res);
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
