-- Preserve existing accounts and sessions for rollback; legacy passwords are no longer used.
ALTER TABLE admin_users
  ADD COLUMN firebase_uid VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
  MODIFY COLUMN password_hash VARCHAR(255) NULL;
