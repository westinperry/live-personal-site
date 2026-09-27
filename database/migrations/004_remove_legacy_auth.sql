-- Remove local-password accounts; their sessions are deleted by the foreign key cascade.
DELETE FROM admin_users WHERE firebase_uid IS NULL;
ALTER TABLE admin_users
  DROP COLUMN password_hash,
  MODIFY COLUMN firebase_uid VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL;
