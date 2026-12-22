CREATE TABLE live_events (
  project_id TEXT NOT NULL,
  experiment TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('plan','authorize','claim','answer','trial','cancel','finish')),
  ordinal INTEGER NOT NULL,
  occurred TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  digest TEXT NOT NULL,
  PRIMARY KEY(project_id,experiment,kind,ordinal)
) STRICT;
CREATE TRIGGER immutable_live_update BEFORE UPDATE ON live_events
BEGIN SELECT RAISE(ABORT,'immutable live event'); END;
CREATE TRIGGER immutable_live_delete BEFORE DELETE ON live_events
BEGIN SELECT RAISE(ABORT,'immutable live event'); END;
