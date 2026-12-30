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


export type JournalistNewsItem = {
  id: string;
  author: "Fabrizio Romano" | "David Ornstein" | "Ben Jacobs";
  handle: "@FabrizioRomano" | "@David_Ornstein" | "@JacobsBen";
  source: "X";
  title: string;
  excerpt: string;
  url: string;
  published_at: string | null;
  classification: "reported";
};

const ALLOWLISTED_JOURNALISTS = [
  { author: "Fabrizio Romano", handle: "@FabrizioRomano", username: "FabrizioRomano" },
  { author: "David Ornstein", handle: "@David_Ornstein", username: "David_Ornstein" },
  { author: "Ben Jacobs", handle: "@JacobsBen", username: "JacobsBen" }
] as const;

export async function fetchJournalistNews(limit = 8, playerNames: string[] = []): Promise<JournalistNewsItem[]> {
  const relevanceTerms = [
    "injury", "injured", "fitness", "unavailable", "return", "returns", "doubtful",
    "suspension", "suspended", "transfer", "signing", "signed", "loan", "minutes",
    "starting", "lineup", "line-up", "press conference", "hamstring", "knock",
    "manager", "premier league", "club", "medical", "deal", "agreed", "out for"
  ];
  const names = playerNames.map(name => name.trim().toLowerCase()).filter(name => name.length >= 4);
  // rsshub.app is not dependable as a production source. Try other publicly
  // listed RSSHub instances in parallel and use the first one that returns
  // valid, allowlisted X status links for each journalist.
  const instances = [
    "https://rsshub.rssforever.com",
    "https://rsshub.pseudoyu.com",
    "https://hub.slarker.me",
    "https://rsshub.app"
  ];
  const feeds = await Promise.all(ALLOWLISTED_JOURNALISTS.map(async journalist => {
    const attempts = await Promise.all(instances.map(async instance => {
      const feed = instance + "/twitter/user/" + journalist.username + "/readable=1&includeRts=0";
      try {
        const response = await fetch(feed, {
          headers: { "user-agent": "FPL-Cortex/1.0 journalist-news", "accept": "application/rss+xml, application/atom+xml, application/xml, text/xml" },
          signal: AbortSignal.timeout(7000)
        });
        if (!response.ok) {
          console.warn("FPL journalist feed returned HTTP " + response.status, journalist.username, instance);
          return [];
        }
        const xml = (await response.text()).slice(0, 500_000);
        const blocks = xml.match(/<(?:item|entry)\\b[\\s\\S]*?<\\/(?:item|entry)>/gi) ?? [];
        return blocks.map(block => {
          const linkTag = /<link\\b[^>]*href=["'][^"']+["'][^>]*\\/?\\s*>/i.exec(block)?.[0] ?? "";
          const url = attr(linkTag, "href") || tag(block, "link");
          const title = tag(block, "title") || tag(block, "description") || journalist.author + " update";
          const excerpt = (tag(block, "description") || tag(block, "summary") || title)
            .replace(/https?:\\/\\/[^\\s]+/g, "").slice(0, 420);
          const published = tag(block, "pubDate") || tag(block, "published") || tag(block, "updated") || null;
          // Only direct status links from the exact allowlisted account are accepted.
          const safeLink = new RegExp("^https?:\\/\\/(?:www\\.)?(?:x|twitter)\\.com\\/" + journalist.username + "\\/status\\/\\d+", "i");
          if (!safeLink.test(url)) return null;
          const id = url.match(/status\\/(\\d+)/i)?.[1];
          if (!id) return null;
          const text = (title + " " + excerpt).toLowerCase();
          if (names.length && !names.some(name => text.includes(name)) && !relevanceTerms.some(term => text.includes(term))) return null;
          return {
            id: "x-" + journalist.username.toLowerCase() + "-" + id,
            author: journalist.author,
            handle: journalist.handle,
            source: "X" as const,
            title: title.slice(0, 220),
            excerpt,
            url,
            published_at: published,
            classification: "reported" as const
          };
        }).filter((item): item is JournalistNewsItem => item !== null);
      } catch (error) {
        console.warn("FPL journalist feed request failed", journalist.username, instance,
          error instanceof Error ? error.message : "Unknown feed error");
        return [];
      }
    }));
    const firstWorkingFeed = attempts.find(items => items.length > 0);
    if (!firstWorkingFeed) console.warn("No RSSHub instance returned usable posts for", journalist.username);
    return firstWorkingFeed ?? [];
  }));
  return feeds.flat()
    .filter((item, index, all) => all.findIndex(other => other.id === item.id) === index)
    .sort((a, b) => String(b.published_at ?? "").localeCompare(String(a.published_at ?? "")))
    .slice(0, limit);
}
