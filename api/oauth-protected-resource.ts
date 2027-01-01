import { protectedResourceHandler } from "mcp-handler";

export default async function handler(req: any, res: any) {
  const origin = process.env.MCP_RESOURCE_URL
    ? new URL(process.env.MCP_RESOURCE_URL).origin
    : `${req.headers["x-forwarded-proto"] ?? "https"}://${req.headers["x-forwarded-host"] ?? req.headers.host}`;
  const supabaseUrl = process.env.SUPABASE_URL;
  if (!supabaseUrl) return res.status(503).json({ error: "SUPABASE_URL is not configured." });
  const request = new Request(`${origin}/.well-known/oauth-protected-resource`, {
    method: req.method ?? "GET",
    headers: { host: req.headers.host ?? "" }
  });
  const response = protectedResourceHandler({
    authServerUrls: [`${supabaseUrl.replace(/\/$/, "")}/auth/v1`],
    resourceUrl: process.env.MCP_RESOURCE_URL ?? `${origin}/api/mcp`
  })(request);
  res.status(response.status);
  response.headers.forEach((value, name) => res.setHeader(name, value));
  return res.send ? res.send(await response.text()) : res.json(await response.json());
}
