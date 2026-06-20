import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const SORT_COLUMNS = new Map([
  ['row_number', 'row_number'],
  ['id', 'id'],
  ['birth_dt', 'birth_dt'],
  ['dead_dt', 'dead_dt'],
  ['age_in_days', 'age_in_days'],
  ['age_years', 'age_years'],
  ['age_months', 'age_months'],
  ['is_valid', 'is_valid'],
  ['error_message', 'error_message'],
]);

const JOB_FIELDS = new Set([
  'status',
  'source_name',
  'file_size',
  'headers_json',
  'processed_rows',
  'total_rows',
  'valid_rows',
  'invalid_rows',
  'duplicate_ids',
  'birth_dates_not_found',
  'death_dates_not_found',
  'death_before_birth',
  'bytes_processed',
  'average_age_days',
  'min_age',
  'max_age',
  'error_message',
]);

const ERROR_FILTERS = new Map([
  ['missing_id', 'Missing id'],
  ['duplicate_id', 'Duplicate id'],
  ['invalid_birth_format', 'Invalid birth_dt format'],
  ['invalid_death_format', 'Invalid dead_dt format'],
  ['birth_not_found', 'Birth date not found in calendar'],
  ['death_not_found', 'Death date not found in calendar'],
  ['death_before_birth', 'Death date is before birth date'],
]);

function toBoolean(value) {
  return value === 1 || value === true;
}

function parseIntegerFilter(value, { min = null, max = null } = {}) {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return null;
  if (min != null && parsed < min) return null;
  if (max != null && parsed > max) return null;
  return parsed;
}

function parseJsonArray(value) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mapJob(row) {
  if (!row) return null;

  return {
    ...row,
    headers: parseJsonArray(row.headers_json),
    calendar_date_lookup_failures: Number(row.birth_dates_not_found ?? 0) + Number(row.death_dates_not_found ?? 0),
  };
}

function mapResult(row) {
  return {
    ...row,
    is_valid: toBoolean(row.is_valid),
  };
}

