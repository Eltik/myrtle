CREATE TABLE operator_quiz_runs (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    server      varchar(10) NOT NULL,
    pool        varchar(6)  NOT NULL CHECK (pool ~ '^[1-6]{1,6}$'),
    named       integer     NOT NULL CHECK (named > 0),
    total       integer     NOT NULL CHECK (total > 0 AND named <= total),
    elapsed_ms  bigint      NOT NULL CHECK (elapsed_ms >= 0),
    completed   boolean     NOT NULL,
    assisted    boolean     NOT NULL,
    token_nonce varchar(32) NOT NULL UNIQUE,
    started_at  timestamptz NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX operator_quiz_runs_board ON operator_quiz_runs (server, pool, user_id);
CREATE INDEX operator_quiz_runs_user ON operator_quiz_runs (user_id, created_at DESC);
