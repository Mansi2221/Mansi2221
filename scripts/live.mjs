/**
 * Live panel for the profile README.
 *   node scripts/live.mjs          refresh stats, record new visitor deployments, redraw the panel
 *   node scripts/live.mjs close    thank visitors and close their issues (run after the commit)
 * A visitor "deploys" by opening an issue titled "fde deploy". Only their GitHub username and
 * the date are used; the issue text is never read or displayed.
 */
import { readFileSync, writeFileSync } from "node:fs";

const USER = "Mansi2221";
const REPO = `${USER}/${USER}`;
const FILE = "data/deployments.json";
const STATS = "data/stats.json";
const TOKEN = process.env.GITHUB_TOKEN;
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const SANS = "system-ui, -apple-system, 'Segoe UI', sans-serif";

async function api(path, method = "GET", body) {
  const res = await fetch(`https://api.github.com/${path}`, {
    method,
    headers: { Accept: "application/vnd.github+json", ...(TOKEN && { Authorization: `Bearer ${TOKEN}` }) },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path} returned ${res.status}`);
  return res.json();
}

// The Actions token only sees part of GitHub search, so public searches go without it.
// Shared runners can hit the anonymous rate limit, so wait and retry.
async function search(path) {
  for (const wait of [15, 45, 0]) {
    const res = await fetch(`https://api.github.com/search/${path}`, { headers: { Accept: "application/vnd.github+json" } });
    if (res.ok) {
      const data = await res.json();
      if (!data.incomplete_results) return data;
    }
    if (wait) await new Promise((r) => setTimeout(r, wait * 1000));
  }
  throw new Error(`search ${path} did not return a complete result`);
}

const load = () => JSON.parse(readFileSync(FILE, "utf8"));
const isDeploy = (i) => !i.pull_request && i.user?.type === "User" && i.title.trim().toLowerCase() === "fde deploy";
const openDeploys = async () => (await api(`repos/${REPO}/issues?state=open&sort=created&direction=asc&per_page=100`)).filter(isDeploy);
const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function draw(stats, log, dark) {
  const c = dark
    ? { bg: "#0d1117", box: "#151b23", bd: "#30363d", tx: "#e6edf3", mu: "#9198a1", bl: "#58a6ff", gr: "#3fb950" }
    : { bg: "#ffffff", box: "#f6f8fa", bd: "#d0d7de", tx: "#1f2328", mu: "#57606a", bl: "#0969da", gr: "#1a7f37" };
  const stat = stats.map(([label, value], i) => `
<text x="64" y="${118 + i * 72}" font-family="${MONO}" font-size="15" fill="${c.mu}">${esc(label)}</text>
<text x="64" y="${148 + i * 72}" font-family="${SANS}" font-size="25" font-weight="700" fill="${c.tx}">${esc(value)}</text>`).join("");
  const rows = log.length
    ? log.slice(0, 5).map((d, i) => `
<circle cx="640" cy="${117 + i * 41}" r="5" fill="${c.gr}"/>
<text x="658" y="${123 + i * 41}" font-family="${MONO}" font-size="18" fill="${c.bl}">@${esc(cut(d.login, 24))}</text>
<text x="1136" y="${123 + i * 41}" text-anchor="end" font-family="${MONO}" font-size="15" fill="${c.mu}">${day(d.at)}</text>`).join("")
    : `
<text x="640" y="150" font-family="${SANS}" font-size="25" font-weight="700" fill="${c.tx}">No deployments yet.</text>
<text x="640" y="184" font-family="${SANS}" font-size="18" fill="${c.mu}">Press the button below to be the first.</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 340" width="1200" height="340" role="img">
<title>Live GitHub activity and recent visitor deployments</title>
<style>.b{animation:b 1.8s ease-in-out infinite}@keyframes b{50%{opacity:.25}}@media (prefers-reduced-motion:reduce){.b{animation:none}}</style>
<rect width="1200" height="340" fill="${c.bg}"/>
<rect x="40" y="20" width="548" height="300" rx="9" fill="${c.box}" stroke="${c.bd}" stroke-width="1.5"/>
<rect x="612" y="20" width="548" height="300" rx="9" fill="${c.box}" stroke="${c.bd}" stroke-width="1.5"/>
<circle class="b" cx="70" cy="56" r="6" fill="${c.gr}"/>
<text x="86" y="62" font-family="${MONO}" font-size="16" font-weight="700" letter-spacing="1" fill="${c.gr}">LIVE FROM GITHUB</text>
<text x="640" y="62" font-family="${MONO}" font-size="16" font-weight="700" letter-spacing="1" fill="${c.bl}">VISITOR DEPLOYMENTS</text>
<text x="1136" y="62" text-anchor="end" font-family="${MONO}" font-size="15" fill="${c.mu}">${log.length} total</text>${stat}${rows}
</svg>
`;
}

async function fetchStats() {
  const repos = (await search(`repositories?q=user:${USER}&sort=updated&per_page=100`)).items
    .filter((r) => !r.fork && r.name !== USER)
    .sort((a, b) => b.pushed_at.localeCompare(a.pushed_at));
  if (!repos.length) throw new Error("no repositories returned");
  const open = await search(`issues?q=author:${USER}+is:pr+is:open+-user:${USER}&per_page=100`);
  const projects = new Set(open.items.map((i) => i.repository_url)).size;
  return [
    ["last shipped to", cut(repos[0].name, 34)],
    ["on", day(repos[0].pushed_at)],
    ["open source PRs in review", `${open.total_count} across ${projects} projects`],
  ];
}

async function update() {
  let stats;
  try {
    stats = await fetchStats();
    writeFileSync(STATS, `${JSON.stringify(stats, null, 2)}\n`);
  } catch (err) {
    console.warn(`Keeping the previous stats: ${err.message}`);
    stats = JSON.parse(readFileSync(STATS, "utf8"));
  }

  const log = load();
  if (TOKEN) {
    for (const i of await openDeploys()) {
      if (!log.some((d) => d.login === i.user.login)) log.unshift({ login: i.user.login, at: i.created_at });
    }
    writeFileSync(FILE, `${JSON.stringify(log, null, 2)}\n`);
  }
  writeFileSync("assets/live-light.svg", draw(stats, log, false));
  writeFileSync("assets/live-dark.svg", draw(stats, log, true));
  console.log(stats, `${log.length} deployments`);
}

async function close() {
  const known = new Set(load().map((d) => d.login));
  for (const i of await openDeploys()) {
    if (!known.has(i.user.login)) continue;
    await api(`repos/${REPO}/issues/${i.number}/comments`, "POST", {
      body: `Deployed. You are on the board at https://github.com/${USER} (it can take a few minutes to show). Thanks for stopping by!`,
    });
    await api(`repos/${REPO}/issues/${i.number}`, "PATCH", { state: "closed" });
  }
}

await (process.argv[2] === "close" ? close() : update());
