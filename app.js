import { createClient } from "./vendor/supabase.js"; // supabase-js 2.120.0, bundled

/* ---------- Setup ---------- */
const CFG = window.APP_CONFIG || {};
const APP = CFG.appName || "Fitness Collective";
const configured = Boolean(CFG.supabaseUrl && CFG.supabaseKey);
const sb = configured ? createClient(CFG.supabaseUrl, CFG.supabaseKey) : null;

const $view = document.getElementById("view");
const $banner = document.getElementById("banner");
document.querySelectorAll("[data-app-name]").forEach((el) => (el.textContent = APP));

const SKILLS = [
  "Running form", "Trail running", "Walking for fitness", "Kettlebells", "Bodyweight strength", "Calisthenics",
  "Handstands", "Olympic lifting", "Yoga basics", "Pilates", "Stretching & mobility", "Tai chi",
  "Boxing fitness", "Martial arts basics", "Swimming technique", "Ocean swimming", "Surfing",
  "Stand-up paddleboarding", "Cycling", "Mountain biking", "Bouldering", "Hiking & navigation",
  "Touch footy", "Ultimate frisbee", "Tennis", "Pickleball", "Beach volleyball", "Dance fitness",
  "Skateboarding", "Pram walking", "Seniors strength", "Rowing",
];
const STATE_TZ = {
  NSW: "Australia/Sydney", ACT: "Australia/Sydney", VIC: "Australia/Melbourne", QLD: "Australia/Brisbane",
  SA: "Australia/Adelaide", WA: "Australia/Perth", TAS: "Australia/Hobart", NT: "Australia/Darwin",
};
const RADII = [5, 10, 25, 50, 100];
const WOMEN_BADGE = ` <span class="pill women">♀ Women only</span>`;
const WOMEN_WHO = "anyone who identifies as a woman, including trans women, and non-binary people comfortable in a women's space";

let me = null;        // auth user
let profile = null;   // their profile row

/* ---------- Helpers ---------- */
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const initials = (name) => esc((name || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase());
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 3200);
}
function km(a, b) {
  const R = 6371, r = (d) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const fmtKm = (d) => (d < 1 ? "under 1 km" : `${Math.round(d)} km`);
const normTags = (s) => [...new Set(String(s || "").split(",").map((t) => t.trim().replace(/\s+/g, " ")).filter((t) => t.length >= 2 && t.length <= 30))].slice(0, 10);
const tagKey = (t) => t.toLowerCase();
const tzFor = (state) => STATE_TZ[state] || "Australia/Sydney";

function fmtWhen(iso, state, opts = {}) {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: tzFor(state), weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", ...opts,
  }).format(d);
}
function tzOffsetMs(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(date).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - date.getTime();
}
// Turn a wall-clock date + time in a state's time zone into a real instant.
function zonedToDate(dateStr, timeStr, tz) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - tzOffsetMs(new Date(guess), tz);
  t = guess - tzOffsetMs(new Date(t), tz);
  return new Date(t);
}
function todayIn(tz) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/* ---------- Suburbs ---------- */
let suburbsPromise = null;
function loadSuburbs() {
  suburbsPromise ||= fetch("suburbs.json").then((r) => r.json()).then((rows) =>
    rows.map(([name, state, postcode, lat, lng]) => ({ name, state, postcode, lat, lng, key: name.toLowerCase() })));
  return suburbsPromise;
}
async function searchSuburbs(q) {
  const all = await loadSuburbs();
  q = q.trim().toLowerCase();
  if (q.length < 2) return [];
  const isPc = /^\d+$/.test(q);
  const starts = [], contains = [];
  for (const s of all) {
    if (isPc ? s.postcode.startsWith(q) : s.key.startsWith(q)) starts.push(s);
    else if (!isPc && q.length >= 3 && s.key.includes(q)) contains.push(s);
    if (starts.length >= 40) break;
  }
  const order = { NSW: 0, VIC: 1, QLD: 2, WA: 3, SA: 4, ACT: 5, TAS: 6, NT: 7 };
  starts.sort((a, b) => a.name.length - b.name.length || order[a.state] - order[b.state]);
  return [...starts, ...contains].slice(0, 8);
}
const subLabel = (s) => `${s.name} ${s.state} ${s.postcode}`;

