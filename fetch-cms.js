import fs from "fs";
import path from "path";
import fetch from "node-fetch";

const apiUrl = "https://api.bocskaiallatorvos.hu/wp-json/wp/v2";
const OUT_PATH = "./dist/cms-cache.json";
// Ezt a fájlt commitold a repóba, ez lesz a tartalék, ha a WordPress nem elérhető
const FALLBACK_PATH = "./cms-cache.fallback.json";

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; BocskaiBuild/1.0)",
  Accept: "application/json",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, timeout: 30000 });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.warn(`⚠️ ${attempt}/${retries}. próbálkozás sikertelen: ${err.message} (${url})`);
      if (attempt === retries) throw err;
      await sleep(attempt * 2000);
    }
  }
}

// Lapozás: a WordPress REST API legfeljebb 100 elemet ad vissza egy lekérésben
async function fetchAllPages(baseUrl, perPage = 100) {
  const all = [];
  const sep = baseUrl.includes("?") ? "&" : "?";
  for (let page = 1; ; page++) {
    const items = await fetchJson(`${baseUrl}${sep}per_page=${perPage}&page=${page}`);
    if (!Array.isArray(items)) return items; // nem listát adó végpont
    all.push(...items);
    if (items.length < perPage) break;
    await sleep(300);
  }
  return all;
}

async function run() {
  console.log("➡️ Fetching data from WordPress…");

  try {
    const pages = await fetchAllPages(
      `${apiUrl}/pages?_fields=id,parent,menu_order,slug,title,content,meta,featured_media&orderby=menu_order&order=asc`
    );
    await sleep(300);
    const media = await fetchAllPages(
      `${apiUrl}/media?_fields=id,slug,guid,caption&orderby=id&order=asc`
    );
    await sleep(300);
    const posts = await fetchAllPages(
      `${apiUrl}/posts?_fields=meta,id,date_gmt,title,excerpt,content,slug,categories,tag_names,featured_image_url,menu_order&orderby=menu_order&order=asc`
    );
    await sleep(300);
    const partners = await fetchJson(`${apiUrl}/partners`);
    await sleep(300);
    const gallery = await fetchJson(`${apiUrl}/galleries`);

    const data = {
      pages,
      media,
      posts,
      partners,
      gallery,
      generatedAt: new Date().toISOString(),
    };

    fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
    fs.writeFileSync(OUT_PATH, JSON.stringify(data, null, 2), "utf8");
    // Sikeres letöltés után frissítjük a tartalékot is
    fs.writeFileSync(FALLBACK_PATH, JSON.stringify(data), "utf8");
    console.log("✅ CMS cache ready → cms-cache.json");
  } catch (err) {
    console.error(`❌ WordPress lekérés végleg sikertelen: ${err.message}`);

    if (fs.existsSync(FALLBACK_PATH)) {
      fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
      fs.copyFileSync(FALLBACK_PATH, OUT_PATH);
      console.warn("♻️ Tartalék cms-cache használata (elavult adatokkal)");
      return;
    }

    console.error("Nincs tartalék fájl, a build leáll.");
    process.exit(1);
  }
}

run();