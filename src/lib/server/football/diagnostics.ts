// Only fixed codes may enter logs; driver/fetch messages can contain credentials.
const known = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET',
  'UND_ERR_CONNECT_TIMEOUT', 'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR',
  'ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR', 'ER_DBACCESS_DENIED_ERROR']);
export function diagnosticCode(cause: unknown): string {
  if (!cause || typeof cause !== 'object') return 'UNCLASSIFIED';
  const value = cause as { code?: unknown; name?: unknown; cause?: unknown };
  if (typeof value.code === 'string' && known.has(value.code)) return value.code;
  if (value.name === 'TimeoutError') return 'REQUEST_TIMEOUT';
  const nested = value.cause as { code?: unknown } | undefined;
  return typeof nested?.code === 'string' && known.has(nested.code) ? nested.code : 'UNCLASSIFIED';
}
