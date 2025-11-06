
/** Arb Streamer Pro v17 — Any-edge arbitrage, live-only, Cloudflare proxy */
const CORS_PROXY = "https://arb-proxy.davidladjevic.workers.dev/?url=";
const $ = (sel) => document.querySelector(sel);
const fmtPct = (p) => (p==null ? '—' : (p*100).toFixed(1)+'%');
const nowHHMMSS = () => new Date().toLocaleTimeString();

let loop = null;

// Data fetchers
async function fetchKalshi() {
  const url = "https://api.elections.kalshi.com/trade-api/v2/markets";
  const r = await fetch(CORS_PROXY + encodeURIComponent(url));
  if (!r.ok) throw new Error("Kalshi HTTP " + r.status);
  const j = await r.json();
  const arr = j.markets || j.data || j;
  return (arr || []).filter(m => String(m.status||'').toLowerCase().includes('open'))
    .map(m => {
      let yes = (typeof m.yes_bid === "number" ? m.yes_bid :
                 (typeof m.last_yes_price==="number" ? m.last_yes_price :
                 (typeof m.last_price==="number" ? m.last_price : null)));
      let no  = (typeof m.no_bid  === "number" ? m.no_bid  :
                 (yes!=null ? 100-yes : null));
      if (yes!=null && yes>1) yes = yes/100;
      if (no !=null && no >1) no  = no/100;
      return {
        venue: "kalshi",
        id: m.ticker || m.id,
        title: m.title || m.name || m.ticker,
        yes: (typeof yes === "number") ? yes : null,
        no:  (typeof no  === "number") ? no  : null
      };
    }).filter(x => x.yes!=null && x.no!=null);
}

async function fetchPolymarket() {
  const url = "https://gamma-api.polymarket.com/markets?limit=500&active=true&closed=false&ended=false";
  const r = await fetch(CORS_PROXY + encodeURIComponent(url));
  if (!r.ok) throw new Error("Polymarket HTTP " + r.status);
  const j = await r.json();
  const arr = j.markets || j.data || j;
  return (arr || []).filter(m => {
      const s = (m.status || m.state || 'active').toString().toLowerCase();
      return !s.includes('closed') && !s.includes('settled') && !s.includes('inactive') && m.active !== false && !m.ended;
    }).map(m => {
      const yes = (typeof m.bestBid === "number") ? m.bestBid :
                  (typeof m.yesBid === "number") ? m.yesBid :
                  (typeof m.lastPrice === "number") ? m.lastPrice : null;
      const no  = (typeof m.bestAsk === "number") ? (1 - m.bestAsk) :
                  (typeof m.noBid === "number") ? m.noBid :
                  (yes!=null ? 1-yes : null);
      return {
        venue: "polymarket",
        id: m.id || m.slug || m.question || "",
        title: m.question || m.title || m.slug || "",
        yes: (typeof yes === "number") ? yes : null,
        no:  (typeof no  === "number") ? no  : null
      };
    }).filter(x => x.yes!=null && x.no!=null);
}

// Helpers
function normTitle(t) {
  return (t||"").toLowerCase().replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
}
function sim(a,b){
  const A = new Set(normTitle(a).split(' '));
  const B = new Set(normTitle(b).split(' '));
  if (!A.size || !B.size) return 0;
  let inter = 0; A.forEach(x => { if (B.has(x)) inter++; });
  return (inter / Math.max(A.size, B.size)) * 100;
}

// Compute arbitrage lists
function computeEdges(kals, polys, minScore){
  const any = [];
  const close = [];
  for (const k of kals){
    for (const p of polys){
      const score = sim(k.title, p.title);
      if (score >= minScore){
        const edge = Math.abs(k.yes - p.yes) * 10000; // bps
        if (edge > 0){
          const rec = { kalshi: k, poly: p, score, edge: Math.round(edge) };
          any.push(rec);
          if (edge < 500) close.push(rec);
        }
      }
    }
  }
  any.sort((a,b)=>b.edge - a.edge);
  close.sort((a,b)=>b.edge - a.edge);
  return { any: any.slice(0,100), close: close.slice(0,100) };
}

// Render
function renderArb(list, targetId, badgeClass){
  const rows = list.map(e => {
    const time = nowHHMMSS();
    const title = e.kalshi.title.length < e.poly.title.length ? e.poly.title : e.kalshi.title;
    return `<div class="row">
      <table style="width:100%"><tr>
        <td class="small" style="width:80px">${time}</td>
        <td>${title}<div class="small">sim: ${e.score.toFixed(0)} / Kalshi: <span class="code">${e.kalshi.id}</span> / Poly: <span class="code">${e.poly.id}</span></div></td>
        <td style="width:110px">${fmtPct(e.kalshi.yes)}</td>
        <td style="width:130px">${fmtPct(e.poly.yes)}</td>
        <td style="width:110px"><span class="badge ${badgeClass}">${e.edge} bps</span></td>
      </tr></table>
    </div>`;
  });
  document.getElementById(targetId).innerHTML = rows.join("");
}

function renderRawLists(kals, polys){
  document.getElementById("kalCount").textContent = kals.length;
  document.getElementById("polyCount").textContent = polys.length;
  const kalRows = kals.map(k => `<div class="small">• <span class="code">${k.id}</span> — ${k.title} — YES ${fmtPct(k.yes)} | NO ${fmtPct(k.no)}</div>`);
  const polyRows = polys.map(p => `<div class="small">• <span class="code">${p.id}</span> — ${p.title} — YES ${fmtPct(p.yes)} | NO ${fmtPct(p.no)}</div>`);
  document.getElementById("kalList").innerHTML = kalRows.join("");
  document.getElementById("polyList").innerHTML = polyRows.join("");
}

// Tabs
function initTabs(){
  const btns = Array.from(document.querySelectorAll('.tab-btn'));
  btns.forEach(btn => btn.addEventListener('click', () => {
    btns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const target = btn.getAttribute('data-tab');
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.getElementById(target).classList.add('active');
  }));
}

// Status helpers
function setStatus(text){ document.getElementById("status").textContent = text; }
function addError(msg){
  const el = document.getElementById("errors");
  const d = document.createElement("div");
  d.innerHTML = `<span class="err">⚠️ ${msg}</span>`;
  el.prepend(d);
}

// Main loop
async function tick(){
  const refreshSec = Math.max(5, Number(document.getElementById("refreshSec").value||5));
  const minScore   = Math.max(50, Math.min(100, Number(document.getElementById("minScore").value||80)));

  setStatus("⏳ Fetching...");
  let kals=[], polys=[];
  try {
    [kals, polys] = await Promise.all([fetchKalshi(), fetchPolymarket()]);
  } catch(e) {
    addError("Fetch failed: " + e.message);
  }

  const { any, close } = computeEdges(kals, polys, minScore);
  renderArb(any, "arbRows", "badge-arb");
  renderArb(close, "closeRows", "badge-close");
  renderRawLists(kals, polys);

  setStatus(`✅ Last update: ${nowHHMMSS()} | Any: ${any.length} | Close: ${close.length} | K:${kals.length} P:${polys.length}`);

  loop = setTimeout(tick, refreshSec*1000);
}

function start(){ if (!loop){ document.getElementById("errors").innerHTML = ""; tick(); } }
function stop(){ if (loop){ clearTimeout(loop); loop = null; setStatus("✅ Idle"); } }

document.getElementById("startBtn").addEventListener("click", start);
document.getElementById("stopBtn").addEventListener("click", stop);
initTabs();
