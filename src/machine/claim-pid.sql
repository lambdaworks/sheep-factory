ALTER TABLE occurrences ADD COLUMN pid INTEGER;
UPDATE occurrences
SET pid = CAST(substr(detail, length('Benchmark running in process ') + 1) AS INTEGER),
    detail = 'Benchmark running.'
WHERE status = 'claimed' AND detail LIKE 'Benchmark running in process %';