// Attach an autocomplete to an input. onPick(suburb) is called with the choice.
function suburbPicker(input, onPick) {
  const wrap = input.parentElement;
  wrap.classList.add("ac");
  const list = document.createElement("ul");
  list.className = "ac-list"; list.hidden = true; list.setAttribute("role", "listbox");
  wrap.appendChild(list);
  input.setAttribute("autocomplete", "off");
  input.setAttribute("role", "combobox");
  let items = [], idx = -1, seq = 0;
  const render = () => {
    list.innerHTML = items.map((s, i) => `<li role="option" data-i="${i}" aria-selected="${i === idx}">${esc(s.name)} <span class="muted small">${esc(s.state)} ${esc(s.postcode)}</span></li>`).join("");
    list.hidden = items.length === 0;
  };
  const pick = (s) => { input.value = subLabel(s); input.dataset.picked = "1"; items = []; render(); onPick(s); };
  input.addEventListener("input", async () => {
    input.dataset.picked = "";
    const my = ++seq;
    const res = await searchSuburbs(input.value);
    if (my !== seq) return;
    items = res; idx = res.length ? 0 : -1; render();
  });
  input.addEventListener("keydown", (e) => {
    if (list.hidden) return;
    if (e.key === "ArrowDown") { idx = Math.min(items.length - 1, idx + 1); render(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { idx = Math.max(0, idx - 1); render(); e.preventDefault(); }
    else if (e.key === "Enter" && idx >= 0) { pick(items[idx]); e.preventDefault(); }
    else if (e.key === "Escape") { items = []; render(); }
  });
  list.addEventListener("mousedown", (e) => { const li = e.target.closest("li"); if (li) { e.preventDefault(); pick(items[+li.dataset.i]); } });
  input.addEventListener("blur", () => setTimeout(() => { items = []; render(); }, 150));
}

/* ---------- Location preference ---------- */
function getLoc() {
  try { return JSON.parse(localStorage.getItem("fc_loc")) || null; } catch { return null; }
}
function setLoc(loc) { localStorage.setItem("fc_loc", JSON.stringify(loc)); }
function currentLoc() {
  return getLoc() || (profile ? { name: profile.suburb, state: profile.state, postcode: profile.postcode, lat: profile.lat, lng: profile.lng, radius: 25 } : null);
}
async function nearestSuburb(lat, lng) {
  const all = await loadSuburbs();
  let best = null, bd = Infinity;
  for (const s of all) { const d = (s.lat - lat) ** 2 + (s.lng - lng) ** 2; if (d < bd) { bd = d; best = s; } }
  return best;
}
function bbox(loc, radiusKm) {
  const dLat = radiusKm / 111, dLng = radiusKm / (111 * Math.cos((loc.lat * Math.PI) / 180));
  return { minLat: loc.lat - dLat, maxLat: loc.lat + dLat, minLng: loc.lng - dLng, maxLng: loc.lng + dLng };
}

/* ---------- Auth state ---------- */
async function loadMe() {
  if (!sb) return;
  const { data } = await sb.auth.getSession();
  me = data.session?.user || null;
  profile = null;
  if (me) {
    const { data: p } = await sb.from("profiles").select("*").eq("id", me.id).maybeSingle();
    profile = p || null;
  }
  const nav = document.getElementById("nav-me");
  nav.textContent = me ? (profile ? profile.display_name.split(" ")[0] : "My profile") : "Sign in";
  nav.href = me ? "#/me" : "#/signin";
}

/* ---------- Router ---------- */
const routes = [
  [/^#?\/?$/, viewHome, "home"],
  [/^#\/session\/([\w-]+)$/, viewSession, "home"],
  [/^#\/host$/, viewHost, "host"],
  [/^#\/people$/, viewPeople, "people"],
  [/^#\/me$/, viewMe, "me"],
  [/^#\/signin$/, viewSignin, "me"],
  [/^#\/about$/, viewAbout, ""],
  [/^#\/terms$/, viewTerms, ""],
  [/^#\/privacy$/, viewPrivacy, ""],
];
let routeSeq = 0;
// True when the person has moved to another page since this view started loading.
const staleSince = (seq) => seq !== routeSeq;
let pagesSeen = 0;
async function router() {
  const seq = ++routeSeq;
  pagesSeen++;
  const hash = location.hash || "#/";
  for (const [re, fn, nav] of routes) {
    const m = hash.match(re);
    if (m) {
      document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === nav));
      $view.innerHTML = `<p class="muted center pad">Loading…</p>`;
      try { await fn(...m.slice(1)); } catch (err) { if (staleSince(seq)) return; console.error(err); $view.innerHTML = `<div class="empty"><h2>Something went wrong</h2><p>${esc(err.message || err)}</p><a class="btn" href="#/">Back to sessions</a></div>`; }
      $view.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      return;
    }
  }
  location.hash = "#/";
}
window.addEventListener("hashchange", router);

function needConfig() {
  $view.innerHTML = `<div class="empty card"><h2>Almost ready</h2><p>This site isn't connected to its database yet. Add the Supabase URL and key to <code>config.js</code>.</p></div>`;
}
function needSignin(what) {
  $view.innerHTML = `<div class="empty card"><h2>Join ${esc(APP)} to ${esc(what)}</h2><p>It's free, and takes a minute.</p><a class="btn sun" href="#/signin">Sign up or sign in</a></div>`;
}
function needProfile(what) {
  $view.innerHTML = `<div class="empty card"><h2>Set up your profile first</h2><p>Tell your neighbours your first name and suburb so you can ${esc(what)}.</p><a class="btn sun" href="#/me">Set up profile</a></div>`;
}

/* ---------- Views: Home ---------- */
async function viewHome() {
  const loc = currentLoc();
  const radius = loc?.radius || 25;
  $view.innerHTML = `
    <section class="hero">
      <h1>Locals teaching locals.</h1>
      <p>Free exercise sessions in your suburb, run by neighbours who know their stuff. Teach what you're good at, learn what you've always wanted to try, and choose women-only sessions whenever you'd prefer.</p>
      <ul class="perks"><li>✓ Always free</li><li>✓ Local parks and beaches</li><li>✓ Women-only sessions available</li></ul>
      <div class="locbar">
        <div class="suburb-field"><label for="loc-in">Your suburb or postcode</label><input id="loc-in" placeholder="e.g. Marrickville or 2204" value="${loc ? esc(subLabel(loc)) : ""}"></div>
        <div><label for="radius">Within</label><select id="radius">${RADII.map((r) => `<option value="${r}" ${r === radius ? "selected" : ""}>${r} km</option>`).join("")}</select></div>
        <div><button class="btn ghost" id="geo" type="button" title="Use my location">📍 Near me</button></div>
      </div>
    </section>
    <div class="spread section"><h2 style="margin:0">${loc ? `Upcoming near ${esc(loc.name)}` : "Upcoming sessions"}</h2>
      <div class="row"><input id="skill-filter" placeholder="Filter by skill…" style="max-width:200px" list="skill-list">
      <select id="who-filter" style="max-width:170px" aria-label="Who can join"><option value="">All sessions</option><option value="women">Women only</option><option value="open">Open to everyone</option></select></div></div>
    <datalist id="skill-list">${SKILLS.map((s) => `<option value="${esc(s)}">`).join("")}</datalist>
    <div id="sessions"></div>
    <div id="wanted"></div>
    ${storiesHtml()}`;

  const input = document.getElementById("loc-in");
  suburbPicker(input, (s) => { setLoc({ ...s, radius: +document.getElementById("radius").value }); viewHome(); });
  document.getElementById("radius").addEventListener("change", (e) => { const l = currentLoc(); if (l) { setLoc({ ...l, radius: +e.target.value }); viewHome(); } });
  document.getElementById("geo").addEventListener("click", () => {
    if (!navigator.geolocation) return toast("Your browser can't share location. Type your suburb instead.");
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const s = await nearestSuburb(pos.coords.latitude, pos.coords.longitude);
      setLoc({ name: s.name, state: s.state, postcode: s.postcode, lat: s.lat, lng: s.lng, radius: +document.getElementById("radius").value });
      viewHome();
    }, () => toast("Couldn't get your location. Type your suburb instead."), { timeout: 10000 });
  });

  if (!configured) return void (document.getElementById("sessions").innerHTML = `<div class="notice">Not connected to the database yet.</div>`);

  let q = sb.from("sessions").select("*, host:profiles!sessions_host_id_fkey(display_name), rsvps(count)")
    .eq("cancelled", false).gte("starts_at", new Date(Date.now() - 60 * 60 * 1000).toISOString())
    .order("starts_at").limit(300);
  if (loc) { const b = bbox(loc, radius); q = q.gte("lat", b.minLat).lte("lat", b.maxLat).gte("lng", b.minLng).lte("lng", b.maxLng); }
  const seq = routeSeq;
  const { data, error } = await q;
  if (staleSince(seq)) return;
  if (error) throw error;
  let rows = (data || []).map((s) => ({ ...s, dist: loc ? km(loc, s) : null, going: s.rsvps?.[0]?.count || 0 }));
  if (loc) rows = rows.filter((s) => s.dist <= radius);

  const renderList = () => {
    const f = document.getElementById("skill-filter").value.trim().toLowerCase();
    const who = document.getElementById("who-filter").value;
    const shown = rows.filter((s) => (!f || (s.skill + " " + s.title).toLowerCase().includes(f))
      && (!who || (who === "women" ? s.women_only : !s.women_only)));
    const box = document.getElementById("sessions");
    if (!shown.length) {
      box.innerHTML = `<div class="empty card"><h3>No sessions ${loc ? `within ${radius} km of ${esc(loc.name)}` : "yet"}${f ? ` for "${esc(f)}"` : ""}${document.getElementById("who-filter").value === "women" ? " that are women only" : ""}.</h3>
        <p>Be the first. Whatever you can teach, someone nearby wants to learn it.</p><a class="btn sun" href="#/host">Host a free session</a>
        ${loc && radius < 100 ? `<p class="small">Or try a bigger radius above.</p>` : ""}</div>`;
      return;
    }
    box.innerHTML = `<div class="grid">${shown.map(sessionCard).join("")}</div>`;
  };
  document.getElementById("skill-filter").addEventListener("input", renderList);
  document.getElementById("who-filter").addEventListener("change", renderList);
  renderList();
  if (loc) renderWanted(loc, radius);
}

// Sample testimonials. They are invented placeholders and are labelled as such on the page,
// so nobody mistakes them for real reviews. Replace with real member stories (with permission).
const STORIES = [
  { quote: "I'd wanted to try kettlebells for years but gyms intimidated me. A women-only beginners session in my local park was exactly the push I needed.", who: "Example: Mel, Marrickville" },
  { quote: "I've been surfing since I was a kid. Teaching three neighbours to catch their first waves was the best Saturday morning I've had in ages.", who: "Example: Dave, Cronulla" },
  { quote: "Swapped running-form tips for yoga basics. Now there's a little crew of us who meet every Wednesday before work.", who: "Example: Priya, Carlton" },
];
function storiesHtml() {
  return `<section class="section stories">
    <h2>Member stories</h2>
    <span class="sample-label">Example stories only. Real member stories coming soon.</span>
    <div class="grid">${STORIES.map((t) => `<figure class="card story" style="margin:0"><blockquote>${esc(t.quote)}</blockquote><figcaption class="who">${esc(t.who)}</figcaption></figure>`).join("")}</div>
  </section>`;
}

function sessionCard(s) {
  const full = s.going >= s.capacity;
  return `<a class="card session-card" href="#/session/${esc(s.id)}">
    <span class="when">${esc(fmtWhen(s.starts_at, s.state))}</span>
    <h3>${esc(s.title)}</h3>
    <div><span class="tag">${esc(s.skill)}</span><span class="pill">${esc(s.level)}</span>${s.women_only ? WOMEN_BADGE : ""}</div>
    <div class="meta">📍 ${esc(s.meeting_point)}, ${esc(s.suburb)}${s.dist != null ? ` · ${fmtKm(s.dist)}` : ""}</div>
    <div class="foot"><span class="muted">with ${esc(s.host?.display_name || "a local")}</span>
      <span class="pill ${full ? "full" : ""}">${full ? "Full" : `${s.capacity - s.going} of ${s.capacity} spots left`}</span></div>
  </a>`;
}

async function renderWanted(loc, radius) {
  const b = bbox(loc, radius);
  const { data } = await sb.from("profiles").select("want_to_learn, lat, lng")
    .gte("lat", b.minLat).lte("lat", b.maxLat).gte("lng", b.minLng).lte("lng", b.maxLng).limit(1000);
  if (!document.getElementById("wanted")) return;
  const counts = new Map();
  for (const p of data || []) {
    if (km(loc, p) > radius) continue;
    for (const t of p.want_to_learn || []) { const k = tagKey(t); const c = counts.get(k) || { label: t, n: 0 }; c.n++; counts.set(k, c); }
  }
  const top = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 12);
  if (!top.length) return;
  document.getElementById("wanted").innerHTML = `<div class="section card">
    <h2>Skills your neighbours want to learn</h2>
    <p class="muted small">Can you teach one of these? Host a session and they'll come.</p>
    <div>${top.map((t) => `<span class="tag learn">${esc(t.label)} · ${t.n}</span>`).join("")}</div>
    <p><a class="btn sun small" href="#/host">Host a session</a></p></div>`;
}

/* ---------- Views: Session detail ---------- */
async function viewSession(id) {
  if (!configured) return needConfig();
  const seq = routeSeq;
  const { data: s, error } = await sb.from("sessions").select("*, host:profiles!sessions_host_id_fkey(id, display_name, bio, can_teach)").eq("id", id).maybeSingle();
  if (staleSince(seq)) return;
  if (error) throw error;
  if (!s) { $view.innerHTML = `<div class="empty"><h2>Session not found</h2><a class="btn" href="#/">See all sessions</a></div>`; return; }
  const { data: rs } = await sb.from("rsvps").select("user_id, person:profiles!rsvps_user_id_fkey(display_name)").eq("session_id", id).order("created_at");
  if (staleSince(seq)) return;
  const going = rs || [];
  const mine = me && going.some((r) => r.user_id === me.id);
  const isHost = me && me.id === s.host_id;
  const full = going.length >= s.capacity;
  const past = new Date(s.starts_at) < new Date();
  const loc = currentLoc();
  const end = new Date(new Date(s.starts_at).getTime() + s.duration_mins * 60000);
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.meeting_point}, ${s.suburb} ${s.state} ${s.postcode}`)}`;

  let action = "";
  if (s.cancelled) action = `<span class="pill cancelled">Cancelled by host</span>`;
  else if (past) action = `<span class="pill">This session has finished</span>`;
  else if (isHost) action = `<span class="muted">You're hosting this one.</span> <button class="btn danger small" id="cancel-session">Cancel session</button>`;
  else if (!me) action = `<a class="btn sun" href="#/signin">Sign in to join</a>`;
  else if (mine) action = `<span class="tag">✓ You're going</span> <button class="btn ghost small" id="leave">Can't make it</button>`;
  else if (full) action = `<span class="pill full">Session full</span>`;
  else if (s.women_only) action = `<label class="check" style="flex-basis:100%"><input type="checkbox" id="women-ok"> <span>This is a women-only session and I'm eligible to join.</span></label><button class="btn sun" id="join">I'm in, count me in</button>`;
  else action = `<button class="btn sun" id="join">I'm in, count me in</button>`;

  $view.innerHTML = `
    <article class="card stack has-x">${closeX("data-home")}
      <div class="detail-head">
        <div class="when">${esc(fmtWhen(s.starts_at, s.state, { weekday: "long", month: "long" }))}</div>
        <h1>${esc(s.title)}</h1>
        <div><span class="tag">${esc(s.skill)}</span><span class="pill">${esc(s.level)}</span>${s.women_only ? WOMEN_BADGE : ""}${s.cancelled ? ` <span class="pill cancelled">Cancelled</span>` : ""}</div>
      </div>
      <dl class="facts">
        <dt>Where</dt><dd>${esc(s.meeting_point)}, ${esc(s.suburb)} ${esc(s.state)} ${esc(s.postcode)} · <a href="${mapUrl}" target="_blank" rel="noopener">Map</a>${loc ? ` <span class="muted">(${fmtKm(km(loc, s))} from ${esc(loc.name)})</span>` : ""}</dd>
        <dt>How long</dt><dd>${s.duration_mins} minutes (until ${esc(new Intl.DateTimeFormat("en-AU", { timeZone: tzFor(s.state), hour: "numeric", minute: "2-digit" }).format(end))})</dd>
        <dt>Spots</dt><dd>${going.length} going, ${Math.max(0, s.capacity - going.length)} of ${s.capacity} left</dd>
        <dt>Cost</dt><dd>Free</dd>
        ${s.women_only ? `<dt>Who</dt><dd>Women only: open to ${WOMEN_WHO}.</dd>` : ""}
      </dl>
      ${s.description ? `<div><h3>What to expect</h3><p style="white-space:pre-wrap">${esc(s.description)}</p></div>` : ""}
      <div class="row">${action} ${!s.cancelled && !past ? `<button class="btn ghost small" id="ics">Add to calendar</button>` : ""} <button class="btn ghost small" id="share">Share</button></div>
      <div id="act-err" class="error"></div>
    </article>
    <div class="two section">
      <div class="card"><h3>Your host</h3>
        <div class="person"><span class="avatar">${initials(s.host?.display_name)}</span><div><strong>${esc(s.host?.display_name || "A local")}</strong>
        ${s.host?.bio ? `<p class="small" style="margin:4px 0">${esc(s.host.bio)}</p>` : ""}
        <div>${(s.host?.can_teach || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div></div></div></div>
      <div class="card"><h3>Who's going (${going.length})</h3>
        ${going.length ? `<ul class="people-list">${going.map((r) => `<li class="row"><span class="avatar" title="${esc(r.person?.display_name)}">${initials(r.person?.display_name)}</span></li>`).join("")}</ul>
        <p class="small muted">${going.map((r) => esc(r.person?.display_name || "")).join(", ")}</p>` : `<p class="muted">No one yet. Be the first!</p>`}</div>
    </div>
    <p class="small muted center">Sessions are run by community members, not by ${esc(APP)}. Meet in public, exercise within your limits. <a href="#/about">Safety tips</a></p>`;

  const err = (e) => (document.getElementById("act-err").textContent = e.message?.replace(/^.*?:\s*/, "") || String(e));
  document.getElementById("join")?.addEventListener("click", async (ev) => {
    if (!profile) return void (location.hash = "#/me");
    const ok = document.getElementById("women-ok");
    if (ok && !ok.checked) return err({ message: "Please tick the box to confirm you're eligible for this women-only session." });
    ev.target.disabled = true;
    const { error } = await sb.from("rsvps").insert({ session_id: s.id, user_id: me.id });
    if (error) { ev.target.disabled = false; return err(error); }
    toast("You're in! See you there."); viewSession(id);
  });
  document.getElementById("leave")?.addEventListener("click", async () => {
    const { error } = await sb.from("rsvps").delete().eq("session_id", s.id).eq("user_id", me.id);
    if (error) return err(error);
    toast("No worries, your spot is freed up."); viewSession(id);
  });
  document.getElementById("cancel-session")?.addEventListener("click", async (ev) => {
    if (ev.target.dataset.sure !== "1") { ev.target.dataset.sure = "1"; ev.target.textContent = "Tap again to cancel it"; return; }
    const { error } = await sb.from("sessions").update({ cancelled: true }).eq("id", s.id);
    if (error) return err(error);
    toast("Session cancelled."); viewSession(id);
  });
  document.getElementById("ics")?.addEventListener("click", () => downloadIcs(s, end, mapUrl));
  document.getElementById("share").addEventListener("click", async () => {
    const data = { title: s.title, text: `${s.title}: free ${s.skill} session in ${s.suburb}`, url: location.href };
    try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(location.href); toast("Link copied."); } } catch {}
  });
}

function downloadIcs(s, end, mapUrl) {
  const stamp = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const icsEsc = (t) => String(t).replace(/\\/g, "\\\\").replace(/[,;]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Fitness Collective//EN", "BEGIN:VEVENT",
    `UID:${s.id}@fitness-collective`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(new Date(s.starts_at))}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${icsEsc(s.title)}`, `LOCATION:${icsEsc(`${s.meeting_point}, ${s.suburb} ${s.state} ${s.postcode}`)}`,
    `DESCRIPTION:${icsEsc(`${s.skill} (${s.level}). ${location.href}`)}`, `URL:${location.href}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = "session.ics"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- Views: Host a session ---------- */
async function viewHost() {
  if (!configured) return needConfig();
  if (!me) return needSignin("host a session");
  if (!profile) return needProfile("host a session");
  const tz = tzFor(profile.state);
  $view.innerHTML = `
    <div class="card has-x" style="max-width:640px;margin:0 auto">${closeX("data-home")}
      <h1>Host a free session</h1>
      <p class="muted">Share something you know. Keep it free, in a public place, and friendly for the level you pick.</p>
      <form id="host-form" novalidate>
        <div class="field"><label for="skill">Skill you'll teach</label><input id="skill" required maxlength="40" list="skill-list2" value="${esc(profile.can_teach?.[0] || "")}"><datalist id="skill-list2">${[...new Set([...(profile.can_teach || []), ...SKILLS])].map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
        <div class="field"><label for="title">Session title</label><input id="title" required maxlength="80" placeholder="e.g. Kettlebell basics for total beginners"></div>
        <div class="three">
          <div class="field"><label for="date">Date</label><input id="date" type="date" required min="${todayIn(tz)}"></div>
          <div class="field"><label for="time">Start time</label><input id="time" type="time" required value="07:00"></div>
          <div class="field"><label for="dur">Length</label><select id="dur">${[30, 45, 60, 90, 120].map((m) => `<option value="${m}" ${m === 60 ? "selected" : ""}>${m} min</option>`).join("")}</select></div>
        </div>
        <div class="field"><label for="suburb">Suburb</label><input id="suburb" required value="${esc(subLabel({ name: profile.suburb, state: profile.state, postcode: profile.postcode }))}" data-picked="1"></div>
        <div class="field"><label for="meet">Meeting point <span class="hint">a park or public spot people can find</span></label><input id="meet" required maxlength="120" placeholder="e.g. Enmore Park, by the playground"></div>
        <div class="two">
          <div class="field"><label for="level">Level</label><select id="level">${["All levels", "Beginner", "Intermediate", "Advanced"].map((l) => `<option>${l}</option>`).join("")}</select></div>
          <div class="field"><label for="cap">Spots</label><input id="cap" type="number" min="1" max="100" value="8"></div>
        </div>
        <label class="check field"><input type="checkbox" id="women"> <span><strong>Women only</strong> <span class="hint">Open to ${WOMEN_WHO}. Members confirm this when they join.</span></span></label>
        <div class="field"><label for="desc">What to expect <span class="hint">what to bring, what you'll cover</span></label><textarea id="desc" maxlength="1000" placeholder="Bring water and a towel. We'll warm up, learn the swing and the goblet squat, then do a short easy circuit."></textarea></div>
        <label class="check field"><input type="checkbox" id="agree" required> <span>I'll run this for free, in a public place, keep it safe for the level I've chosen, and follow the <a href="#/terms" data-modal="terms">Terms of Use</a>.</span></label>
        <div id="host-err" class="error"></div>
        <button class="btn sun" type="submit">Post session</button>
      </form>
    </div>`;
  let place = { name: profile.suburb, state: profile.state, postcode: profile.postcode, lat: profile.lat, lng: profile.lng };
  const sub = document.getElementById("suburb");
  suburbPicker(sub, (s) => (place = s));
  document.getElementById("host-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = (id) => document.getElementById(id).value.trim();
    const errBox = document.getElementById("host-err");
    errBox.textContent = "";
    if (!sub.dataset.picked) return void (errBox.textContent = "Pick your suburb from the list.");
    for (const [id, msg] of [["skill", "Add the skill you'll teach."], ["title", "Give it a title."], ["date", "Pick a date."], ["time", "Pick a start time."], ["meet", "Add a meeting point."]])
      if (!v(id)) return void (errBox.textContent = msg);
    if (v("title").length < 3) return void (errBox.textContent = "Make the title a bit longer.");
    if (!document.getElementById("agree").checked) return void (errBox.textContent = "Please tick the box to confirm.");
    const starts = zonedToDate(v("date"), v("time"), tzFor(place.state));
    if (starts <= new Date()) return void (errBox.textContent = "That time has already passed.");
    const btn = e.submitter || e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    const { data, error } = await sb.from("sessions").insert({
      host_id: me.id, title: v("title"), skill: v("skill"), level: v("level"), description: v("desc"),
      starts_at: starts.toISOString(), duration_mins: +v("dur"), meeting_point: v("meet"),
      suburb: place.name, state: place.state, postcode: place.postcode, lat: place.lat, lng: place.lng,
      capacity: Math.max(1, Math.min(100, +v("cap") || 8)),
      ...(document.getElementById("women").checked ? { women_only: true } : {}),
    }).select("id").single();
    btn.disabled = false;
    if (error) return void (errBox.textContent = error.message);
    toast("Session posted! Share the link with your neighbours.");
    location.hash = `#/session/${data.id}`;
  });
}

/* ---------- Views: Skill swap (people) ---------- */
async function viewPeople() {
  if (!configured) return needConfig();
  const loc = currentLoc();
  const radius = loc?.radius || 25;
  $view.innerHTML = `
    <div class="has-x">${closeX("data-home")}<h1>Skill swap</h1></div>
    <p class="muted">Locals ${loc ? `within ${radius} km of ${esc(loc.name)}` : "across Australia"} and what they can teach or want to learn. ${profile ? "Highlighted tags are a match with you." : ""}</p>
    ${!loc ? `<div class="notice">Set your suburb on the <a href="#/">Sessions</a> page to see people near you.</div>` : ""}
    ${me && !profile ? `<div class="notice">Add your skills on <a href="#/me">your profile</a> to appear here.</div>` : ""}
    <div id="people" class="grid section"></div>`;
  let q = sb.from("profiles").select("id, display_name, suburb, state, lat, lng, bio, can_teach, want_to_learn").order("created_at", { ascending: false }).limit(500);
  if (loc) { const b = bbox(loc, radius); q = q.gte("lat", b.minLat).lte("lat", b.maxLat).gte("lng", b.minLng).lte("lng", b.maxLng); }
  const seq = routeSeq;
  const { data, error } = await q;
  if (staleSince(seq) || !document.getElementById("people")) return;
  if (error) throw error;
  const myLearn = new Set((profile?.want_to_learn || []).map(tagKey));
  const myTeach = new Set((profile?.can_teach || []).map(tagKey));
  let people = (data || []).filter((p) => p.id !== me?.id).map((p) => {
    const d = loc ? km(loc, p) : null;
    const score = (p.can_teach || []).filter((t) => myLearn.has(tagKey(t))).length * 2 + (p.want_to_learn || []).filter((t) => myTeach.has(tagKey(t))).length;
    return { ...p, d, score };
  });
  if (loc) people = people.filter((p) => p.d <= radius);
  people.sort((a, b) => b.score - a.score || (a.d ?? 0) - (b.d ?? 0));
  const box = document.getElementById("people");
  if (!people.length) {
    box.outerHTML = `<div class="empty card section"><h3>No one listed nearby yet.</h3><p>Add your skills and share the site with a few neighbours. Every collective starts with a handful.</p><a class="btn sun" href="${me ? "#/me" : "#/signin"}">Add my skills</a></div>`;
    return;
  }
  box.innerHTML = people.map((p) => `
    <div class="card person">
      <span class="avatar">${initials(p.display_name)}</span>
      <div style="min-width:0">
        <strong>${esc(p.display_name)}</strong> <span class="muted small">${esc(p.suburb)}${p.d != null ? ` · ${fmtKm(p.d)}` : ""}</span>
        ${p.bio ? `<p class="small" style="margin:4px 0">${esc(p.bio)}</p>` : ""}
        ${p.can_teach?.length ? `<div class="small muted">Can teach</div><div>${p.can_teach.map((t) => `<span class="tag ${myLearn.has(tagKey(t)) ? "match" : ""}">${esc(t)}</span>`).join("")}</div>` : ""}
        ${p.want_to_learn?.length ? `<div class="small muted">Wants to learn</div><div>${p.want_to_learn.map((t) => `<span class="tag learn ${myTeach.has(tagKey(t)) ? "match" : ""}">${esc(t)}</span>`).join("")}</div>` : ""}
      </div>
    </div>`).join("");
}

/* ---------- Views: My profile ---------- */
async function viewMe() {
  if (!configured) return needConfig();
  if (!me) return needSignin("set up your profile");
  const p = profile || {};
  $view.innerHTML = `
    <div class="card has-x" style="max-width:640px;margin:0 auto">${closeX("data-home")}
      <h1>${profile ? "Your profile" : "Welcome! Set up your profile"}</h1>
      <p class="muted small">Your first name, suburb and skills are shown to other members. Your email never is.</p>
      <form id="me-form" novalidate>
        <div class="field"><label for="name">First name or nickname</label><input id="name" maxlength="40" required value="${esc(p.display_name || "")}"></div>
        <div class="field"><label for="msub">Your suburb</label><input id="msub" required placeholder="Start typing your suburb or postcode" value="${p.suburb ? esc(subLabel({ name: p.suburb, state: p.state, postcode: p.postcode })) : ""}" data-picked="${p.suburb ? "1" : ""}"></div>
        <div class="field"><label for="teach">I can teach <span class="hint">comma separated, e.g. kettlebells, running form</span></label><input id="teach" list="skills-dl" value="${esc((p.can_teach || []).join(", "))}"></div>
        <div class="field"><label for="learn">I want to learn <span class="hint">comma separated</span></label><input id="learn" value="${esc((p.want_to_learn || []).join(", "))}"></div>
        <div class="field"><label for="bio">About you <span class="hint">optional, 300 characters</span></label><textarea id="bio" maxlength="300" placeholder="Ex-rower, coach juniors on weekends, keen to finally learn to surf.">${esc(p.bio || "")}</textarea></div>
        <datalist id="skills-dl">${SKILLS.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
        <p class="small muted">Popular: ${SKILLS.slice(0, 10).map((x) => `<button type="button" class="linkbtn" data-add="${esc(x)}">${esc(x)}</button>`).join(", ")}</p>
        <div id="me-err" class="error"></div>
        <div class="row"><button class="btn sun" type="submit">Save profile</button></div>
      </form>
    </div>
    <div id="my-sessions"></div>
    <p class="center section"><button class="btn ghost small" id="signout">Sign out</button>
      ${profile ? ` <button class="btn danger small" id="delete-me">Delete my profile</button>` : ""}</p>`;

  let place = p.suburb ? { name: p.suburb, state: p.state, postcode: p.postcode, lat: p.lat, lng: p.lng } : null;
  const sub = document.getElementById("msub");
  suburbPicker(sub, (s) => (place = s));
  let lastTagField = document.getElementById("learn");
  ["teach", "learn"].forEach((id) => document.getElementById(id).addEventListener("focus", (e) => (lastTagField = e.target)));
  document.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => {
    const cur = normTags(lastTagField.value);
    if (!cur.map(tagKey).includes(tagKey(b.dataset.add))) cur.push(b.dataset.add);
    lastTagField.value = cur.join(", ");
  }));
  document.getElementById("signout").addEventListener("click", async () => { await sb.auth.signOut(); location.hash = "#/"; });
  document.getElementById("delete-me")?.addEventListener("click", async (ev) => {
    if (ev.target.dataset.sure !== "1") { ev.target.dataset.sure = "1"; ev.target.textContent = "Tap again: deletes your profile, sessions and RSVPs"; return; }
    const { error } = await sb.from("profiles").delete().eq("id", me.id);
    if (error) return toast(error.message);
    await sb.auth.signOut();
    toast("Your profile, sessions and RSVPs have been deleted.");
    location.hash = "#/";
  });
  document.getElementById("me-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = document.getElementById("me-err");
    const name = document.getElementById("name").value.trim();
    if (!name) return void (errBox.textContent = "Add your first name.");
    if (!sub.dataset.picked || !place) return void (errBox.textContent = "Pick your suburb from the list.");
    const row = {
      id: me.id, display_name: name, suburb: place.name, state: place.state, postcode: place.postcode, lat: place.lat, lng: place.lng,
      can_teach: normTags(document.getElementById("teach").value), want_to_learn: normTags(document.getElementById("learn").value),
      bio: document.getElementById("bio").value.trim().slice(0, 300),
    };
    const { error } = await sb.from("profiles").upsert(row);
    if (error) return void (errBox.textContent = error.message);
    const first = !profile;
    await loadMe();
    if (!getLoc()) setLoc({ ...place, radius: 25 });
    toast("Profile saved.");
    location.hash = first ? "#/" : "#/me";
    if (!first) viewMe();
  });

  if (!profile) return;
  const [{ data: hosting }, { data: goingRows }] = await Promise.all([
    sb.from("sessions").select("*, host:profiles!sessions_host_id_fkey(display_name), rsvps(count)").eq("host_id", me.id).gte("starts_at", new Date().toISOString()).order("starts_at"),
    sb.from("rsvps").select("session:sessions(*, host:profiles!sessions_host_id_fkey(display_name), rsvps(count))").eq("user_id", me.id),
  ]);
  if (!document.getElementById("my-sessions")) return;
  const now = new Date();
  const going = (goingRows || []).map((r) => r.session).filter((s) => s && new Date(s.starts_at) >= now).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const card = (s) => sessionCard({ ...s, dist: null, going: s.rsvps?.[0]?.count || 0 });
  document.getElementById("my-sessions").innerHTML = `
    <h2 class="section">Sessions you're going to</h2>
    ${going.length ? `<div class="grid">${going.map(card).join("")}</div>` : `<p class="muted">None yet. <a href="#/">Find one nearby</a>.</p>`}
    <h2 class="section">Sessions you're hosting</h2>
    ${hosting?.length ? `<div class="grid">${hosting.map(card).join("")}</div>` : `<p class="muted">None yet. <a href="#/host">Host one</a>.</p>`}`;
}

