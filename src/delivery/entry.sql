DROP INDEX IF EXISTS delivery_writer;
CREATE UNIQUE INDEX delivery_writer ON deliveries(project_id)
WHERE state NOT IN ('reported','accepted','discarded','canceled','failed');

ALTER TABLE event_grants ADD COLUMN source_run TEXT;
