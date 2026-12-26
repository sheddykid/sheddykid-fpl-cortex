import { checked, getDb } from "./db.js";

export type CommunityEvidence = {
  source: string;
  title: string;
  url: string;
  published_at: string | null;
  excerpt: string;
};

const DEFAULT_FEEDS = [
  "https://www.reddit.com/r/FantasyPL/.rss?limit=25",
  "https://www.reddit.com/r/FantasyPL/search.rss?q=FPL&restrict_sr=1&sort=new&limit=25"
];

const clean = (value: string) => value
  .replace(/<!\[CDATA\[|\]\]>/g, "")
  .replace(/<[^>]+>/g, " ")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\s+/g, " ").trim();

const tag = (block: string, name: string) => {
  const match = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return match ? clean(match[1]) : "";
};

const attr = (block: string, name: string) => {
  const match = new RegExp(`${name}=["']([^"']+)["']`, "i").exec(block);
  return match?.[1] ?? "";
};

function parseFeed(xml: string, source: string): CommunityEvidence[] {
  const blocks = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) ?? [];
  return blocks.map(block => {
    const linkTag = /<link\b[^>]*href=["'][^"']+["'][^>]*\/?\s*>/i.exec(block)?.[0] ?? "";
    return {
      source,
      title: tag(block, "title") || "Untitled community post",
      url: attr(linkTag, "href") || tag(block, "link"),
      published_at: tag(block, "published") || tag(block, "updated") || tag(block, "pubDate") || null,
      excerpt: (tag(block, "summary") || tag(block, "description") || "").slice(0, 500)
    };
  }).filter(item => item.url && item.title);
}

function sourceName(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "community feed"; }
}

export async function fetchCommunityEvidence(query?: string, limit = 10) {
  const feeds = (process.env.FPL_COMMUNITY_FEEDS ?? DEFAULT_FEEDS.join(","))
    .split(",").map(value => value.trim()).filter(Boolean).slice(0, 5);
  const terms = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const retrievedAt = new Date().toISOString();
  const evidence: CommunityEvidence[] = [];
  for (const feed of feeds) {
    try {
      const response = await fetch(feed, {
        headers: { "user-agent": "FPL-Cortex/1.0 community-evidence" },
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) continue;
      const xml = (await response.text()).slice(0, 800_000);
      const source = sourceName(feed);
      evidence.push(...parseFeed(xml, source));
    } catch {
      // A single unavailable public feed must not make the analyst unavailable.
    }
  }
  const filtered = evidence
    .filter(item => !terms.length || terms.every(term => `${item.title} ${item.excerpt}`.toLowerCase().includes(term)))
    .filter((item, index, all) => all.findIndex(other => other.url === item.url) === index)
    .sort((a, b) => String(b.published_at ?? "").localeCompare(String(a.published_at ?? "")))
    .slice(0, limit);

  if (filtered.length) {
    await checked(getDb().from("community_evidence").upsert(filtered.map(item => ({
      source: item.source,
      title: item.title,
      url: item.url,
      published_at: item.published_at,
      excerpt: item.excerpt,
      query: query ?? null,
      retrieved_at: retrievedAt
    })), { onConflict: "url" }));
  }
  return {
    query: query ?? null,
    retrieved_at: retrievedAt,
    evidence: filtered,
    method: "Public RSS evidence from configured FPL community feeds; this is a source-backed evidence list, not a statistically representative poll.",
    caveat: "Community posts are opinions and may be stale, speculative or incomplete. Check the linked source before acting."
  };
}
