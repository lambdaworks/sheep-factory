CREATE TABLE generated_changes(
 project_id TEXT NOT NULL, baseline TEXT NOT NULL, candidate TEXT NOT NULL,
 source TEXT NOT NULL, evidence TEXT NOT NULL CHECK(json_valid(evidence)),
 PRIMARY KEY(project_id,baseline,candidate,source),
 FOREIGN KEY(project_id,baseline) REFERENCES factory_revisions,
 FOREIGN KEY(project_id,candidate) REFERENCES factory_revisions
) STRICT;
