CREATE TABLE revision_events (
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('approve','undo','reject')),
  proposal TEXT NOT NULL,
  generation INTEGER NOT NULL CHECK(generation>0 OR (kind='reject' AND generation=0)),
  previous TEXT NOT NULL,
  revision TEXT NOT NULL,
  digest TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  PRIMARY KEY(project_id,digest),
  FOREIGN KEY(project_id,previous) REFERENCES factory_revisions,
  FOREIGN KEY(project_id,revision) REFERENCES factory_revisions
) STRICT;
CREATE UNIQUE INDEX revision_decision ON revision_events(project_id,proposal) WHERE kind IN ('approve','reject');
CREATE UNIQUE INDEX revision_switch ON revision_events(project_id,generation) WHERE kind IN ('approve','undo');
CREATE TRIGGER immutable_revision_update BEFORE UPDATE ON revision_events
BEGIN SELECT RAISE(ABORT,'immutable revision event'); END;
CREATE TRIGGER immutable_revision_delete BEFORE DELETE ON revision_events
BEGIN SELECT RAISE(ABORT,'immutable revision event'); END;
