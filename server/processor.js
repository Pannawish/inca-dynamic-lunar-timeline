import fs from 'node:fs';
import { parse } from 'csv-parse';
import { buildProcessedCivilRow, ERROR_CODES } from './age.js';
import { normalizeHeader } from './calendar.js';

const REQUIRED_HEADERS = ['id', 'birth_dt', 'dead_dt'];
const BATCH_SIZE = 1000;

class CancelledProcessingError extends Error {
  constructor() {
    super('Processing cancelled');
    this.name = 'CancelledProcessingError';
  }
}

function buildSnapshot(stats, status = 'processing') {
  return {
    status,
    headers_json: JSON.stringify(stats.headers),
    processed_rows: stats.processedRows,
    total_rows: status === 'completed' ? stats.processedRows : stats.totalRows,
    valid_rows: stats.validRows,
    invalid_rows: stats.invalidRows,
    duplicate_ids: stats.duplicateIds,
    birth_dates_not_found: stats.birthDatesNotFound,
    death_dates_not_found: stats.deathDatesNotFound,
    death_before_birth: stats.deathBeforeBirth,
    bytes_processed: stats.bytesProcessed,
    average_age_days: stats.validRows ? stats.ageDaySum / stats.validRows : null,
    min_age: stats.minAge,
    max_age: stats.maxAge,
    error_message: null,
  };
}

function applyStats(stats, processed) {
  stats.processedRows += 1;

  if (processed.is_valid) {
    stats.validRows += 1;
    stats.ageDaySum += processed.age_in_days;
    stats.minAge = stats.minAge == null ? processed.age_in_days : Math.min(stats.minAge, processed.age_in_days);
    stats.maxAge = stats.maxAge == null ? processed.age_in_days : Math.max(stats.maxAge, processed.age_in_days);
  } else {
    stats.invalidRows += 1;
  }

  if (processed.error_codes.includes(ERROR_CODES.DUPLICATE_ID)) stats.duplicateIds += 1;
  if (processed.error_codes.includes(ERROR_CODES.BIRTH_DATE_NOT_FOUND)) stats.birthDatesNotFound += 1;
  if (processed.error_codes.includes(ERROR_CODES.DEATH_DATE_NOT_FOUND)) stats.deathDatesNotFound += 1;
  if (processed.error_codes.includes(ERROR_CODES.DEATH_BEFORE_BIRTH)) stats.deathBeforeBirth += 1;
}

function validateHeaders(headers) {
  const missing = REQUIRED_HEADERS.filter((header) => !headers.includes(header));
  if (missing.length) {
    throw new Error(`civilregistration.csv is missing required header(s): ${missing.join(', ')}`);
  }
}

export async function processCivilRegistrationFile({
  jobId,
  filePath,
  calendar,
  store,
  isCancelled = () => false,
}) {
  const stats = {
    headers: [],
    processedRows: 0,
    totalRows: 0,
    validRows: 0,
    invalidRows: 0,
    duplicateIds: 0,
    birthDatesNotFound: 0,
    deathDatesNotFound: 0,
    deathBeforeBirth: 0,
    bytesProcessed: 0,
    ageDaySum: 0,
    minAge: null,
    maxAge: null,
  };

  let rawBatch = [];
  let rowNumber = 0;
  let headersPersisted = false;
  const readStream = fs.createReadStream(filePath);

  const parser = parse({
    bom: true,
    columns: (rawHeaders) => {
      stats.headers = rawHeaders.map(normalizeHeader);
      validateHeaders(stats.headers);
      return stats.headers;
    },
    skip_empty_lines: true,
    trim: true,
  });

  const flushBatch = () => {
    if (!rawBatch.length) return;

    store.runInTransaction(() => {
      for (const item of rawBatch) {
        const id = String(item.row.id ?? '').trim();
        const isUniqueId = id ? store.markSeenId(jobId, id) : true;
        const processed = buildProcessedCivilRow(item.row, calendar, {
          rowNumber: item.rowNumber,
          isDuplicate: Boolean(id) && !isUniqueId,
        });

        store.insertResult(jobId, processed);
        applyStats(stats, processed);
      }
    });

    rawBatch = [];
    stats.bytesProcessed = readStream.bytesRead;
    store.updateJob(jobId, buildSnapshot(stats));
  };

  try {
    store.updateJob(jobId, { status: 'processing' });

    for await (const row of readStream.pipe(parser)) {
      if (!headersPersisted && stats.headers.length) {
        store.updateJob(jobId, { headers_json: JSON.stringify(stats.headers) });
        headersPersisted = true;
      }

      if (isCancelled()) throw new CancelledProcessingError();

      rowNumber += 1;
      rawBatch.push({ rowNumber, row });

      if (rawBatch.length >= BATCH_SIZE) {
        flushBatch();
      }
    }

    if (isCancelled()) throw new CancelledProcessingError();
    flushBatch();
    stats.totalRows = stats.processedRows;
    stats.bytesProcessed = readStream.bytesRead;
    store.updateJob(jobId, buildSnapshot(stats, 'completed'));
  } catch (error) {
    if (error instanceof CancelledProcessingError) {
      store.updateJob(jobId, {
        ...buildSnapshot(stats, 'cancelled'),
        error_message: 'Processing cancelled',
      });
      return;
    }

    store.updateJob(jobId, {
      ...buildSnapshot(stats, 'failed'),
      error_message: error.message,
    });
  } finally {
    await fs.promises.unlink(filePath).catch(() => {});
  }
}
