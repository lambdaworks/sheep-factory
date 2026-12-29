CREATE TABLE mcp_approvals(
 project_id TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
 server TEXT NOT NULL,
 digest TEXT NOT NULL,
 approved_at INTEGER NOT NULL,
 PRIMARY KEY(project_id,server)
) STRICT;
CREATE TABLE mcp_probes(
 project_id TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
 server TEXT NOT NULL,
 digest TEXT NOT NULL,
 ok INTEGER NOT NULL CHECK(ok IN(0,1)),
 state TEXT NOT NULL,
 detail TEXT NOT NULL,
 tools TEXT NOT NULL CHECK(json_valid(tools)),
 probed_at INTEGER NOT NULL,
 PRIMARY KEY(project_id,server)
) STRICT;
