CREATE TABLE business (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
  currency TEXT NOT NULL CHECK(currency IN ('PKR','USD','EUR','GBP','AED','SAR')),
  revision INTEGER NOT NULL CHECK(revision>0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
PRAGMA user_version=1;
