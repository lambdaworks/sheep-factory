CREATE TABLE factory_roots (
  project_id TEXT PRIMARY KEY,
  directory TEXT NOT NULL,
  revision TEXT NOT NULL,
  FOREIGN KEY(project_id,revision) REFERENCES factory_revisions
) STRICT;
