CREATE TABLE benchmark_events (
  project_id TEXT NOT NULL,
  experiment TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('plan','trial','cancel','finish')),
  ordinal INTEGER NOT NULL,
  occurred TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  digest TEXT NOT NULL,
  PRIMARY KEY(project_id,experiment,kind,ordinal)
) STRICT;
CREATE TRIGGER immutable_benchmark_update BEFORE UPDATE ON benchmark_events
BEGIN SELECT RAISE(ABORT,'immutable benchmark event'); END;
CREATE TRIGGER immutable_benchmark_delete BEFORE DELETE ON benchmark_events
BEGIN SELECT RAISE(ABORT,'immutable benchmark event'); END;
