CREATE TABLE quality_events (
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('shadow','task','requested','started','correction','cost')),
  subject TEXT NOT NULL,
  occurred TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  PRIMARY KEY(project_id,run_id,kind,subject),
  FOREIGN KEY(project_id,run_id,version) REFERENCES delivery_events
) STRICT;
CREATE TRIGGER immutable_quality_update BEFORE UPDATE ON quality_events
BEGIN SELECT RAISE(ABORT,'immutable quality event'); END;
CREATE TRIGGER immutable_quality_delete BEFORE DELETE ON quality_events
BEGIN SELECT RAISE(ABORT,'immutable quality event'); END;
