-- D1 database "prompt-check" (binding DB on the wolfejam.dev Pages project). Applied 2026-12-06.
CREATE TABLE IF NOT EXISTS responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  survey TEXT NOT NULL,
  received_at TEXT NOT NULL,
  name TEXT,
  contact TEXT,
  background TEXT,
  answers TEXT NOT NULL,        -- JSON: {"1": "Yes"|"Borderline"|"No", "n1": "note", ...}
  overall TEXT,
  answered INTEGER NOT NULL,
  ua_kind TEXT,                 -- browser | automated | trap (bot-trap field filled; kept, not counted)
  client_id TEXT,               -- random id kept in the reader's browser: an update replaces their row
  updated_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS responses_survey_client ON responses(survey, client_id);
