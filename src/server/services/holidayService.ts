import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.ts';
import { nationalHolidays } from '../db/schema.ts';

const MONTH_MAP: Record<string, string> = {
  januari: '01',
  februari: '02',
  maret: '03',
  april: '04',
  mei: '05',
  juni: '06',
  juli: '07',
  agustus: '08',
  september: '09',
  oktober: '10',
  november: '11',
  desember: '12',
};

export interface ParsedHoliday {
  holidayDate: string; // YYYY-MM-DD
  name: string;
  year: number;
}

/**
 * Parses Indonesian national holidays from tanggalans.com HTML without extra DOM dependencies.
 * Adapted from radyakaze/api-hari-libur scraper structure.
 */
export function parseTanggalansHtml(html: string, fallbackYear: number): ParsedHoliday[] {
  const results: ParsedHoliday[] = [];
  const monthBlocks = html.split(/class=["'][^"']*kalender-indo[^"']*["']/i).slice(1);

  for (const block of monthBlocks) {
    const titleMatch = block.match(/class=["'][^"']*kal-title-link[^"']*["'][^>]*>([^<]+)</i);
    if (!titleMatch) continue;

    const parts = titleMatch[1].trim().split(/\s+/);
    const monthName = (parts[0] || '').toLowerCase();
    const yearNum = Number(parts[1]) || fallbackYear;
    const month = MONTH_MAP[monthName];
    if (!month) continue;

    const listMatch = block.match(/class=["'][^"']*kal-libur-list[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i);
    if (!listMatch) continue;

    const liRegex = /<li[^>]*>[\s\S]*?class=["'][^"']*kal-libur-day[^"']*["'][^>]*>([^<]+)<\/div>\s*([^<]+)[\s\S]*?<\/li>/gi;
    let match: RegExpExecArray | null;
    while ((match = liRegex.exec(listMatch[1])) !== null) {
      const dayRaw = match[1].trim();
      const name = match[2].replace(/\s+/g, ' ').trim();
      if (!dayRaw || !name) continue;

      if (dayRaw.includes('-')) {
        const [startStr, endStr] = dayRaw.split('-', 2);
        const start = Number(startStr);
        const end = Number(endStr);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
        for (let d = start; d <= end; d++) {
          results.push({
            holidayDate: `${yearNum}-${month}-${String(d).padStart(2, '0')}`,
            name,
            year: yearNum,
          });
        }
      } else {
        const dayNum = Number(dayRaw);
        if (!Number.isFinite(dayNum)) continue;
        results.push({
          holidayDate: `${yearNum}-${month}-${String(dayNum).padStart(2, '0')}`,
          name,
          year: yearNum,
        });
      }
    }
  }

  return results;
}

const FALLBACK_ID_HOLIDAYS: Record<number, ParsedHoliday[]> = {
  2025: [
    { holidayDate: '2025-01-01', name: 'Tahun Baru 2025 Masehi', year: 2025 },
    { holidayDate: '2025-01-27', name: 'Isra Mikraj Nabi Muhammad SAW', year: 2025 },
    { holidayDate: '2025-01-29', name: 'Tahun Baru Imlek 2576 Kongzili', year: 2025 },
    { holidayDate: '2025-03-29', name: 'Hari Suci Nyepi (Tahun Baru Saka 1947)', year: 2025 },
    { holidayDate: '2025-03-31', name: 'Hari Raya Idul Fitri 1446 H', year: 2025 },
    { holidayDate: '2025-04-01', name: 'Hari Raya Idul Fitri 1446 H', year: 2025 },
    { holidayDate: '2025-04-18', name: 'Wafat Yesus Kristus', year: 2025 },
    { holidayDate: '2025-05-01', name: 'Hari Buruh Internasional', year: 2025 },
    { holidayDate: '2025-05-12', name: 'Hari Raya Waisak 2569 BE', year: 2025 },
    { holidayDate: '2025-05-29', name: 'Kenaikan Yesus Kristus', year: 2025 },
    { holidayDate: '2025-06-01', name: 'Hari Lahir Pancasila', year: 2025 },
    { holidayDate: '2025-06-06', name: 'Hari Raya Idul Adha 1446 H', year: 2025 },
    { holidayDate: '2025-06-27', name: 'Tahun Baru Islam 1447 H', year: 2025 },
    { holidayDate: '2025-08-17', name: 'Hari Kemerdekaan Republik Indonesia', year: 2025 },
    { holidayDate: '2025-09-05', name: 'Maulid Nabi Muhammad SAW', year: 2025 },
    { holidayDate: '2025-12-25', name: 'Hari Raya Natal', year: 2025 },
  ],
  2026: [
    { holidayDate: '2026-01-01', name: 'Tahun Baru 2026 Masehi', year: 2026 },
    { holidayDate: '2026-01-16', name: 'Isra Mikraj Nabi Muhammad SAW', year: 2026 },
    { holidayDate: '2026-02-17', name: 'Tahun Baru Imlek 2577 Kongzili', year: 2026 },
    { holidayDate: '2026-03-19', name: 'Hari Suci Nyepi (Tahun Baru Saka 1948)', year: 2026 },
    { holidayDate: '2026-03-20', name: 'Hari Raya Idul Fitri 1447 H', year: 2026 },
    { holidayDate: '2026-03-21', name: 'Hari Raya Idul Fitri 1447 H', year: 2026 },
    { holidayDate: '2026-04-03', name: 'Wafat Yesus Kristus', year: 2026 },
    { holidayDate: '2026-05-01', name: 'Hari Buruh Internasional', year: 2026 },
    { holidayDate: '2026-05-14', name: 'Kenaikan Yesus Kristus', year: 2026 },
    { holidayDate: '2026-05-27', name: 'Hari Raya Idul Adha 1447 H', year: 2026 },
    { holidayDate: '2026-05-31', name: 'Hari Raya Waisak 2570 BE', year: 2026 },
    { holidayDate: '2026-06-01', name: 'Hari Lahir Pancasila', year: 2026 },
    { holidayDate: '2026-06-16', name: 'Tahun Baru Islam 1448 H', year: 2026 },
    { holidayDate: '2026-08-17', name: 'Hari Kemerdekaan Republik Indonesia', year: 2026 },
    { holidayDate: '2026-08-25', name: 'Maulid Nabi Muhammad SAW', year: 2026 },
    { holidayDate: '2026-12-25', name: 'Hari Raya Natal', year: 2026 },
  ],
};

/**
 * Fetches national holidays for a given year from tanggalans.com and caches them in PostgreSQL.
 * Falls back to local Indonesian national holiday dataset if the upstream scraper is unavailable.
 */
export async function syncNationalHolidaysFromTanggalans(year: number) {
  const db = getDb();
  if (!db) throw new Error('Database not configured.');

  let parsed: ParsedHoliday[] = [];
  let source = 'tanggalans.com';

  try {
    const res = await fetch(`https://tanggalans.com/kalender-${year}`, {
      headers: { 'User-Agent': 'SiteLens/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const html = await res.text();
      parsed = parseTanggalansHtml(html, year);
    }
  } catch (err) {
    console.warn(`[holidayService] Upstream scraper unavailable for ${year}, using local fallback:`, err);
  }

  if (parsed.length === 0) {
    parsed = FALLBACK_ID_HOLIDAYS[year] || [];
    source = 'local-fallback';
  }

  for (const item of parsed) {
    await db
      .insert(nationalHolidays)
      .values({
        holidayDate: item.holidayDate,
        name: item.name,
        year: item.year,
        isNational: true,
        source,
      })
      .onConflictDoUpdate({
        target: nationalHolidays.holidayDate,
        set: { name: item.name, year: item.year, source },
      });
  }

  return db.select().from(nationalHolidays).where(eq(nationalHolidays.year, year));
}
