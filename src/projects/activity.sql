ALTER TABLE project_settings ADD COLUMN activity INTEGER NOT NULL DEFAULT 1 CHECK(activity IN(0,1));
UPDATE project_settings SET activity=counts;
