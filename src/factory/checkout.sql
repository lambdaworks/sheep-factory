CREATE TABLE factory_checkout (
  project_id TEXT PRIMARY KEY REFERENCES projects,
  folder TEXT NOT NULL,
  saved TEXT NOT NULL,
  unactivated INTEGER NOT NULL DEFAULT 0 CHECK(unactivated IN (0,1)),
  decision TEXT CHECK(json_valid(decision)),
  FOREIGN KEY(project_id,saved) REFERENCES factory_revisions
) STRICT;

-- An unrelated later import must never redirect saves.
INSERT INTO factory_checkout(project_id,folder,saved)
SELECT b.project_id, substr(i.source,length(p.root)+2), i.revision
FROM factory_bindings b JOIN projects p USING(project_id)
JOIN factory_imports i ON i.rowid=(
  SELECT min(f.rowid) FROM factory_imports f
  WHERE f.project_id=b.project_id AND f.starter_destination IS NULL
    AND f.revision=coalesce((SELECT previous FROM revision_events e
      WHERE e.project_id=b.project_id AND e.generation=2 AND e.kind!='reject'), b.revision)
)
WHERE i.source=p.root OR substr(i.source,1,length(p.root)+1)=p.root||'/';
