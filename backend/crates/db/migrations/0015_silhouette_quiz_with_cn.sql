ALTER TABLE silhouette_quiz_runs ADD COLUMN with_cn boolean NOT NULL DEFAULT false;
DROP INDEX silhouette_quiz_runs_board;
CREATE INDEX silhouette_quiz_runs_board ON silhouette_quiz_runs (server, mode, art, pool, with_cn, user_id);
