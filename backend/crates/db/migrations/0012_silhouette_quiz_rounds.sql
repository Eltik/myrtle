ALTER TABLE silhouette_quiz_runs ADD COLUMN round_detail jsonb NOT NULL DEFAULT '[]'::jsonb;
