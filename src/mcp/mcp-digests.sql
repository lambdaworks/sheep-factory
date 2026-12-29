CREATE TABLE mcp_approvals_next(
 project_id TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
 server TEXT NOT NULL,
 digest TEXT NOT NULL,
 approved_at INTEGER NOT NULL,
 PRIMARY KEY(project_id,server,digest)
) STRICT;
INSERT INTO mcp_approvals_next SELECT project_id,server,digest,approved_at FROM mcp_approvals;
DROP TABLE mcp_approvals;
ALTER TABLE mcp_approvals_next RENAME TO mcp_approvals;
CREATE TABLE mcp_probes_next(
 project_id TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
 server TEXT NOT NULL,
 digest TEXT NOT NULL,
 ok INTEGER NOT NULL CHECK(ok IN(0,1)),
 state TEXT NOT NULL,
 detail TEXT NOT NULL,
 tools TEXT NOT NULL CHECK(json_valid(tools)),
 probed_at INTEGER NOT NULL,
 PRIMARY KEY(project_id,server,digest)
) STRICT;
INSERT INTO mcp_probes_next SELECT project_id,server,digest,ok,state,detail,tools,probed_at FROM mcp_probes;
DROP TABLE mcp_probes;
ALTER TABLE mcp_probes_next RENAME TO mcp_probes;
