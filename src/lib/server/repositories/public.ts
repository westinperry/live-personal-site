import type { RowDataPacket } from 'mysql2';
import { rows } from '$lib/server/db';

type About = RowDataPacket & {
  intro: string;
  extended_text: string | null;
  portrait_key: string | null;
  portrait_alt: string | null;
  footer_text: string;
  footer_contact: string | null;
};

export async function aboutContent() {
  const [content, links] = await Promise.all([
    rows<About>(`SELECT a.intro, a.extended_text, p.storage_key portrait_key, p.alt_text portrait_alt,
        s.footer_text, s.footer_contact
      FROM about_content a
      LEFT JOIN photos p ON p.id = a.portrait_photo_id AND p.visibility = 'public'
      LEFT JOIN site_settings s ON s.id = 1
      WHERE a.id = 1`),
    rows<RowDataPacket & { id: number; label: string; url: string }>(
      'SELECT id, label, url FROM about_links ORDER BY sort_order, id'
    )
  ]);
  return { ...content[0], links };
}
