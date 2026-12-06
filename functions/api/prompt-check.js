// wolfejam.dev/api/prompt-check: stores one prompt-check response in D1 (binding DB; schema in db/prompt-check-schema.sql).
// POST (JSON, same origin): {survey, cid, name?, contact?, background?, answers: {"1": "Yes"|"Borderline"|"No", "n1": "note", ...}, overall?, hp_extra?}
//   A second POST with the same cid replaces that reader's earlier answers (an update, not a second response).
// GET: {survey, responses, prompts: {"1": {"Yes": n, "Borderline": n, "No": n}, ...}}: counts from browser submissions only, never text.
const SURVEYS = { "pydantic-v2.1": ["1", "2", "3", "4", "5", "6", "7", "8"] };
const PICKS = ["Yes", "Borderline", "No"];
const MAX = 2000, MAX_BODY = 40000;
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const clip = (v) => (typeof v === "string" ? v.trim().slice(0, MAX) : "");
const idsFor = (s) => (typeof s === "string" && Object.hasOwn(SURVEYS, s) ? SURVEYS[s] : null);

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "storage not configured" }, 503);
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return json({ ok: false, error: "json only" }, 415);
  const origin = request.headers.get("origin");   // every browser sends Origin on a fetch POST
  try { if (!origin || new URL(origin).host !== new URL(request.url).host) return json({ ok: false, error: "wrong origin" }, 403); }
  catch { return json({ ok: false, error: "wrong origin" }, 403); }
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ ok: false, error: "too large" }, 413);
  let b;
  try { b = JSON.parse(raw); } catch { return json({ ok: false, error: "bad json" }, 400); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return json({ ok: false, error: "bad body" }, 400);
  const ids = idsFor(b.survey);
  if (!ids) return json({ ok: false, error: "unknown survey" }, 400);
  const a = b.answers && typeof b.answers === "object" && !Array.isArray(b.answers) ? b.answers : {};
  const answers = {};
  let answered = 0;
  for (const id of ids) {
    if (PICKS.includes(a[id])) { answers[id] = a[id]; answered++; }
    const note = clip(a["n" + id]);
    if (note) answers["n" + id] = note;
  }
  if (!answered) return json({ ok: false, error: "no answers" }, 400);
  const ua = request.headers.get("user-agent") || "";
  const kind = clip(b.hp_extra) ? "trap" : /(?<!cu)bot\b|bot\/|crawl|spider|curl\/|python|httpx|node-fetch|go-http/i.test(ua) ? "automated" : "browser";
  const cid = typeof b.cid === "string" && /^[A-Za-z0-9-]{8,64}$/.test(b.cid) ? b.cid : null;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO responses (survey, received_at, name, contact, background, answers, overall, answered, ua_kind, client_id)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(survey, client_id) DO UPDATE SET name=excluded.name, contact=excluded.contact, background=excluded.background,
       answers=excluded.answers, overall=excluded.overall, answered=excluded.answered, ua_kind=excluded.ua_kind, updated_at=?`
  ).bind(b.survey, now, clip(b.name), clip(b.contact), clip(b.background), JSON.stringify(answers), clip(b.overall), answered, kind, cid, now).run();
  return json({ ok: true, answered, ref: cid ? cid.slice(0, 8) : null });
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "storage not configured" }, 503);
  const survey = new URL(request.url).searchParams.get("survey") || "pydantic-v2.1";
  const ids = idsFor(survey);
  if (!ids) return json({ ok: false, error: "unknown survey" }, 400);
  const { results } = await env.DB.prepare("SELECT answers FROM responses WHERE survey = ? AND ua_kind = 'browser'").bind(survey).all();
  const prompts = Object.fromEntries(ids.map((id) => [id, { Yes: 0, Borderline: 0, No: 0 }]));
  for (const row of results) {
    let a = {};
    try { a = JSON.parse(row.answers); } catch {}
    for (const id of ids) if (PICKS.includes(a[id])) prompts[id][a[id]]++;
  }
  return json({ ok: true, survey, responses: results.length, prompts }, 200);
}
