CREATE TABLE event_grants(
 project_id TEXT NOT NULL REFERENCES projects,
 trigger_id TEXT NOT NULL, review TEXT NOT NULL,
 grant_id BLOB NOT NULL DEFAULT (randomblob(16)),
 PRIMARY KEY(project_id,trigger_id)
) STRICT;

-- Freeze the first routing decision, including an event with no matches.
CREATE TABLE event_intake(
 project_id TEXT NOT NULL REFERENCES projects,
 delivery_id TEXT NOT NULL, event TEXT NOT NULL,
 PRIMARY KEY(project_id,delivery_id)
) STRICT;

CREATE TABLE event_deliveries(
 project_id TEXT NOT NULL, delivery_id TEXT NOT NULL, automation TEXT NOT NULL,
 trigger_id TEXT NOT NULL, review TEXT NOT NULL, generation INTEGER NOT NULL,
 instant INTEGER NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL, run_id TEXT,
 FOREIGN KEY(project_id,delivery_id) REFERENCES event_intake
) STRICT;
CREATE UNIQUE INDEX event_original ON event_deliveries(project_id,delivery_id,automation)
 WHERE status!='duplicate';
CREATE INDEX event_history ON event_deliveries(project_id,trigger_id);
CREATE INDEX event_pending ON event_deliveries(project_id,instant) WHERE status='pending';
