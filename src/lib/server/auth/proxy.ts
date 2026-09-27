/** Serve Firebase's helper on the app origin so redirect storage is first-party. */
export async function proxyFirebaseAuth(request: Request, url: URL, fetcher: typeof fetch = fetch) {
  if (!['GET', 'POST'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
  const project = process.env.PUBLIC_FIREBASE_PROJECT_ID;
  if (!project || !/^[a-z0-9-]+$/.test(project)) return new Response('Authentication unavailable', { status: 503 });
  if (url.pathname === '/__/firebase/init.json') {
    const apiKey = process.env.PUBLIC_FIREBASE_API_KEY;
    if (!apiKey) return new Response('Authentication unavailable', { status: 503 });
    // This endpoint contains only public Web SDK configuration, never Admin credentials.
    return Response.json({ apiKey, projectId: project, authDomain: url.host }, {
      headers: { 'cache-control': 'no-store' }
    });
  }
  const upstream = new URL(`https://${project}.firebaseapp.com`);
  upstream.pathname = url.pathname;
  upstream.search = url.search;
  const headers = new Headers();
  for (const name of ['content-type', 'accept', 'user-agent']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  try {
    const response = await fetcher(upstream, {
      method: request.method, headers, redirect: 'manual',
      body: request.method === 'POST' ? await request.arrayBuffer() : undefined,
      signal: AbortSignal.timeout(15000)
    });
    const resultHeaders = new Headers(response.headers);
    for (const name of ['content-encoding', 'content-length', 'set-cookie']) resultHeaders.delete(name);
    resultHeaders.set('cache-control', 'no-store');
    return new Response(response.body, { status: response.status, headers: resultHeaders });
  } catch {
    return new Response('Authentication unavailable. Please try again.', { status: 502 });
  }
}
