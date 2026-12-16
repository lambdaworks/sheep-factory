CREATE TABLE project_settings(
 project_id TEXT PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
 identity TEXT NOT NULL,
 counts INTEGER NOT NULL DEFAULT 0 CHECK(counts IN(0,1))
) STRICT;
CREATE TABLE machine_limits(machine TEXT PRIMARY KEY, capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 32)) STRICT;

CREATE TABLE schedules(
 project_id TEXT NOT NULL REFERENCES projects,
 id TEXT NOT NULL, spec TEXT NOT NULL CHECK(json_valid(spec)),
 enabled INTEGER NOT NULL DEFAULT 0, cursor INTEGER NOT NULL,
 PRIMARY KEY(project_id,id)
) STRICT;
CREATE TABLE occurrences(
 project_id TEXT NOT NULL,id TEXT NOT NULL, instant INTEGER NOT NULL,
 status TEXT NOT NULL, detail TEXT NOT NULL, run_id TEXT,
 PRIMARY KEY(project_id,id,instant),
 FOREIGN KEY(project_id,id) REFERENCES schedules
) STRICT;
CREATE UNIQUE INDEX one_pending ON occurrences(project_id,id) WHERE status='pending';
CREATE TABLE destinations(
 machine TEXT NOT NULL, name TEXT NOT NULL, target TEXT NOT NULL,
 identity TEXT NOT NULL, project TEXT NOT NULL, cached TEXT,
 PRIMARY KEY(machine,name)
) STRICT;
CREATE TABLE remote_permissions(
 project_id TEXT PRIMARY KEY REFERENCES projects,
 identity TEXT NOT NULL, access TEXT NOT NULL CHECK(access IN ('read','start'))
) STRICT;
