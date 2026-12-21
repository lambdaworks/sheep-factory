ALTER TABLE remote_permissions ADD COLUMN manage INTEGER NOT NULL DEFAULT 0 CHECK(manage IN (0,1));
ALTER TABLE project_destinations ADD COLUMN herdr_id TEXT;
ALTER TABLE project_destinations ADD COLUMN herdr_target TEXT;
ALTER TABLE project_destinations ADD COLUMN checkout TEXT;

CREATE TABLE runner_queue (
 project_id TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
 request_id TEXT NOT NULL,
 run_id TEXT NOT NULL,
 controller TEXT NOT NULL,
 choice TEXT,
 request TEXT NOT NULL CHECK(json_valid(request)),
 assignment TEXT CHECK(json_valid(assignment)),
 receipt TEXT CHECK(json_valid(receipt)),
 updated INTEGER NOT NULL,
 PRIMARY KEY(project_id,request_id),
 UNIQUE(project_id,run_id)
) STRICT;
