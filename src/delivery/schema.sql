CREATE TABLE deliveries (
  project_id TEXT NOT NULL REFERENCES projects,
  run_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  version INTEGER NOT NULL,
  state TEXT NOT NULL,
  updated TEXT NOT NULL,
  PRIMARY KEY(project_id,run_id),
  FOREIGN KEY (project_id,revision) REFERENCES factory_revisions
) STRICT;
CREATE UNIQUE INDEX delivery_writer ON deliveries(project_id)
WHERE state NOT IN ('accepted','discarded','canceled','failed');

CREATE TABLE delivery_events (
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  event TEXT NOT NULL,
  occurred TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
  PRIMARY KEY(project_id,run_id,version),
  FOREIGN KEY(project_id,run_id) REFERENCES deliveries
) STRICT;
CREATE TRIGGER immutable_delivery_update BEFORE UPDATE ON delivery_events
BEGIN SELECT RAISE(ABORT,'immutable delivery event'); END;
CREATE TRIGGER immutable_delivery_delete BEFORE DELETE ON delivery_events
BEGIN SELECT RAISE(ABORT,'immutable delivery event'); END;

CREATE TABLE delivery_evidence (
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  stage TEXT NOT NULL,
  digest TEXT NOT NULL,
  PRIMARY KEY(project_id,run_id,attempt,stage),
  FOREIGN KEY(project_id,run_id) REFERENCES deliveries
) STRICT;
