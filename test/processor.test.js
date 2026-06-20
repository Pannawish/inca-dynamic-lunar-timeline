import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseCalendarFile } from '../server/calendar.js';
import { processCivilRegistrationFile } from '../server/processor.js';
import { ResultStore } from '../server/storage.js';

const SAMPLE_CALENDAR = 'complete_csv/Q1_Sample_Calendar_Complete_Sequence.csv';

describe('civil-registration streaming processor', () => {
  let tempDir;
  let store;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'age-processor-'));
    store = new ResultStore(path.join(tempDir, 'test.sqlite'));
  });

  afterEach(async () => {
    store.db.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('streams rows into SQLite and records validation counters', async () => {
    const { index } = await parseCalendarFile(SAMPLE_CALENDAR);
    const csvPath = path.join(tempDir, 'civil.csv');
    await fs.writeFile(csvPath, [
      'id,birth_dt,dead_dt',
      '1000001,11-03-003,31-11-011',
      '1000001,08-10-002,01-02-015',
      'bad-birth,99-99-999,01-02-015',
      'missing-death,11-03-003,99-99-999',
      'backwards,31-11-011,11-03-003',
    ].join('\n'));

    const jobId = 'job-1';
    store.createJob({ id: jobId, sourceName: 'civil.csv', fileSize: 1 });

    await processCivilRegistrationFile({
      jobId,
      filePath: csvPath,
      calendar: index,
      store,
    });

    const job = store.getJob(jobId);
    expect(job.status).toBe('completed');
    expect(job.processed_rows).toBe(5);
    expect(job.valid_rows).toBe(1);
    expect(job.invalid_rows).toBe(4);
    expect(job.duplicate_ids).toBe(1);
    expect(job.birth_dates_not_found).toBe(1);
    expect(job.death_dates_not_found).toBe(1);
    expect(job.death_before_birth).toBe(1);

    const page = store.queryResults({ jobId, valid: 'all' });
    expect(page.total).toBe(5);
    expect(page.rows[0]).toMatchObject({
      id: '1000001',
      age_in_days: 3074,
      age_local_display: '8/8',
      is_valid: true,
    });
    expect(page.rows[1].error_message).toContain('Duplicate id');
  });
});