/* ---------- Views: Sign in ---------- */
async function viewSignin() {
  if (!configured) return needConfig();
  if (me) return void (location.hash = "#/me");
  let mode = "up";
  const draw = () => {
    $view.innerHTML = `
      <div class="card has-x" style="max-width:440px;margin:0 auto">${closeX("data-home")}
        <div class="tabs"><button data-m="up" class="${mode === "up" ? "active" : ""}">Join free</button><button data-m="in" class="${mode === "in" ? "active" : ""}">Sign in</button></div>
        <form id="auth-form" novalidate>
          <div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="email" required></div>
          <div class="field"><label for="pw">Password <span class="hint">${mode === "up" ? "at least 8 characters" : ""}</span></label><input id="pw" type="password" autocomplete="${mode === "up" ? "new-password" : "current-password"}" required minlength="8"></div>
          ${mode === "up" ? `<label class="check field"><input type="checkbox" id="adult"> <span>I'm 18 or over, and I agree to the <a href="#/terms" data-modal="terms">Terms of Use</a> (including the risk warning), the <a href="#/privacy" data-modal="privacy">Privacy Policy</a> and the <a href="#/about" data-modal="about">community guidelines</a>.</span></label>` : ""}
          <div id="auth-err" class="error"></div>
          <button class="btn sun" type="submit" style="width:100%">${mode === "up" ? "Create my free account" : "Sign in"}</button>
          ${mode === "in" ? `<p class="center small"><button type="button" class="linkbtn" id="forgot">Forgot password?</button></p>` : ""}
        </form>
      </div>`;
    document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => { mode = b.dataset.m; draw(); }));
    document.getElementById("forgot")?.addEventListener("click", async () => {
      const email = document.getElementById("email").value.trim();
      if (!email) return void (document.getElementById("auth-err").textContent = "Type your email first.");
      const { error } = await sb.auth.resetPasswordForEmail(email); // link returns to the Site URL set in Supabase
      document.getElementById("auth-err").textContent = error ? error.message : "";
      if (!error) toast("If that email has an account, a reset link is on its way.");
    });
    document.getElementById("auth-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("auth-err");
      const email = document.getElementById("email").value.trim();
      const password = document.getElementById("pw").value;
      errBox.textContent = "";
      if (!/^\S+@\S+\.\S+$/.test(email)) return void (errBox.textContent = "Check your email address.");
      if (password.length < 8) return void (errBox.textContent = "Password needs at least 8 characters.");
      if (mode === "up" && !document.getElementById("adult").checked) return void (errBox.textContent = "Please confirm you're 18+ and agree to the terms.");
      const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
      const res = mode === "up"
        ? await sb.auth.signUp({ email, password })
        : await sb.auth.signInWithPassword({ email, password });
      btn.disabled = false;
      if (res.error) return void (errBox.textContent = res.error.message);
      if (mode === "up" && !res.data.session) {
        $view.innerHTML = `<div class="card empty" style="max-width:440px;margin:0 auto"><h2>Check your email</h2><p>We sent a link to <strong>${esc(email)}</strong>. Click it to finish joining.</p></div>`;
        return;
      }
      await loadMe();
      location.hash = profile ? "#/" : "#/me";
    });
  };
  draw();
}

/* ---------- Views: About ---------- */
function aboutHtml() {
  return `
    <article class="card stack" style="max-width:720px;margin:0 auto">
      <h1>How ${esc(APP)} works</h1>
      <p>${esc(APP)} is a free skill swap for exercise. Everyone knows something worth sharing: how to swing a kettlebell safely, fix your running form, get through the surf, hold a handstand. Here, neighbours teach each other in local parks, for free.</p>
      <ol>
        <li><strong>Join free</strong> and add your suburb, what you can teach and what you want to learn.</li>
        <li><strong>Find a session</strong> near you and tap "I'm in".</li>
        <li><strong>Host your own</strong>: pick a park, a time and a level. Your neighbours will see it.</li>
      </ol>
      <h2>Community guidelines</h2>
      <ul>
        <li><strong>Always free.</strong> No charging, selling or recruiting for paid classes.</li>
        <li><strong>Public places only.</strong> Parks, beaches, ovals and other open public spaces.</li>
        <li><strong>Be honest about your level.</strong> Share what you know; you don't need to be a pro, but don't claim qualifications you don't have.</li>
        <li><strong>Look after each other.</strong> Warm up, offer easier options, and stop if anyone is hurt or unwell.</li>
        <li><strong>Be kind and inclusive.</strong> All bodies, ages (18+), backgrounds and abilities are welcome.</li>
        <li><strong>Women-only sessions.</strong> Hosts can mark a session as women only, to give women a comfortable space to train. These are open to ${WOMEN_WHO}. Please respect them, and don't question anyone about their eligibility.</li>
      </ul>
      <h2>Staying safe</h2>
      <ul>
        <li>Everyone takes part at their own risk. Check with a doctor if you have any health concerns.</li>
        <li>Tell someone where you're going, and bring water, sunscreen and a hat.</li>
        <li>Hosts are community members, not ${esc(APP)} staff, and aren't checked or certified by us.</li>
        <li>In an emergency, call <strong>000</strong>.</li>
      </ul>
    </article>`;
}


/* ---------- Views: Terms & Privacy ---------- */
const LEGAL_UPDATED = "17 December 2026";
const contactLine = () => CFG.contactEmail
  ? `email <a href="mailto:${esc(CFG.contactEmail)}">${esc(CFG.contactEmail)}</a>`
  : "use the contact details we publish on this site";

function termsHtml() {
  return `
    <article class="card stack" style="max-width:760px;margin:0 auto">
      <h1>Terms of Use</h1>
      <p class="muted small">Last updated ${LEGAL_UPDATED}</p>
      <p>${esc(APP)} ("we", "us") is a free, volunteer-run website that helps people in Australia find each other to share exercise skills. By creating an account or using the site you agree to these terms. Please read them, especially the risk warning.</p>

      <h2>1. Risk warning</h2>
      <div class="notice"><strong>Exercise and outdoor activities carry a risk of injury, illness and, rarely, death.</strong> Sessions listed here are organised and run by members of the public, not by ${esc(APP)}. We do not check, supervise, train, qualify, insure or vet hosts, participants, locations or activities. You take part entirely at your own risk and choice. If you have any health condition or doubt about your fitness, get medical advice before taking part.</div>

      <h2>2. Who can use the site</h2>
      <p>You must be 18 or over and live in, or be visiting, Australia. You are responsible for keeping your login details safe and for everything done through your account.</p>

      <h2>3. What we do and don't do</h2>
      <ul>
        <li>We provide a free noticeboard. We are not a party to any arrangement between members, and we don't employ or endorse hosts.</li>
        <li>Hosts are not certified by us. Unless a host says otherwise, assume they are an enthusiast, not a qualified instructor.</li>
        <li>We may remove content or accounts, or change or stop the site, at any time without notice.</li>
        <li>The site may show sponsored or advertising content. It will always be clearly labelled as sponsored or advertising, and we don't endorse advertised products or services.</li>
      </ul>

      <h2>4. Your responsibilities</h2>
      <ul>
        <li>Follow the <a href="#/about">community guidelines</a>: sessions are free, held in public places, and run safely for the stated level.</li>
        <li>Only take part in activities within your own ability, and stop if you feel unwell or unsafe.</li>
        <li>Hosts: describe sessions honestly, check the location is suitable and allowed (some councils need a permit for group fitness in parks), warn participants of known risks, and consider your own public liability insurance.</li>
        <li>Don't post anything unlawful, misleading, offensive, discriminatory or that you don't have the right to share, and don't use the site to sell or advertise.</li>
        <li>Don't misuse other members' information, harass anyone, or try to break or overload the site.</li>
        <li>Women-only sessions are open to ${WOMEN_WHO}. Only join one if that includes you. Hosts must not exclude or question anyone who is eligible.</li>
      </ul>

      <h2>5. Liability</h2>
      <p>Nothing in these terms excludes, restricts or modifies any right or remedy you have under the Australian Consumer Law or any other law that cannot be excluded.</p>
      <p>Subject to that, and to the full extent the law allows: the site is provided "as is" for free; we make no promises that it will be accurate, available or error-free; and we are not liable for any injury, loss or damage arising from sessions, from dealings between members, or from your use of the site. Where our liability can't be excluded but can be limited, it is limited to supplying the service again.</p>
      <p>You agree that you are responsible for, and will cover reasonable losses caused by, your own breach of these terms or unlawful conduct.</p>

      <h2>6. Your content</h2>
      <p>You keep ownership of what you post. You give us permission to display it on the site so the service can work. You can delete your profile at any time from your profile page.</p>

      <h2>7. Changes</h2>
      <p>We may update these terms. If we make a significant change we'll show a notice on the site. Continuing to use the site means you accept the updated terms.</p>

      <h2>8. Law</h2>
      <p>These terms are governed by the laws of New South Wales, Australia, and you agree to the non-exclusive jurisdiction of its courts.</p>

      <h2>9. Contact and reporting</h2>
      <p>To report a safety concern, inappropriate content or a problem, ${contactLine()}. In an emergency, call <strong>000</strong>.</p>
    </article>`;
}

function privacyHtml() {
  return `
    <article class="card stack" style="max-width:760px;margin:0 auto">
      <h1>Privacy Policy</h1>
      <p class="muted small">Last updated ${LEGAL_UPDATED}</p>
      <p>${esc(APP)} respects your privacy and aims to handle personal information in line with the Australian Privacy Principles in the <em>Privacy Act 1988</em> (Cth). This policy explains what we collect and why.</p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Account details:</strong> your email address and password (stored securely by our sign-in provider; we never see your password).</li>
        <li><strong>Profile:</strong> your first name or nickname, suburb, skills you can teach and want to learn, and an optional short bio.</li>
        <li><strong>Activity:</strong> sessions you host and sessions you RSVP to.</li>
        <li><strong>Location:</strong> if you tap "Near me", your browser shares your approximate location once so we can find your nearest suburb. We don't store your exact position.</li>
      </ul>

      <h2>What other members can see</h2>
      <p>Your name or nickname, suburb, skills, bio, the sessions you host and the sessions you're going to are visible to anyone using the site. <strong>Your email address is never shown.</strong> Please don't put your phone number, address or other private details in your profile or sessions.</p>

      <h2>How we use it</h2>
      <p>Only to run the site: to show sessions and members near you, manage sign-in and RSVPs, keep the community safe, and contact you about your account. We don't sell your information, and we don't use it for advertising.</p>

      <h2>Where it's stored</h2>
      <p>Data is stored with our service providers: Supabase (database and sign-in, hosted in Sydney, Australia) and GitHub Pages (website hosting, which may log visitors' IP addresses). These providers may process data overseas under their own privacy terms. The site stores your chosen suburb and sign-in session in your own browser.</p>

      <h2>Your choices</h2>
      <ul>
        <li>You can view and edit your profile at any time.</li>
        <li>You can delete your profile, sessions and RSVPs yourself from your profile page. To have your sign-in account (email) removed as well, contact us.</li>
        <li>You can ask for a copy of, or a correction to, the information we hold about you.</li>
      </ul>

      <h2>Security</h2>
      <p>We use reasonable steps to protect your information, including encrypted connections and database rules that let members change only their own information. No online service is completely secure.</p>

      <h2>Questions or complaints</h2>
      <p>To ask a question or make a privacy complaint, ${contactLine()}. We'll respond within 30 days. If you're not satisfied, you can contact the Office of the Australian Information Commissioner at <a href="https://www.oaic.gov.au" rel="noopener" target="_blank">oaic.gov.au</a>.</p>
    </article>`;
}


/* Info pages: shown as a page (with a back button) or, from a form, as a closable pop-up. */
const INFO = { about: () => aboutHtml(), terms: () => termsHtml(), privacy: () => privacyHtml() };
const closeX = (attr) => `<button type="button" class="close-x" ${attr} aria-label="Close" title="Close">×</button>`;
const infoPage = (html) => `<div class="info-page">${closeX("data-back")}${html}</div>`;
async function viewAbout() { $view.innerHTML = infoPage(aboutHtml()); }
async function viewTerms() { $view.innerHTML = infoPage(termsHtml()); }
async function viewPrivacy() { $view.innerHTML = infoPage(privacyHtml()); }

function openInfo(kind) {
  closeInfo();
  const wrap = document.createElement("div");
  wrap.className = "modal-backdrop"; wrap.id = "info-modal";
  wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(kind)}">
    ${closeX("data-close")}
    <div class="modal-body">${INFO[kind]()}</div></div>`;
  document.body.appendChild(wrap);
  document.body.style.overflow = "hidden";
  wrap.querySelector("[data-close]").focus();
}
function closeInfo() {
  const m = document.getElementById("info-modal");
  if (m) { m.remove(); document.body.style.overflow = ""; }
}
document.addEventListener("click", (e) => {
  const open = e.target.closest("a[data-modal]");
  if (open) { e.preventDefault(); return openInfo(open.dataset.modal); }
  if (e.target.closest("[data-close]") || e.target.id === "info-modal") return closeInfo();
  if (e.target.closest("#info-modal a[href^='#/']")) return closeInfo();
  if (e.target.closest("[data-home]")) { location.hash = "#/"; return; }
  if (e.target.closest("[data-back]")) { if (pagesSeen > 1) history.back(); else location.hash = "#/"; }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeInfo(); });

/* ---------- Boot ---------- */
(async function boot() {
  if (!configured) { $banner.hidden = false; $banner.textContent = "Preview mode: the database isn't connected yet."; }
  if (sb) {
    sb.auth.onAuthStateChange((event, session) => {
      // Only re-render when the signed-in person actually changes (tab refocus also fires SIGNED_IN).
      const uid = session?.user?.id || null;
      if ((event === "SIGNED_IN" || event === "SIGNED_OUT") && uid !== (me?.id || null))
        setTimeout(async () => { await loadMe(); router(); }, 0);
      if (event === "PASSWORD_RECOVERY") setTimeout(async () => {
        const pw = prompt("Choose a new password (at least 8 characters):");
        if (pw && pw.length >= 8) { const { error } = await sb.auth.updateUser({ password: pw }); toast(error ? error.message : "Password updated."); }
      }, 0);
    });
    await loadMe();
  }
  loadSuburbs();
  router();
})();
