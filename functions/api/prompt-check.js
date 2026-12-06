// wolfejam.dev/api/prompt-check: stores one prompt-check response in D1 (binding DB), and returns the tally.
// POST: {survey, name?, contact?, background?, answers: {"1": "Yes"|"Borderline"|"No", ..., "n1": "note"}, overall?, website?}
// GET:  {survey, responses, prompts: {"1": {"Yes": n, "Borderline": n, "No": n}, ...}}  (counts only, never text)
const SURVEYS = { "pydantic-v2.1": ["1", "2", "3", "4", "5", "6", "7", "8"] };
const PICKS = ["Yes", "Borderline", "No"];
const MAX = 2000;
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const clip = (v) => (typeof v === "string" ? v.trim().slice(0, MAX) : "");

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "storage not configured" }, 503);
  if ((request.headers.get("content-length") | 0) > 40000) return json({ ok: false, error: "too large" }, 413);
  let b;
  try { b = await request.json(); } catch { return json({ ok: false, error: "bad json" }, 400); }
  const ids = SURVEYS[b.survey];
  if (!ids) return json({ ok: false, error: "unknown survey" }, 400);
  if (clip(b.website)) return json({ ok: true });            // honeypot: bots fill hidden fields
  const a = b.answers && typeof b.answers === "object" ? b.answers : {};
  const answers = {};
  let answered = 0;
  for (const id of ids) {
    if (PICKS.includes(a[id])) { answers[id] = a[id]; answered++; }
    const note = clip(a["n" + id]);
    if (note) answers["n" + id] = note;
  }
  if (!answered) return json({ ok: false, error: "no answers" }, 400);
  const ua = request.headers.get("user-agent") || "";
  const uaKind = /bot|crawl|spider|curl|python|httpx|node-fetch|go-http/i.test(ua) ? "automated" : "browser";
  const r = await env.DB.prepare(
    "INSERT INTO responses (survey, received_at, name, contact, background, answers, overall, answered, ua_kind) VALUES (?,?,?,?,?,?,?,?,?)"
  ).bind(b.survey, new Date().toISOString(), clip(b.name), clip(b.contact), clip(b.background), JSON.stringify(answers), clip(b.overall), answered, uaKind).run();
  return json({ ok: true, id: r.meta.last_row_id });
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: "storage not configured" }, 503);
  const survey = new URL(request.url).searchParams.get("survey") || "pydantic-v2.1";
  const ids = SURVEYS[survey];
  if (!ids) return json({ ok: false, error: "unknown survey" }, 400);
  const { results } = await env.DB.prepare("SELECT answers FROM responses WHERE survey = ?").bind(survey).all();
  const prompts = Object.fromEntries(ids.map((id) => [id, { Yes: 0, Borderline: 0, No: 0 }]));
  for (const row of results) {
    let a = {};
    try { a = JSON.parse(row.answers); } catch {}
    for (const id of ids) if (PICKS.includes(a[id])) prompts[id][a[id]]++;
  }
  return json({ ok: true, survey, responses: results.length, prompts });
}
