ALTER TABLE silhouette_quiz_runs DROP CONSTRAINT silhouette_quiz_runs_art_check;
ALTER TABLE silhouette_quiz_runs DROP CONSTRAINT silhouette_quiz_runs_pool_check;

UPDATE silhouette_quiz_runs
SET art = CASE art WHEN 'e0' THEN 'b' WHEN 'e2' THEN 'e' WHEN 'skins' THEN 'o' ELSE 'beo' END;
UPDATE silhouette_quiz_runs SET pool = 'all' WHERE pool = '654321';

ALTER TABLE silhouette_quiz_runs
    ADD CONSTRAINT silhouette_quiz_runs_art_check CHECK (art IN ('b', 'e', 'o', 'be', 'bo', 'eo', 'beo')),
    ADD CONSTRAINT silhouette_quiz_runs_pool_check CHECK (pool IN ('all', 'easy', 'medium', 'hard') OR pool ~ '^[1-6]{1,6}$');
