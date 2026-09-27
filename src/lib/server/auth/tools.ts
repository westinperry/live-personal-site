export function isToolsPath(path: string) {
  try { path = decodeURIComponent(path); } catch { return false; }
  return path === '/tools' || path.startsWith('/tools/');
}

export function toolsDestination(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048 || /[\\\x00-\x20]/.test(value)) return null;
  try {
    const decoded = decodeURIComponent(value);
    if (/[\\\x00-\x20]/.test(decoded) || decoded.startsWith('//')) return null;
    const url = new URL(value, 'https://local.invalid');
    if (url.origin !== 'https://local.invalid' || !isToolsPath(url.pathname) || decodeURIComponent(url.pathname).includes('/api/')) return null;
    return url.pathname + url.search;
  } catch { return null; }
}
