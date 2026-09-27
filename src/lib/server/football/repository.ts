import type { RowDataPacket } from 'mysql2';
import { rows, execute } from '$lib/server/db';

export type Profile = { sleeper_user_id: string; sleeper_display_name: string };
export async function profile(userId: number): Promise<Profile | null> {
  return (await rows<RowDataPacket & Profile>(
    'SELECT sleeper_user_id,sleeper_display_name FROM football_profiles WHERE user_id=?', [userId]))[0] ?? null;
}
export async function saveProfile(userId: number, value: Profile) {
  if (!/^\d{1,64}$/.test(value.sleeper_user_id) || typeof value.sleeper_display_name !== 'string') throw new Error('Invalid Sleeper profile');
  await execute(`INSERT INTO football_profiles(user_id,sleeper_user_id,sleeper_display_name) VALUES(?,?,?)
    ON DUPLICATE KEY UPDATE sleeper_user_id=VALUES(sleeper_user_id),sleeper_display_name=VALUES(sleeper_display_name)`,
    [userId, value.sleeper_user_id, value.sleeper_display_name.slice(0, 255)]);
}
export async function readDraft(userId: number, season: number, week: number) {
  const found = await rows<RowDataPacket & { draft: unknown; revision: number }>(
    'SELECT draft,revision FROM football_bet_drafts WHERE user_id=? AND season=? AND week=?', [userId, season, week]);
  if (!found[0]) return { draft: null, revision: 0 };
  return { draft: typeof found[0].draft === 'string' ? JSON.parse(found[0].draft) : found[0].draft, revision: found[0].revision };
}
export async function writeDraft(userId: number, season: number, week: number, draft: unknown, revision: number) {
  if (revision === 0) {
    try {
      await execute('INSERT INTO football_bet_drafts(user_id,season,week,draft) VALUES(?,?,?,?)', [userId, season, week, JSON.stringify(draft)]);
      return 1;
    } catch (error) {
      if ((error as { code?: string }).code === 'ER_DUP_ENTRY') return null;
      throw error;
    }
  }
  const result = await execute(`UPDATE football_bet_drafts SET draft=?,revision=revision+1
    WHERE user_id=? AND season=? AND week=? AND revision=?`, [JSON.stringify(draft), userId, season, week, revision]);
  return result.affectedRows ? revision + 1 : null;
}
