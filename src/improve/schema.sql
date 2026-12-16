CREATE TABLE improvement_events (
 project_id TEXT NOT NULL,
 revision TEXT NOT NULL,
 proposal TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('draft','comparison','rejection')),
 digest TEXT NOT NULL,
 occurred TEXT NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 PRIMARY KEY(project_id,proposal,kind,digest),
 FOREIGN KEY(project_id,revision) REFERENCES factory_revisions
) STRICT;
CREATE UNIQUE INDEX one_improvement_decision ON improvement_events(project_id,proposal,kind)
 WHERE kind IN ('draft','rejection');
CREATE TRIGGER immutable_improvement_update BEFORE UPDATE ON improvement_events
BEGIN SELECT RAISE(ABORT,'immutable improvement event'); END;
CREATE TRIGGER immutable_improvement_delete BEFORE DELETE ON improvement_events
BEGIN SELECT RAISE(ABORT,'immutable improvement event'); END;
