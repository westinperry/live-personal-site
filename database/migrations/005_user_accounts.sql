-- Preserve existing administrators and their sessions while allowing ordinary users.
RENAME TABLE admin_users TO users, admin_sessions TO user_sessions;
ALTER TABLE users
  DROP INDEX email,
  MODIFY COLUMN email VARCHAR(255) NULL,
  ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE users SET is_admin=TRUE;
