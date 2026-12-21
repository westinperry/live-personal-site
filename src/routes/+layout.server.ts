import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => ({
  signedIn: !!locals.user,
  isAdmin: !!locals.admin,
  accountLabel: locals.user?.displayName || locals.user?.email || null
});
