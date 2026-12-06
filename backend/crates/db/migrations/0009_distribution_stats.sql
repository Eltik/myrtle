CREATE TABLE roguelike_theme_population (
    server_id   smallint    NOT NULL,
    theme_id    varchar(20) NOT NULL,
    population  integer     NOT NULL,
    computed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (server_id, theme_id)
);

CREATE TABLE roguelike_grade_stats (
    server_id   smallint    NOT NULL,
    theme_id    varchar(20) NOT NULL,
    ending_id   varchar(50) NOT NULL,
    grade       smallint    NOT NULL,
    users       integer     NOT NULL,
    computed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (server_id, theme_id, ending_id, grade)
);

CREATE TABLE medal_band_stats (
    server_id    smallint    NOT NULL,
    family       varchar(30) NOT NULL,
    season_number integer    NOT NULL,
    season       varchar(30) NOT NULL,
    stage        varchar(80) NOT NULL,
    rung         smallint    NOT NULL,
    medal_id     varchar(50),
    threshold    bigint,
    trimmed      boolean     NOT NULL DEFAULT false,
    users        integer     NOT NULL,
    participants integer     NOT NULL,
    computed_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (server_id, season, stage, rung)
);
