CREATE TABLE projects (
  project_id TEXT PRIMARY KEY,
  machine TEXT NOT NULL,
  root TEXT NOT NULL,
  UNIQUE(machine, root)
) STRICT;

CREATE TABLE tasks (
  project_id TEXT NOT NULL REFERENCES projects,
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY(project_id, task_id)
) STRICT;

CREATE TABLE runs (
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  state TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
  updated TEXT NOT NULL,
  PRIMARY KEY(project_id, run_id),
  FOREIGN KEY(project_id, task_id) REFERENCES tasks
) STRICT;

CREATE TABLE executions (
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  execution_id TEXT NOT NULL UNIQUE,
  generation INTEGER NOT NULL,
  stage TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  input_digest TEXT NOT NULL,
  address TEXT,
  outcome TEXT NOT NULL,
  started TEXT NOT NULL,
  updated TEXT NOT NULL,
  PRIMARY KEY(project_id, run_id),
  FOREIGN KEY(project_id, run_id) REFERENCES runs
) STRICT;

CREATE TABLE leases (
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  owner TEXT NOT NULL,
  pid INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  PRIMARY KEY(project_id,run_id),
  FOREIGN KEY(project_id,run_id) REFERENCES runs
) STRICT;

CREATE TABLE events (
  project_id TEXT NOT NULL REFERENCES projects,
  run_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  type TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  occurred TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  PRIMARY KEY(project_id,run_id,sequence)
) STRICT;

CREATE TRIGGER immutable_event_update BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT, 'immutable event'); END;
CREATE TRIGGER immutable_event_delete BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT, 'immutable event'); END;

CREATE TABLE receipts (
  project_id TEXT NOT NULL REFERENCES projects,
  request_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  response TEXT CHECK(json_valid(response)),
  PRIMARY KEY(project_id,request_id)
) STRICT;

CREATE TABLE artifacts (
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  digest TEXT NOT NULL,
  size INTEGER NOT NULL,
  redaction TEXT NOT NULL,
  PRIMARY KEY(project_id,run_id,kind),
  FOREIGN KEY(project_id,run_id) REFERENCES runs
) STRICT;
CREATE INDEX by_digest ON artifacts(digest);

CREATE TABLE cleanup_log (
  occurred TEXT NOT NULL,
  digest TEXT NOT NULL
) STRICT;
