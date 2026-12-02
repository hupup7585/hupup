-- Q71 (Abraham, Dec 1, 2026, 10:32 PM ET): existing orders keep their 4-digit numbers; new orders start at 11001.
-- An order's number is 1000 + its id, so the next id is 10001 (never lower than an id already used). Nothing else changes.
SELECT setval(pg_get_serial_sequence('orders', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM orders), 10000), true);
