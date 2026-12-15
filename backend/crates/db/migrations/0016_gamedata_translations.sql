CREATE TABLE gamedata_translations (
  locale varchar(16) NOT NULL REFERENCES locales(code) ON DELETE CASCADE,
  source_hash varchar(16) NOT NULL,
  source_text text NOT NULL,
  value text NOT NULL,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (locale, source_hash)
);
