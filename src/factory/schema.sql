CREATE TABLE factory_revisions (
  project_id TEXT NOT NULL REFERENCES projects,
  digest TEXT NOT NULL,
  parent TEXT,
  source_digest TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  imported TEXT NOT NULL,
  PRIMARY KEY(project_id,digest),
  FOREIGN KEY(project_id,parent) REFERENCES factory_revisions
) STRICT;

CREATE TABLE factory_files (
  project_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  path TEXT NOT NULL,
  digest TEXT NOT NULL,
  PRIMARY KEY(project_id,revision,path),
  FOREIGN KEY(project_id,revision) REFERENCES factory_revisions
) STRICT;

CREATE TABLE factory_imports (
  project_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  source TEXT NOT NULL,
  imported TEXT NOT NULL,
  FOREIGN KEY(project_id,revision) REFERENCES factory_revisions
) STRICT;

CREATE TABLE factory_bindings (
  project_id TEXT PRIMARY KEY,
  revision TEXT NOT NULL,
  generation INTEGER NOT NULL,
  activated TEXT NOT NULL,
  FOREIGN KEY(project_id,revision) REFERENCES factory_revisions
) STRICT;

CREATE TABLE run_revisions (
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  PRIMARY KEY(project_id,run_id),
  FOREIGN KEY(project_id,run_id) REFERENCES runs ON DELETE CASCADE,
  FOREIGN KEY(project_id,revision) REFERENCES factory_revisions
) STRICT;

CREATE TRIGGER immutable_factory_revision BEFORE UPDATE ON factory_revisions
BEGIN SELECT RAISE(ABORT, 'immutable factory revision'); END;
CREATE TRIGGER immutable_factory_file BEFORE UPDATE ON factory_files
BEGIN SELECT RAISE(ABORT, 'immutable factory file'); END;
