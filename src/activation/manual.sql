CREATE TABLE revision_events_next (
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('approve','undo','reject','manual','restore')),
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
INSERT INTO revision_events_next SELECT * FROM revision_events ORDER BY rowid;
DROP TABLE revision_events;
ALTER TABLE revision_events_next RENAME TO revision_events;
CREATE UNIQUE INDEX revision_decision ON revision_events(project_id,proposal) WHERE kind IN ('approve','reject');
CREATE UNIQUE INDEX revision_switch ON revision_events(project_id,generation) WHERE kind IN ('approve','undo','manual','restore');
CREATE TRIGGER immutable_revision_update BEFORE UPDATE ON revision_events
BEGIN SELECT RAISE(ABORT,'immutable revision event'); END;
CREATE TRIGGER immutable_revision_delete BEFORE DELETE ON revision_events
BEGIN SELECT RAISE(ABORT,'immutable revision event'); END;

CREATE TABLE factory_drafts (
  project_id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  token TEXT NOT NULL,
  edits TEXT NOT NULL CHECK(json_valid(edits)),
  FOREIGN KEY(project_id,source) REFERENCES factory_revisions
) STRICT;
