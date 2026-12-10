ALTER TABLE silhouette_quiz_runs DROP CONSTRAINT silhouette_quiz_runs_mode_check;
ALTER TABLE silhouette_quiz_runs
    ADD CONSTRAINT silhouette_quiz_runs_mode_check CHECK (mode IN ('classic', 'classic20', 'classic50', 'classic100', 'endless'));
