CREATE TABLE factory_disconnects (
  project_id TEXT PRIMARY KEY REFERENCES projects,
  generation INTEGER NOT NULL CHECK(generation > 0),
  folder TEXT NOT NULL,
  request_id TEXT NOT NULL,
  setup_revision TEXT,
  FOREIGN KEY(project_id,setup_revision) REFERENCES factory_revisions
) STRICT;
