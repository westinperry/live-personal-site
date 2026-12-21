import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, setHeaders }) => {
  setHeaders({ 'Cache-Control': 'private, no-store' });
  if (!locals.user) redirect(303, '/login');
  if (!locals.admin) error(403, 'Administrator access required.');
  return { displayName: locals.admin.displayName || locals.admin.email || 'Administrator' };
};
