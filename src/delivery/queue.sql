DROP INDEX IF EXISTS delivery_writer;
CREATE TABLE machine_limits_next(machine TEXT PRIMARY KEY, capacity INTEGER NOT NULL CHECK(capacity BETWEEN 0 AND 32)) STRICT;
INSERT INTO machine_limits_next SELECT machine,capacity FROM machine_limits;
DROP TABLE machine_limits;
ALTER TABLE machine_limits_next RENAME TO machine_limits;
ALTER TABLE project_settings ADD COLUMN parallel INTEGER CHECK(parallel BETWEEN 0 AND 32);
