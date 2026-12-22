CREATE TABLE webhook_receipts(
 project_id TEXT NOT NULL, source TEXT NOT NULL, sender_id TEXT NOT NULL,
 delivery_id TEXT NOT NULL, instant INTEGER NOT NULL,
 PRIMARY KEY(project_id,source,sender_id),
 FOREIGN KEY(project_id,delivery_id) REFERENCES event_intake
) STRICT;
