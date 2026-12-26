-- Run as migration owner. Grant only these table privileges to the existing match service role.
CREATE TABLE IF NOT EXISTS pen_fight_ranked.challenge_state (
  id integer PRIMARY KEY CHECK (id = 1),
  data jsonb NOT NULL
);
ALTER TABLE pen_fight_ranked.challenge_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pen_fight_ranked.challenge_state FROM PUBLIC, anon, authenticated;
-- Replace pen_fight_service with the actual role if it is different.
-- GRANT SELECT, INSERT, UPDATE ON pen_fight_ranked.challenge_state TO pen_fight_service;
-- CREATE POLICY challenge_backend ON pen_fight_ranked.challenge_state TO pen_fight_service USING (true) WITH CHECK (true);
