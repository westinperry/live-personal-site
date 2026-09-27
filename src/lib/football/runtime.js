// @ts-nocheck
// Each Svelte mount owns its requests, timers, window state and document listeners.
// Screen markup is trusted source, never user-supplied HTML.
export function screenRuntime(root) {
  const controller = new AbortController();
  const timeouts = new Set(), intervals = new Set(), listeners = [];
  const nativeWindow = globalThis.window, nativeDocument = globalThis.document;
  let disposed = false;
  const listen = (target, type, callback, options) => {
    target.addEventListener(type, callback, options);
    listeners.push(() => target.removeEventListener(type, callback, options));
  };
  const document = new Proxy(nativeDocument, { get(target, key) {
    if (key === 'getElementById') return id => root.querySelector('#' + CSS.escape(id));
    if (key === 'querySelector' || key === 'querySelectorAll') return root[key].bind(root);
    if (key === 'addEventListener') return (type, callback, options) => listen(type === 'visibilitychange' ? target : root, type, callback, options);
    const value = Reflect.get(target, key, target);
    return typeof value === 'function' ? value.bind(target) : value;
  }});
  const local = {};
  const window = new Proxy(nativeWindow, { get(target, key) {
    if (key in local) return local[key];
    if (key === 'addEventListener') return (type, callback, options) => listen(target, type, callback, options);
    const value = Reflect.get(target, key, target);
    return typeof value === 'function' ? value.bind(target) : value;
  }, set(target, key, value) { local[key] = value; return true; }});
  const setTimeout = (fn, delay) => {
    if (disposed) return 0;
    const id = nativeWindow.setTimeout(() => { timeouts.delete(id); if (!disposed) fn(); }, delay);
    timeouts.add(id); return id;
  };
  const clearTimeout = id => { nativeWindow.clearTimeout(id); timeouts.delete(id); };
  const setInterval = (fn, delay) => {
    if (disposed) return 0;
    const id = nativeWindow.setInterval(fn, delay); intervals.add(id); return id;
  };
  const clearInterval = id => { nativeWindow.clearInterval(id); intervals.delete(id); };
  const fetch = async (path, options = {}) => {
    if (disposed) throw new DOMException('Screen closed', 'AbortError');
    if (!path.startsWith('/api/')) throw new Error('Invalid football API path');
    const response = await globalThis.fetch('/tools/football' + path, { ...options,
      signal: controller.signal, credentials: 'same-origin', cache: 'no-store' });
    if (response.status === 401) {
      nativeWindow.location.assign('/login?next=' + encodeURIComponent(nativeWindow.location.pathname + nativeWindow.location.search));
      throw new Error('Sign in to continue');
    }
    return response;
  };
  return { document, window, fetch, setTimeout, clearTimeout, setInterval, clearInterval,
    dispose() {
      disposed = true; controller.abort();
      timeouts.forEach(id => nativeWindow.clearTimeout(id));
      intervals.forEach(id => nativeWindow.clearInterval(id));
      listeners.forEach(remove => remove());
      root.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    }
  };
}
