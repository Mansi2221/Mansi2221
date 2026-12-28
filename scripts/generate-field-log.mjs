/**
 * Generates the Field Log SVG from real GitHub PR data.
 * Uses public search without a token: the Actions token only sees part of the results.
 * Run: node scripts/generate-field-log.mjs
 */

const USERNAME = "Mansi2221";
const REPOS_TO_SCAN = [
  "vllm-project/vllm", "run-llama/llama_index", "stanfordnlp/dspy",
  "crewAIInc/crewAI", "langchain-ai/langchain", "qdrant/qdrant-client",
  "567-labs/instructor", "BerriAI/litellm", "guardrails-ai/guardrails",
  "anthropics/anthropic-cookbook", "huggingface/transformers",
  "huggingface/smolagents", "huggingface/datasets", "huggingface/accelerate",
  "browser-use/browser-use", "pydantic/pydantic", "agno-agi/agno",
  "AI4Finance-Foundation/FinRL",
];

async function fetchPRs() {
  const headers = {
    Accept: "application/vnd.github+json",
  };

  const prs = [];

  // Use search API — works across all repos in one call
  const queries = [
    `author:${USERNAME}+type:pr+is:open`,
    `author:${USERNAME}+type:pr+is:merged+sort:updated`,
    `author:${USERNAME}+type:pr+is:unmerged+is:closed+sort:updated`,
  ];

  for (const q of queries) {
      let data;
      for (const wait of [15, 45, 0]) {
        const res = await fetch(
          `https://api.github.com/search/issues?q=${q}&sort=updated&order=desc&per_page=15`,
          { headers }
        );
        if (res.ok) {
          const body = await res.json();
          if (!body.incomplete_results) { data = body; break; }
        }
        if (wait) await new Promise((r) => setTimeout(r, wait * 1000));
      }
      if (!data) throw new Error("search did not return a complete result");

      for (const item of data.items || []) {
        const repoUrl = item.repository_url || "";
        const repoParts = repoUrl.split("/").slice(-2);
        const org = repoParts[0];
        const repo = repoParts[1];

        // Skip own repos — only show external OSS contributions
        if (org === USERNAME) continue;

        // Determine state: search API doesn't have merged_at directly
        let state = item.state; // "open" or "closed"
        if (item.pull_request?.merged_at) {
          state = "merged";
        } else if (state === "closed" && q.includes("is:merged")) {
          state = "merged";
        }

        prs.push({
          repo,
          org,
          number: item.number,
          title: item.title.slice(0, 55),
          state,
          updated: (item.updated_at || item.created_at).slice(0, 10),
          url: item.html_url,
        });
      }
  }

  // Deduplicate by number+repo
  const seen = new Set();
  const unique = prs.filter(pr => {
    const key = `${pr.org}/${pr.repo}#${pr.number}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  unique.sort((a, b) => b.updated.localeCompare(a.updated));
  return unique.slice(0, 12);
}

function stateColor(state, dark) {
  if (state === "merged") return dark ? "#a371f7" : "#8250df";
  if (state === "open") return dark ? "#3fb950" : "#1a7f37";
  return dark ? "#8b949e" : "#57606a";
}

function stateLabel(state) {
  if (state === "merged") return "MERGED";
  if (state === "open") return "OPEN";
  return "CLOSED";
}

function generateSVG(prs, dark) {
  const bg = dark ? "#0d1117" : "#ffffff";
  const gridColor = dark ? "#1b1f27" : "#e1e4e8";
  const borderColor = dark ? "#21262d" : "#d0d7de";
  const textPrimary = dark ? "#e6edf3" : "#1f2328";
  const textSecondary = dark ? "#8b949e" : "#57606a";
  const textMuted = dark ? "#9198a1" : "#8b949e";
  const signalColor = dark ? "#58a6ff" : "#0969da";
  const rowBg = dark ? "#0d1117" : "#f6f8fa";

  const rowHeight = 42;
  const headerHeight = 68;
  const totalHeight = headerHeight + prs.length * rowHeight + 30;

  const gridLines = [];
  for (let x = 0; x <= 1200; x += 40) {
    gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${totalHeight}" stroke="${gridColor}" stroke-width="0.5"/>`);
  }
  for (let y = 0; y <= totalHeight; y += 40) {
    gridLines.push(`<line x1="0" y1="${y}" x2="1200" y2="${y}" stroke="${gridColor}" stroke-width="0.5"/>`);
  }

  const rows = prs.map((pr, i) => {
    const y = headerHeight + i * rowHeight;
    const sc = stateColor(pr.state, dark);
    const sl = stateLabel(pr.state);

    return `
    <g>
      <rect x="40" y="${y}" width="1120" height="${rowHeight - 2}" rx="4" fill="${rowBg}" stroke="${borderColor}" stroke-width="0.5"/>
      <circle cx="62" cy="${y + rowHeight / 2}" r="4" fill="${sc}"/>
      <text x="80" y="${y + rowHeight / 2 + 4}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="14" fill="${textMuted}" letter-spacing="0.5">${sl}</text>
      <text x="160" y="${y + rowHeight / 2 + 4}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="15" fill="${signalColor}">${pr.repo}</text>
      <text x="350" y="${y + rowHeight / 2 + 4}" font-family="system-ui, sans-serif" font-size="16" fill="${textPrimary}">${escapeXml(pr.title)}</text>
      <text x="930" y="${y + rowHeight / 2 + 4}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="14" fill="${textMuted}">#${pr.number}</text>
      <text x="1040" y="${y + rowHeight / 2 + 4}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="14" fill="${textMuted}">${pr.updated}</text>
    </g>`;
  }).join("\n");

  const countMerged = prs.filter(p => p.state === "merged").length;
  const countOpen = prs.filter(p => p.state === "open").length;
  const countClosed = prs.filter(p => p.state === "closed").length;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 ${totalHeight}" width="1200" height="${totalHeight}">
<defs><style>

@keyframes pulseGlow { 0%,100% { opacity: 0.3; } 50% { opacity: 0.7; } }
@media (prefers-reduced-motion: reduce) {
  * { animation: none !important; }
}
</style></defs>
<rect width="1200" height="${totalHeight}" fill="${bg}"/>
<g opacity="0.4">${gridLines.join("")}</g>

<!-- Header -->
<text x="50" y="28" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="15" fill="${textMuted}" letter-spacing="2">FIELD LOG</text>
<line x1="190" y1="22" x2="1150" y2="22" stroke="${borderColor}" stroke-width="0.5"/>
<text x="50" y="48" font-family="system-ui, sans-serif" font-size="17" fill="${textSecondary}">Latest ${prs.length} open source PRs, updated daily</text>

<!-- Counters -->
<g transform="translate(790, 44)">
  <circle cx="0" cy="0" r="4" fill="${stateColor("merged", dark)}"/>
  <text x="10" y="4" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="14" fill="${textSecondary}">${countMerged} merged</text>
  <circle cx="120" cy="0" r="4" fill="${stateColor("open", dark)}"/>
  <text x="130" y="4" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="14" fill="${textSecondary}">${countOpen} open</text>
  <circle cx="220" cy="0" r="4" fill="${stateColor("closed", dark)}"/>
  <text x="230" y="4" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="14" fill="${textSecondary}">${countClosed} closed</text>
</g>

<!-- Live indicator -->
<circle cx="1140" cy="22" r="3" fill="${signalColor}" style="animation: pulseGlow 2s infinite"/>


${rows}
</svg>`;
}

function escapeXml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function main() {

  console.log("Fetching PRs...");
  const prs = await fetchPRs();
  console.log(`Found ${prs.length} PRs`);
  if (!prs.length) throw new Error('No PRs returned, keeping the previous field log');

  const { writeFileSync } = await import("fs");

  writeFileSync("assets/field-log-dark.svg", generateSVG(prs, true));
  writeFileSync("assets/field-log-light.svg", generateSVG(prs, false));

  console.log("Field log SVGs generated.");
}

main().catch((err) => console.warn(`Keeping the previous field log: ${err.message}`));
