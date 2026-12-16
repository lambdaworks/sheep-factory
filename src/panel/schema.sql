CREATE TABLE delivery_coordinators (
  project_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  pid INTEGER,
  PRIMARY KEY(project_id,run_id),
  FOREIGN KEY(project_id,run_id) REFERENCES deliveries
) STRICT;
