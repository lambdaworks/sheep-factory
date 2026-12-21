ALTER TABLE runner_queue ADD COLUMN transmission TEXT CHECK(transmission IN ('pending','first','retry'));
