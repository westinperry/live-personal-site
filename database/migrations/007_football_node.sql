CREATE TABLE IF NOT EXISTS football_seasons (
  season SMALLINT UNSIGNED PRIMARY KEY,
  generation CHAR(36) NOT NULL,
  replay_generation CHAR(36) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS football_datasets (
  season SMALLINT UNSIGNED NOT NULL,
  generation CHAR(36) NOT NULL,
  name VARCHAR(100) NOT NULL,
  payload MEDIUMBLOB NOT NULL,
  bytes INT UNSIGNED NOT NULL,
  PRIMARY KEY (season,generation,name)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS football_sources (
  season SMALLINT UNSIGNED NOT NULL,
  generation CHAR(36) NOT NULL,
  name VARCHAR(100) NOT NULL,
  chunk INT UNSIGNED NOT NULL,
  payload MEDIUMBLOB NOT NULL,
  bytes INT UNSIGNED NOT NULL,
  PRIMARY KEY (season,generation,name,chunk)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS football_import (
  id TINYINT UNSIGNED PRIMARY KEY,
  state JSON NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS football_provider_cache (
  cache_key CHAR(64) PRIMARY KEY,
  payload MEDIUMBLOB NOT NULL,
  bytes INT UNSIGNED NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL,
  INDEX provider_expiry (expires_at)
) ENGINE=InnoDB;
