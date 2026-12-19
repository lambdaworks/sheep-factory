CREATE TABLE project_destinations (
  project_id TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
  machine TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (project_id, machine, name),
  FOREIGN KEY (machine, name) REFERENCES destinations(machine, name) ON DELETE CASCADE
) STRICT;
