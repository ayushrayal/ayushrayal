#!/usr/bin/env node
/**
 * Monochrome GitHub stats for the ayushrayal profile README.
 *
 *   node scripts/stats/profile-stats.mjs            fetch live data from GitHub, then render
 *   node scripts/stats/profile-stats.mjs --render   render from assets/stats/data.json only
 *
 * Writes assets/stats/{data.json, stats.svg, languages.svg, streak.svg, activity.svg}.
 * Every number comes from GitHub (REST, GraphQL, or the public contribution calendar). Nothing is hard-coded.
 * No dependencies: Node 18+ only.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const OUT = path.join(ROOT, "assets/stats");
const USER = process.env.STATS_USER || "ayushrayal";
const TZ = process.env.STATS_TZ || "Asia/Kolkata";
const TOKEN = process.env.STATS_TOKEN || process.env.GITHUB_TOKEN || "";
const FONTS = JSON.parse(fs.readFileSync(path.join(HERE, "fonts.json"), "utf8"));

// ---------- palette ----------
const C = {
  bg: "#080808", card: "#141414", surface: "#191919", border: "#303030", hair: "#232323",
  text: "#F5F5F5", text2: "#A3A3A3", muted: "#737373", hi: "#D4D4D4", hi2: "#8A8A8A",
};
const SHADES = ["#F5F5F5", "#D4D4D4", "#A3A3A3", "#8A8A8A", "#5C5C5C", "#3D3D3D"];

// ---------- fetch ----------
const H = { Accept: "application/vnd.github+json", "User-Agent": "profile-stats", ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) };
async function rest(p) {
  const r = await fetch(`https://api.github.com${p}`, { headers: H });
  if (!r.ok) throw new Error(`${p} → ${r.status}`);
  return r.json();
}
async function graphql(query, variables) {
  const r = await fetch("https://api.github.com/graphql", { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ query, variables }) });
  const j = await r.json();
  if (!r.ok || j.errors) throw new Error(`graphql → ${r.status} ${JSON.stringify(j.errors || "")}`);
  return j.data;
}
function todayIn(tz) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
async function calendarYearGraphQL(year) {
  const q = `query($login:String!,$from:DateTime!,$to:DateTime!){user(login:$login){contributionsCollection(from:$from,to:$to){contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}`;
  const d = await graphql(q, { login: USER, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` });
  const out = {};
  for (const w of d.user.contributionsCollection.contributionCalendar.weeks) for (const day of w.contributionDays) out[day.date] = day.contributionCount;
  return out;
}
async function calendarYearHTML(year) {
  // Public calendar markup: <td data-date=… id=X> + <tool-tip for=X>N contributions on …</tool-tip>
  const html = await (await fetch(`https://github.com/users/${USER}/contributions?from=${year}-01-01&to=${year}-12-31`, { headers: { "User-Agent": "profile-stats" } })).text();
  const ids = {}; const out = {};
  for (const m of html.matchAll(/<td[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*id="([^"]+)"/g)) ids[m[2]] = m[1];
  for (const m of html.matchAll(/<td[^>]*id="([^"]+)"[^>]*data-date="(\d{4}-\d{2}-\d{2})"/g)) ids[m[1]] = m[2];
  for (const m of html.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>\s*(No|\d+) contributions?/g)) if (ids[m[1]]) out[ids[m[1]]] = m[2] === "No" ? 0 : +m[2];
  if (!Object.keys(out).length) throw new Error("calendar HTML parse returned nothing");
  return out;
}
async function fetchAll() {
  const user = await rest(`/users/${USER}`);
  const repos = [];
  for (let page = 1; ; page++) {
    const batch = await rest(`/users/${USER}/repos?per_page=100&type=owner&page=${page}`);
    repos.push(...batch); if (batch.length < 100) break;
  }
  const own = repos.filter((r) => !r.fork);
  const langCount = {};
  for (const r of own) if (r.language) langCount[r.language] = (langCount[r.language] || 0) + 1;
  const search = async (q) => (await rest(`/search/${q}&per_page=1`)).total_count;
  const commits = await search(`commits?q=author:${USER}`);
  const prs = await search(`issues?q=author:${USER}+type:pr`);
  const issues = await search(`issues?q=author:${USER}+type:issue`);

  const created = user.created_at.slice(0, 10);
  const today = todayIn(TZ);
  const days = {};
  for (let y = +created.slice(0, 4); y <= +today.slice(0, 4); y++) {
    let cal;
    try { cal = await calendarYearGraphQL(y); } catch (e) { console.warn(`GraphQL calendar ${y} failed (${e.message}); using public calendar`); cal = await calendarYearHTML(y); }
    for (const [d, n] of Object.entries(cal)) if (n > 0 && d <= today) days[d] = n;
  }
  return {
    login: user.login, created, followers: user.followers, publicRepos: user.public_repos,
    stars: own.reduce((s, r) => s + r.stargazers_count, 0), commits, prs, issues,
    languages: Object.entries(langCount).sort((a, b) => b[1] - a[1]),
    days, today, source: `GitHub API + contribution calendar, ${new Date().toISOString()}`,
  };
}

// ---------- maths ----------
const D = (s) => new Date(`${s}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (s, year = false) => { const d = D(s); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}${year ? `, ${d.getUTCFullYear()}` : ""}`; };
const num = (n) => n.toLocaleString("en-US");

function streaks(data) {
  const { days, today } = data;
  const first = Object.keys(days).sort()[0] || today;
  let longest = { n: 0, start: null, end: null }, run = { n: 0, start: null };
  for (let d = first; d <= today; d = addDays(d, 1)) {
    if (days[d]) { run = run.n ? { n: run.n + 1, start: run.start } : { n: 1, start: d }; if (run.n > longest.n) longest = { n: run.n, start: run.start, end: d }; }
    else run = { n: 0, start: null };
  }
  let end = days[today] ? today : addDays(today, -1); // today with no activity yet doesn't break the streak
  let cur = { n: 0, start: null, end: null };
  for (let d = end; days[d]; d = addDays(d, -1)) cur = { n: cur.n + 1, start: d, end };
  const total = Object.values(days).reduce((a, b) => a + b, 0);
  return { total, first, current: cur, longest, active: Object.values(days).filter((n) => n > 0).length };
}

// ---------- svg helpers ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function shell(w, h, title, desc, body, fonts = ["serif", "mono"]) {
  const ff = { serif: "PSerif", mono: "PMono", sans: "PSans" };
  const faces = fonts.map((f) => `@font-face{font-family:${ff[f]};src:url(data:font/woff;base64,${FONTS[f]}) format('woff')}`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t d">
<title id="t">${esc(title)}</title><desc id="d">${esc(desc)}</desc>
<style>${faces}
.serif{font-family:PSerif,Georgia,'Times New Roman',serif}
.big{font-family:PSans,'Segoe UI',Helvetica,Arial,sans-serif;letter-spacing:-.02em}
.mono{font-family:PMono,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.14em;text-transform:uppercase}
</style>
<defs><filter id="g" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter></defs>
<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="6" fill="${C.card}" stroke="${C.border}"/>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="6" filter="url(#g)" opacity=".035"/>
${body}
</svg>`;
}
function header(x, y, kicker, title, right = "") {
  return `<text x="${x}" y="${y}" class="mono" font-size="10.5" fill="${C.muted}">${esc(kicker)}</text>
<text x="${x}" y="${y + 32}" class="serif" font-size="30" fill="${C.text}">${esc(title)}</text>
${right ? `<text x="${right.x}" y="${y}" class="mono" font-size="10.5" fill="${C.muted}" text-anchor="end">${esc(right.t)}</text>` : ""}`;
}

// ---------- cards ----------
function statsCard(d, s) {
  const W = 480, Hh = 250;
  const rows = [["Commits", d.commits], ["Pull requests", d.prs], ["Issues", d.issues], ["Public repositories", d.publicRepos], ["Stars earned", d.stars], ["Followers", d.followers]];
  let body = header(28, 34, "GitHub · @" + d.login, "Statistics");
  rows.forEach(([k, v], i) => {
    const y = 104 + i * 23;
    body += `<text x="28" y="${y}" font-family="PSans,'Segoe UI',Helvetica,Arial,sans-serif" font-size="13" fill="${C.text2}">${esc(k)}</text>
<text x="262" y="${y}" font-family="PMono,ui-monospace,Menlo,monospace" font-size="13" fill="${C.text}" text-anchor="end">${num(v)}</text>
<line x1="28" y1="${y + 8}" x2="262" y2="${y + 8}" stroke="${C.hair}"/>`;
  });
  body += `<line x1="300" y1="70" x2="300" y2="${Hh - 28}" stroke="${C.hair}"/>
<text x="${(300 + W) / 2}" y="142" class="big" font-size="56" fill="${C.text}" text-anchor="middle">${num(s.active)}</text>
<text x="${(300 + W) / 2}" y="170" class="mono" font-size="10" fill="${C.text2}" text-anchor="middle">Active days</text>
<text x="${(300 + W) / 2}" y="188" class="mono" font-size="9.5" fill="${C.muted}" text-anchor="middle">Since ${esc(fmt(s.first, true))}</text>`;
  return shell(W, Hh, `GitHub statistics for ${d.login}`, `${d.commits} commits, ${d.prs} pull requests, ${d.issues} issues, ${d.publicRepos} public repositories, ${d.stars} stars, ${d.followers} followers, ${s.active} active days.`, body, ["serif", "mono", "sans"]);
}

function languagesCard(d) {
  const W = 480, Hh = 250;
  const langs = d.languages.slice(0, 6);
  const total = d.languages.reduce((a, [, n]) => a + n, 0);
  let body = header(28, 34, `Primary language · ${total} repositories`, "Top Languages");
  // segmented bar
  const x0 = 28, bw = W - 56, y = 92, gap = 3;
  let x = x0; const usable = bw - gap * (langs.length - 1);
  const shown = langs.reduce((a, [, n]) => a + n, 0);
  langs.forEach(([name, n], i) => {
    const w = Math.max(3, (n / shown) * usable);
    body += `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="10" rx="1.5" fill="${SHADES[i]}"/>`;
    x += w + gap;
  });
  // legend: two columns
  langs.forEach(([name, n], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const lx = 28 + col * 222, ly = 138 + row * 34;
    const pct = ((n / total) * 100).toFixed(1);
    body += `<rect x="${lx}" y="${ly - 9}" width="9" height="9" rx="1.5" fill="${SHADES[i]}"/>
<text x="${lx + 18}" y="${ly}" font-family="PSans,'Segoe UI',Helvetica,Arial,sans-serif" font-size="13.5" fill="${C.text}">${esc(name)}</text>
<text x="${lx + 196}" y="${ly}" font-family="PMono,ui-monospace,Menlo,monospace" font-size="12" fill="${C.text2}" text-anchor="end">${pct}%</text>
<line x1="${lx}" y1="${ly + 11}" x2="${lx + 196}" y2="${ly + 11}" stroke="${C.hair}"/>`;
  });
  return shell(W, Hh, `Top languages for ${d.login}`, langs.map(([l, n]) => `${l}: ${n} of ${total} repositories`).join("; "), body, ["serif", "mono", "sans"]);
}

function streakCard(d, s) {
  const W = 980, Hh = 210, col = W / 3;
  const range = (r) => (r.n ? (r.start === r.end ? fmt(r.start) : `${fmt(r.start)} – ${fmt(r.end)}`) : "—");
  const cx = col * 1.5, cy = 92, R = 44;
  const frac = s.longest.n ? Math.min(1, s.current.n / s.longest.n) : 0;
  const a1 = -Math.PI / 2, a2 = a1 + Math.max(0.0001, frac) * 2 * Math.PI * 0.9999;
  const p = (a) => `${(cx + R * Math.cos(a)).toFixed(2)},${(cy + R * Math.sin(a)).toFixed(2)}`;
  const arc = frac > 0 ? `<path d="M${p(a1)} A${R},${R} 0 ${frac > 0.5 ? 1 : 0} 1 ${p(a2)}" fill="none" stroke="${C.hi}" stroke-width="3" stroke-linecap="round"/>` : "";
  let body = `<line x1="${col}" y1="34" x2="${col}" y2="${Hh - 34}" stroke="${C.hair}"/><line x1="${col * 2}" y1="34" x2="${col * 2}" y2="${Hh - 34}" stroke="${C.hair}"/>
<text x="${col / 2}" y="98" class="big" font-size="50" fill="${C.text}" text-anchor="middle">${num(s.total)}</text>
<text x="${col / 2}" y="134" class="mono" font-size="11" fill="${C.text2}" text-anchor="middle">Total contributions</text>
<text x="${col / 2}" y="156" class="mono" font-size="10" fill="${C.muted}" text-anchor="middle">${esc(fmt(s.first, true))} – Present</text>
<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${C.border}" stroke-width="3"/>${arc}
<circle cx="${cx}" cy="${cy}" r="${R + 9}" fill="none" stroke="${C.hair}" stroke-dasharray="2 5"/>
<text x="${cx}" y="${cy + 15}" class="big" font-size="38" fill="${C.text}" text-anchor="middle">${s.current.n}</text>
<text x="${cx}" y="168" class="mono" font-size="11" fill="${C.text}" text-anchor="middle">Current streak</text>
<text x="${cx}" y="188" class="mono" font-size="10" fill="${C.muted}" text-anchor="middle">${esc(range(s.current))}</text>
<text x="${col * 2.5}" y="98" class="big" font-size="50" fill="${C.text}" text-anchor="middle">${s.longest.n}</text>
<text x="${col * 2.5}" y="134" class="mono" font-size="11" fill="${C.text2}" text-anchor="middle">Longest streak · days</text>
<text x="${col * 2.5}" y="156" class="mono" font-size="10" fill="${C.muted}" text-anchor="middle">${esc(range(s.longest))}</text>`;
  return shell(W, Hh, `Contribution streak for ${d.login}`, `${s.total} total contributions since ${fmt(s.first, true)}. Current streak ${s.current.n} days. Longest streak ${s.longest.n} days.`, body, ["serif", "mono", "sans"]);
}

function activityCard(d) {
  const W = 980, Hh = 300;
  // 52 weekly buckets ending with the week that contains today (weeks start Sunday)
  const t = D(d.today); const endSun = new Date(t); endSun.setUTCDate(t.getUTCDate() - t.getUTCDay());
  const weeks = [];
  for (let i = 51; i >= 0; i--) {
    const s = new Date(endSun); s.setUTCDate(endSun.getUTCDate() - 7 * i);
    let n = 0; for (let k = 0; k < 7; k++) { const x = new Date(s); x.setUTCDate(s.getUTCDate() + k); const key = iso(x); if (key <= d.today) n += d.days[key] || 0; }
    weeks.push({ start: iso(s), n });
  }
  const yearTotal = weeks.reduce((a, w) => a + w.n, 0);
  const max = Math.max(...weeks.map((w) => w.n), 1);
  const step = [1, 2, 5, 10, 15, 20, 25, 50, 100, 200, 500].find((v) => v * 4 >= max) || Math.ceil(max / 4);
  const nice = step * 4;
  const L = 64, R = W - 32, T = 96, B = Hh - 46;
  const X = (i) => L + (i * (R - L)) / (weeks.length - 1);
  const Y = (v) => B - (v / nice) * (B - T);
  let body = header(32, 36, `Last 52 weeks · ${num(yearTotal)} contributions`, "Contribution Activity", { x: W - 32, t: "Weekly total" });
  for (let k = 0; k <= 4; k++) {
    const v = (nice / 4) * k, y = Y(v);
    body += `<line x1="${L}" y1="${y.toFixed(1)}" x2="${R}" y2="${y.toFixed(1)}" stroke="${k ? C.hair : C.border}"/>
<text x="${L - 12}" y="${(y + 3.5).toFixed(1)}" font-family="PMono,ui-monospace,Menlo,monospace" font-size="10" fill="${C.muted}" text-anchor="end">${Math.round(v)}</text>`;
  }
  let lastM = -1;
  weeks.forEach((w, i) => {
    const m = D(w.start).getUTCMonth();
    if (m !== lastM && i > 0) {
      body += `<line x1="${X(i).toFixed(1)}" y1="${T}" x2="${X(i).toFixed(1)}" y2="${B}" stroke="${C.hair}" stroke-dasharray="2 4"/>
<text x="${X(i).toFixed(1)}" y="${B + 22}" class="mono" font-size="9.5" fill="${C.muted}" text-anchor="middle">${MON[m]}</text>`;
    }
    lastM = m;
  });
  const pts = weeks.map((w, i) => `${X(i).toFixed(1)},${Y(w.n).toFixed(1)}`);
  body += `<defs><linearGradient id="af" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.hi}" stop-opacity=".22"/><stop offset="1" stop-color="${C.hi}" stop-opacity="0"/></linearGradient></defs>
<path d="M${X(0)},${B} L${pts.join(" L")} L${X(weeks.length - 1)},${B} Z" fill="url(#af)"/>
<polyline points="${pts.join(" ")}" fill="none" stroke="${C.hi}" stroke-width="1.8" stroke-linejoin="round"/>`;
  const peak = weeks.reduce((a, w, i) => (w.n > weeks[a].n ? i : a), 0);
  weeks.forEach((w, i) => { if (w.n > 0) body += `<circle cx="${X(i).toFixed(1)}" cy="${Y(w.n).toFixed(1)}" r="${i === peak ? 4 : 2}" fill="${i === peak ? C.text : C.card}" stroke="${i === peak ? C.text : C.hi2}" stroke-width="1.2"/>`; });
  body += `<text x="${X(peak).toFixed(1)}" y="${(Y(weeks[peak].n) - 12).toFixed(1)}" class="mono" font-size="9.5" fill="${C.text2}" text-anchor="middle">Peak ${weeks[peak].n}</text>`;
  return shell(W, Hh, `Contribution activity for ${d.login}`, `Weekly contributions over the last 52 weeks: ${yearTotal} in total, peak week ${weeks[peak].n}.`, body, ["serif", "mono"]);
}

// ---------- main ----------
const renderOnly = process.argv.includes("--render");
fs.mkdirSync(OUT, { recursive: true });
let data;
if (renderOnly) data = JSON.parse(fs.readFileSync(path.join(OUT, "data.json"), "utf8"));
else { data = await fetchAll(); fs.writeFileSync(path.join(OUT, "data.json"), JSON.stringify(data, null, 1) + "\n"); }
const s = streaks(data);
fs.writeFileSync(path.join(OUT, "stats.svg"), statsCard(data, s));
fs.writeFileSync(path.join(OUT, "languages.svg"), languagesCard(data));
fs.writeFileSync(path.join(OUT, "streak.svg"), streakCard(data, s));
fs.writeFileSync(path.join(OUT, "activity.svg"), activityCard(data));
console.log(`rendered: ${s.total} contributions, current streak ${s.current.n}, longest ${s.longest.n}, today ${data.today}`);