export class ResultStore {
  constructor(dbPath = path.join(process.cwd(), 'data', 'age-results.sqlite')) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.init();
    this.prepareStatements();
  }

  init() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        status TEXT NOT NULL,
        source_name TEXT,
        file_size INTEGER,
        headers_json TEXT,
        processed_rows INTEGER NOT NULL DEFAULT 0,
        total_rows INTEGER NOT NULL DEFAULT 0,
        valid_rows INTEGER NOT NULL DEFAULT 0,
        invalid_rows INTEGER NOT NULL DEFAULT 0,
        duplicate_ids INTEGER NOT NULL DEFAULT 0,
        birth_dates_not_found INTEGER NOT NULL DEFAULT 0,
        death_dates_not_found INTEGER NOT NULL DEFAULT 0,
        death_before_birth INTEGER NOT NULL DEFAULT 0,
        bytes_processed INTEGER NOT NULL DEFAULT 0,
        average_age_days REAL,
        min_age INTEGER,
        max_age INTEGER,
        error_message TEXT
      );

      CREATE TABLE IF NOT EXISTS results (
        job_id TEXT NOT NULL,
        row_number INTEGER NOT NULL,
        id TEXT,
        birth_dt TEXT,
        dead_dt TEXT,
        birth_seq INTEGER,
        death_seq INTEGER,
        age_in_days INTEGER,
        age_years INTEGER,
        age_months INTEGER,
        age_local_display TEXT,
        is_valid INTEGER NOT NULL,
        error_message TEXT,
        birth_year INTEGER,
        birth_month INTEGER,
        death_year INTEGER,
        death_month INTEGER,
        PRIMARY KEY (job_id, row_number),
        FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS seen_ids (
        job_id TEXT NOT NULL,
        id TEXT NOT NULL,
        PRIMARY KEY (job_id, id),
        FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_results_job_id ON results(job_id, id);
      CREATE INDEX IF NOT EXISTS idx_results_job_birth ON results(job_id, birth_year, birth_month);
      CREATE INDEX IF NOT EXISTS idx_results_job_death ON results(job_id, death_year, death_month);
      CREATE INDEX IF NOT EXISTS idx_results_job_days ON results(job_id, age_in_days);
      CREATE INDEX IF NOT EXISTS idx_results_job_local_age ON results(job_id, age_years, age_months);
      CREATE INDEX IF NOT EXISTS idx_results_job_valid ON results(job_id, is_valid);
    `);
  }

  prepareStatements() {
    this.createJobStmt = this.db.prepare(`
      INSERT INTO jobs (id, created_at, updated_at, status, source_name, file_size)
      VALUES (@id, @created_at, @updated_at, @status, @source_name, @file_size)
    `);

    this.getJobStmt = this.db.prepare('SELECT * FROM jobs WHERE id = ?');
    this.getLatestJobStmt = this.db.prepare('SELECT * FROM jobs ORDER BY created_at DESC LIMIT 1');
    this.deleteJobStmt = this.db.prepare('DELETE FROM jobs WHERE id = ?');
    this.insertSeenStmt = this.db.prepare('INSERT OR IGNORE INTO seen_ids (job_id, id) VALUES (?, ?)');

    this.insertResultStmt = this.db.prepare(`
      INSERT INTO results (
        job_id,
        row_number,
        id,
        birth_dt,
        dead_dt,
        birth_seq,
        death_seq,
        age_in_days,
        age_years,
        age_months,
        age_local_display,
        is_valid,
        error_message,
        birth_year,
        birth_month,
        death_year,
        death_month
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  }

  createJob({ id, sourceName, fileSize }) {
    const now = new Date().toISOString();
    this.createJobStmt.run({
      id,
      created_at: now,
      updated_at: now,
      status: 'queued',
      source_name: sourceName,
      file_size: fileSize ?? null,
    });
    return this.getJob(id);
  }

  getJob(id) {
    return mapJob(this.getJobStmt.get(id));
  }

  getLatestJob() {
    return mapJob(this.getLatestJobStmt.get());
  }

  updateJob(id, fields) {
    const entries = Object.entries(fields).filter(([key]) => JOB_FIELDS.has(key));
    if (!entries.length) return this.getJob(id);

    const assignments = entries.map(([key]) => `${key} = @${key}`);
    const payload = Object.fromEntries(entries);
    payload.id = id;
    payload.updated_at = new Date().toISOString();

    this.db.prepare(`
      UPDATE jobs
      SET ${assignments.join(', ')}, updated_at = @updated_at
      WHERE id = @id
    `).run(payload);

    return this.getJob(id);
  }

  runInTransaction(callback) {
    return this.db.transaction(callback)();
  }

  markSeenId(jobId, id) {
    const info = this.insertSeenStmt.run(jobId, id);
    return info.changes === 1;
  }

  insertResult(jobId, row) {
    this.insertResultStmt.run(
      jobId,
      row.row_number,
      row.id,
      row.birth_dt,
      row.dead_dt,
      row.birth_seq,
      row.death_seq,
      row.age_in_days,
      row.age_years,
      row.age_months,
      row.age_local_display,
      row.is_valid ? 1 : 0,
      row.error_message,
      row.birth_year,
      row.birth_month,
      row.death_year,
      row.death_month,
    );
  }

  deleteJob(id) {
    this.deleteJobStmt.run(id);
  }

  clearAll() {
    this.db.exec('DELETE FROM jobs;');
  }

  queryResults({
    jobId,
    page = 1,
    pageSize = 100,
    sortBy = 'row_number',
    sortDir = 'asc',
    valid = 'all',
    q = '',
    errorType = 'all',
    birthYear = '',
    birthMonth = '',
    deathYear = '',
    deathMonth = '',
    ageDaysMin = '',
    ageDaysMax = '',
    ageYearsMin = '',
    ageYearsMax = '',
    ageMonthsMin = '',
    ageMonthsMax = '',
  }) {
    const safePage = Math.max(1, Number(page) || 1);
    const safePageSize = Math.min(500, Math.max(25, Number(pageSize) || 100));
    const column = SORT_COLUMNS.get(sortBy) ?? 'row_number';
    const direction = String(sortDir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const where = ['job_id = ?'];
    const params = [jobId];

    if (valid === 'valid') {
      where.push('is_valid = 1');
    } else if (valid === 'invalid') {
      where.push('is_valid = 0');
    }

    const search = String(q ?? '').trim();
    if (search) {
      where.push('id LIKE ?');
      params.push(`%${search}%`);
    }

    const errorSearch = ERROR_FILTERS.get(errorType);
    if (errorSearch) {
      where.push('error_message LIKE ?');
      params.push(`%${errorSearch}%`);
    }

    const numericFilters = [
      ['birth_year', '=', parseIntegerFilter(birthYear, { min: 1 })],
      ['birth_month', '=', parseIntegerFilter(birthMonth, { min: 1, max: 13 })],
      ['death_year', '=', parseIntegerFilter(deathYear, { min: 1 })],
      ['death_month', '=', parseIntegerFilter(deathMonth, { min: 1, max: 13 })],
      ['age_in_days', '>=', parseIntegerFilter(ageDaysMin, { min: 0 })],
      ['age_in_days', '<=', parseIntegerFilter(ageDaysMax, { min: 0 })],
      ['age_years', '>=', parseIntegerFilter(ageYearsMin, { min: 0 })],
      ['age_years', '<=', parseIntegerFilter(ageYearsMax, { min: 0 })],
      ['age_months', '>=', parseIntegerFilter(ageMonthsMin, { min: 0 })],
      ['age_months', '<=', parseIntegerFilter(ageMonthsMax, { min: 0 })],
    ];

    for (const [field, operator, value] of numericFilters) {
      if (value == null) continue;
      where.push(`${field} ${operator} ?`);
      params.push(value);
    }

    const whereSql = where.join(' AND ');
    const total = this.db.prepare(`SELECT COUNT(*) AS total FROM results WHERE ${whereSql}`).get(...params).total;
    const rows = this.db.prepare(`
      SELECT *
      FROM results
      WHERE ${whereSql}
      ORDER BY ${column} ${direction}, row_number ASC
      LIMIT ? OFFSET ?
    `).all(...params, safePageSize, (safePage - 1) * safePageSize);

    return {
      rows: rows.map(mapResult),
      total,
      page: safePage,
      pageSize: safePageSize,
      sortBy: SORT_COLUMNS.has(sortBy) ? sortBy : 'row_number',
      sortDir: direction.toLowerCase(),
      valid,
      q: search,
      errorType,
      filters: {
        birthYear,
        birthMonth,
        deathYear,
        deathMonth,
        ageDaysMin,
        ageDaysMax,
        ageYearsMin,
        ageYearsMax,
        ageMonthsMin,
        ageMonthsMax,
      },
    };
  }
}
