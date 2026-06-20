import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { buildProcessedCivilRow } from '../server/age.js';
import { parseCalendarFile, parseCalendarStream } from '../server/calendar.js';

const SAMPLE_CALENDAR = 'complete_csv/Q1_Sample_Calendar_Complete_Sequence.csv';
const RAW_SAMPLE_CALENDAR = '/Users/peto/Documents/tech tour bbl/Q1_Sample_Calendar.csv';

describe('calendar indexing and local age calculation', () => {
  it('loads the provided calendar with normalized headers and indexes', async () => {
    const { meta } = await parseCalendarFile(SAMPLE_CALENDAR);

    expect(meta.headers).toContain('Seq');
    expect(meta.headers).toContain('Date');
    expect(meta.rowCount).toBe(5030);
    expect(meta.firstSeq).toBe(1);
    expect(meta.lastSeq).toBe(5030);
  });

  it('reproduces the required sample age outputs', async () => {
    const { index } = await parseCalendarFile(SAMPLE_CALENDAR);
    const rows = [
      ['1000001', '11-03-003', '31-11-011', 3074, 8, 8, '8/8'],
      ['1000002', '08-10-002', '01-02-015', 4346, 12, 3, '12/3'],
      ['1000003', '28-13-001', '14-12-014', 4569, 12, 11, '12/11'],
    ];

    for (const [id, birth_dt, dead_dt, days, years, months, display] of rows) {
      const processed = buildProcessedCivilRow({ id, birth_dt, dead_dt }, index, { rowNumber: 1 });

      expect(processed.is_valid).toBe(true);
      expect(processed.age_in_days).toBe(days);
      expect(processed.age_years).toBe(years);
      expect(processed.age_months).toBe(months);
      expect(processed.age_local_display).toBe(display);
    }
  });

  it('derives the raw observation calendar format used by the real input', async () => {
    const raw = await parseCalendarFile(RAW_SAMPLE_CALENDAR);
    const mapped = await parseCalendarFile(SAMPLE_CALENDAR);

    expect(raw.meta.sourceFormat).toBe('observations');
    expect(raw.meta.rowCount).toBe(mapped.meta.rowCount);

    for (const [seq, rawDate] of raw.index.seqToDate) {
      const mappedDate = mapped.index.seqToDate.get(seq);
      expect(rawDate).toMatchObject({
        day: mappedDate.day,
        month: mappedDate.month,
        year: mappedDate.year,
      });
    }
  });

  it('rejects non-continuous sequence values', async () => {
    const csv = [
      'Seq,Date,Month,Year',
      '1,1,1,1',
      '3,2,1,1',
    ].join('\n');

    await expect(parseCalendarStream(Readable.from(csv))).rejects.toThrow('expected 2, got 3');
  });

  it('rejects duplicate local dates', async () => {
    const csv = [
      'Seq,Date,Month,Year',
      '1,1,1,1',
      '2,1,1,1',
    ].join('\n');

    await expect(parseCalendarStream(Readable.from(csv))).rejects.toThrow('Duplicate local date');
  });
});
