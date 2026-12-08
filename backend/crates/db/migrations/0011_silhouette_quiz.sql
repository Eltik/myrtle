CREATE TABLE silhouette_quiz_runs (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    server      varchar(10) NOT NULL,
    mode        varchar(10) NOT NULL CHECK (mode IN ('classic', 'endless')),
    art         varchar(10) NOT NULL CHECK (art IN ('e0', 'e2', 'skins', 'mixed')),
    pool        varchar(6)  NOT NULL CHECK (pool ~ '^[1-6]{1,6}$'),
    score       integer     NOT NULL CHECK (score > 0),
    named       integer     NOT NULL CHECK (named > 0),
    rounds      integer     NOT NULL CHECK (rounds > 0 AND named <= rounds),
    elapsed_ms  bigint      NOT NULL CHECK (elapsed_ms >= 0),
    token_nonce varchar(32) NOT NULL UNIQUE,
    started_at  timestamptz NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX silhouette_quiz_runs_board ON silhouette_quiz_runs (server, mode, art, pool, user_id);
CREATE INDEX silhouette_quiz_runs_user ON silhouette_quiz_runs (user_id, created_at DESC);
