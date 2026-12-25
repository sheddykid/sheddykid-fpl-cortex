import type { VercelRequest, VercelResponse } from "@vercel/node";
import { syncManager } from "../src/fpl/sync.js";

export const config = { maxDuration: 60 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const secret = process.env.FPL_SYNC_SECRET;
  if (!secret) return res.status(503).json({ error: "FPL sync is not configured: FPL_SYNC_SECRET is missing." });
  const authorization = req.headers.authorization;
  if (authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "Unauthorized." });

  const managerId = Number(req.body?.manager_id);
  if (!Number.isSafeInteger(managerId) || managerId <= 0) {
    return res.status(400).json({ error: "Request body must include a positive integer manager_id (public FPL Team ID)." });
  }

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
