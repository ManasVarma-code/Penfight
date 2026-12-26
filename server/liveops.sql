BEGIN;
CREATE SCHEMA IF NOT EXISTS pen_fight_live;
REVOKE ALL ON SCHEMA pen_fight_live FROM PUBLIC;
CREATE TABLE IF NOT EXISTS pen_fight_live.releases (
  revision integer PRIMARY KEY CHECK (revision > 0),
  created bigint NOT NULL,
  data jsonb NOT NULL
);
REVOKE ALL ON TABLE pen_fight_live.releases FROM PUBLIC;
-- Grant only USAGE on this schema and SELECT, INSERT on releases to the service role.
COMMIT;
