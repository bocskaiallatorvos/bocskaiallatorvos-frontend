import fs from "fs";
import fetch from "node-fetch";

const WP = "https://api.bocskaiallatorvos.hu/wp-json/wp/v2";
const BASE = "https://bocskaiallatorvos.hu";
const CACHE_PATH = "./dist/cms-cache.json";

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; BocskaiBuild/1.0)",
  Accept: "application/json",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(30000),
      });
      const contentType = res.headers.get("content-type") || "";
      const text = await res.text();

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}: ${text.slice(0, 200)}`);
      }
      if (!contentType.includes("application/json")) {
        throw new Error(`Nem JSON válasz (${contentType}): ${text.slice(0, 200)}`);
      }
      return JSON.parse(text);
    } catch (err) {
      console.warn(`⚠️ ${attempt}/${retries}. próbálkozás sikertelen: ${err.message} (${url})`);
      if (attempt === retries) throw err;
      await sleep(attempt * 2000);
    }
  }
}

async function fetchAll(endpoint, perPage = 100) {
  const all = [];
  for (let page = 1; ; page++) {
    const url = `${WP}/${endpoint}?per_page=${perPage}&page=${page}&_fields=slug,modified,modified_gmt,categories,meta`;
    const items = await fetchJson(url);
    all.push(...items);
    if (items.length < perPage) break;
    await sleep(300);
  }
  return all;
}

function mapCategoryToPath(post) {
  const cats = post.categories || [];
  if (cats.includes(3)) return `/szolgaltatasok/${post.slug}`;
  if (cats.includes(8)) return `/blog/${post.slug}`;
  return null;
}

function pageIncluded(page) {
  const sitemapFlag = page?.meta?.sitemap;
  return Array.isArray(sitemapFlag) && sitemapFlag.includes("igen");
}

function formatLastmod(item) {
  if (!item?.modified_gmt) return null;
  return new Date(`${item.modified_gmt}Z`).toISOString();
}

async function loadContent() {
  try {
    const pages = await fetchAll("pages");
    await sleep(300);
    const posts = await fetchAll("posts");
    return { pages, posts };
  } catch (err) {
    console.error(`❌ WordPress lekérés végleg sikertelen: ${err.message}`);

    if (fs.existsSync(CACHE_PATH)) {
      const cache = JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
      console.warn("♻️ Sitemap a cms-cache.json adataiból készül (lehet elavult)");
      return { pages: cache.pages || [], posts: cache.posts || [] };
    }

    console.error("Nincs cache fájl, a build leáll.");
    process.exit(1);
  }
}

async function run() {
  const { pages, posts } = await loadContent();

  const pageUrls = pages.filter(pageIncluded).map((p) => ({
    loc: `${BASE}/${p.slug}`,
    lastmod: formatLastmod(p),
  }));

  const postUrls = posts
    .map((p) => {
      const path = mapCategoryToPath(p);
      if (!path) return null;
      return { loc: `${BASE}${path}`, lastmod: formatLastmod(p) };
    })
    .filter(Boolean);

  const urls = [...pageUrls, ...postUrls];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `<url>
  <loc>${u.loc}</loc>${u.lastmod ? `\n  <lastmod>${u.lastmod}</lastmod>` : ""}
</url>`
  )
  .join("\n")}
</urlset>`;

  fs.writeFileSync("./dist/sitemap.xml", xml, "utf8");
  console.log("sitemap.xml ready");

  const robots = `User-agent: *
Allow: /
Sitemap: ${BASE}/sitemap.xml
`;

  fs.writeFileSync("./dist/robots.txt", robots, "utf8");
  console.log("robots.txt ready");
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});