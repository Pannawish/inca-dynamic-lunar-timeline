import fs from 'node:fs';
import { parse } from 'csv-parse';

const MAPPED_HEADERS = ['Seq', 'Date', 'Month', 'Year'];
const OBSERVATION_HEADER_ALIASES = {
  seq: ['Seq'],
  clear: ['Clear?', 'Clear Sky ?', 'Clear Sky?', 'Clear'],
  full: ['Full ?', 'Full?', 'Appears Full Moon ?', 'Appears Full Moon?', 'Full Moon?'],
  scutes: [
    '#Scutes',
    'Scutes',
    'Observed Shining Dorsal Scutes (0 - 13)',
    'Observed Shining Dorsal Scutes (0 – 13)',
    'Observed Shining Dorsal Scutes (0-13)',
    'Observed Shining Dorsal Scutes (0–13)',
  ],
};

export function normalizeHeader(header) {
  return String(header ?? '').replace(/^\uFEFF/, '').trim();
}

export function dateKey(year, month, day) {
  return `${year}:${month}:${day}`;
}

export function monthKey(year, month) {
  return `${year}:${month}`;
}

function parseInteger(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parseBoolean(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (text === 'true') return true;
  if (text === 'false') return false;
  return null;
}

function pushError(errors, rowNumber, message) {
  errors.push(rowNumber ? `Row ${rowNumber}: ${message}` : message);
}

function comparableHeader(value) {
  return normalizeHeader(value)
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function findHeader(headers, aliases) {
  const normalizedAliases = aliases.map(comparableHeader);
  return headers.find((header) => normalizedAliases.includes(comparableHeader(header))) ?? null;
}

function getCalendarFormat(headers) {
  const mappedMissing = MAPPED_HEADERS.filter((header) => !headers.includes(header));
  if (!mappedMissing.length) {
    return {
      type: 'mapped',
      headers: {
        seq: 'Seq',
        day: 'Date',
        month: 'Month',
        year: 'Year',
      },
    };
  }

  const observationHeaders = {
    seq: findHeader(headers, OBSERVATION_HEADER_ALIASES.seq),
    clear: findHeader(headers, OBSERVATION_HEADER_ALIASES.clear),
    full: findHeader(headers, OBSERVATION_HEADER_ALIASES.full),
    scutes: findHeader(headers, OBSERVATION_HEADER_ALIASES.scutes),
  };
  const observationMissing = Object.entries(observationHeaders)
    .filter(([, header]) => !header)
    .map(([name]) => name);

  if (!observationMissing.length) {
    return {
      type: 'observations',
      headers: observationHeaders,
    };
  }

  return {
    type: 'unknown',
    mappedMissing,
    observationMissing,
  };
}

export class CalendarIndex {
  constructor({ dateToSeq, seqToDate, monthLengths, yearMonths, firstSeq, lastSeq, firstDate, lastDate }) {
    this.dateToSeq = dateToSeq;
    this.seqToDate = seqToDate;
    this.monthLengths = monthLengths;
    this.yearMonths = yearMonths;
    this.firstSeq = firstSeq;
    this.lastSeq = lastSeq;
    this.firstDate = firstDate;
    this.lastDate = lastDate;
  }

  lookupDate(localDate) {
    const seq = this.dateToSeq.get(dateKey(localDate.year, localDate.month, localDate.day));
    if (seq == null) return null;
    return this.seqToDate.get(seq);
  }

  getDateBySeq(seq) {
    return this.seqToDate.get(seq) ?? null;
  }

  getMonthsInYear(year) {
    return this.yearMonths.get(year) ?? [];
  }

  getLastMonthInYear(year) {
    const months = this.getMonthsInYear(year);
    return months.length ? months[months.length - 1] : null;
  }

  getMonthLength(year, month) {
    return this.monthLengths.get(monthKey(year, month)) ?? null;
  }

  clampToValidDate(year, month, day) {
    let targetMonth = month;
    let monthLength = this.getMonthLength(year, targetMonth);

    if (monthLength == null) {
      const lastMonth = this.getLastMonthInYear(year);
      if (lastMonth == null) return null;
      targetMonth = lastMonth;
      monthLength = this.getMonthLength(year, targetMonth);
    }

    const clampedDay = Math.min(day, monthLength);
    return this.lookupDate({ year, month: targetMonth, day: clampedDay });
  }

  anniversaryForYear(birthDate, completedYears) {
    return this.clampToValidDate(
      birthDate.year + completedYears,
      birthDate.month,
      birthDate.day,
    );
  }

  nextMonth(year, month) {
    const months = this.getMonthsInYear(year);
    const monthIndex = months.indexOf(month);
    if (monthIndex >= 0 && monthIndex < months.length - 1) {
      return { year, month: months[monthIndex + 1] };
    }

    const nextYear = year + 1;
    const nextYearMonths = this.getMonthsInYear(nextYear);
    if (!nextYearMonths.length) return null;
    return { year: nextYear, month: nextYearMonths[0] };
  }

  monthAnniversaryFrom(anchorDate, birthDay, monthsToAdd) {
    let cursor = { year: anchorDate.year, month: anchorDate.month };

    for (let index = 0; index < monthsToAdd; index += 1) {
      const next = this.nextMonth(cursor.year, cursor.month);
      if (!next) return null;
      cursor = next;
    }

    return this.clampToValidDate(cursor.year, cursor.month, birthDay);
  }
}

export async function parseCalendarFile(filePath) {
  return parseCalendarStream(fs.createReadStream(filePath));
}

export async function parseCalendarStream(stream) {
  const errors = [];
  const warnings = [];
  let headers = [];
  let format = null;
  let rowCount = 0;
  let previousSeq = null;
  let firstSeq = null;
  let lastSeq = null;
  let firstDate = null;
  let lastDate = null;
  let derivedDay = 1;
  let derivedMonth = 1;
  let derivedYear = 1;
  let derivedYearHasThirteenMonths = null;

  const dateToSeq = new Map();
  const seqToDate = new Map();
  const daysByMonth = new Map();
  const monthsByYear = new Map();

  const parser = parse({
    bom: true,
    columns: (rawHeaders) => {
      headers = rawHeaders.map(normalizeHeader);
      format = getCalendarFormat(headers);
      if (format.type === 'unknown') {
        throw new Error(
          'calendar.csv must contain either mapped columns Seq, Date, Month, Year or raw observation columns Seq, Clear?, Full ?, #Scutes',
        );
      }
      return headers;
    },
    skip_empty_lines: true,
    trim: true,
  });

  const addCalendarRecord = ({ seq, day, month, year, rowNumber }) => {
    if (seq == null) pushError(errors, rowNumber, 'Seq must be a non-negative integer');
    if (day == null || day < 1) pushError(errors, rowNumber, 'Date must be a positive integer');
    if (month == null || month < 1) pushError(errors, rowNumber, 'Month must be a positive integer');
    if (year == null || year < 1) pushError(errors, rowNumber, 'Year must be a positive integer');
    if (seq == null || day == null || month == null || year == null || day < 1 || month < 1 || year < 1) {
      return;
    }

    if (previousSeq != null && seq !== previousSeq + 1) {
      pushError(errors, rowNumber, `Seq must increase continuously by 1; expected ${previousSeq + 1}, got ${seq}`);
    }

    if (seqToDate.has(seq)) {
      pushError(errors, rowNumber, `Duplicate Seq ${seq}`);
    }

    const currentDateKey = dateKey(year, month, day);
    if (dateToSeq.has(currentDateKey)) {
      pushError(errors, rowNumber, `Duplicate local date ${day}-${month}-${year}`);
    }

    const currentMonthKey = monthKey(year, month);
    if (!daysByMonth.has(currentMonthKey)) daysByMonth.set(currentMonthKey, new Set());
    daysByMonth.get(currentMonthKey).add(day);

    if (!monthsByYear.has(year)) monthsByYear.set(year, new Set());
    monthsByYear.get(year).add(month);

    const localDate = { seq, day, month, year };
    dateToSeq.set(currentDateKey, seq);
    seqToDate.set(seq, localDate);
    previousSeq = seq;
    if (firstSeq == null) {
      firstSeq = seq;
      firstDate = localDate;
    }
    lastSeq = seq;
    lastDate = localDate;
  };

  const advanceDerivedDate = ({ full, clear }) => {
    const startsNewMonthTomorrow =
      (derivedDay >= 28 && derivedDay <= 30 && full && clear) ||
      derivedDay >= 31;

    if (!startsNewMonthTomorrow) {
      derivedDay += 1;
      return;
    }

    derivedDay = 1;
    if (derivedMonth === 12) {
      if (derivedYearHasThirteenMonths) {
        derivedMonth = 13;
      } else {
        derivedMonth = 1;
        derivedYear += 1;
        derivedYearHasThirteenMonths = null;
      }
      return;
    }

    if (derivedMonth === 13) {
      derivedMonth = 1;
      derivedYear += 1;
      derivedYearHasThirteenMonths = null;
      return;
    }

    derivedMonth += 1;
  };

  try {
    for await (const row of stream.pipe(parser)) {
      rowCount += 1;
      const rowNumber = rowCount + 1;

      if (format.type === 'mapped') {
        addCalendarRecord({
          seq: parseInteger(row[format.headers.seq]),
          day: parseInteger(row[format.headers.day]),
          month: parseInteger(row[format.headers.month]),
          year: parseInteger(row[format.headers.year]),
          rowNumber,
        });
        continue;
      }

      const seq = parseInteger(row[format.headers.seq]);
      const clear = parseBoolean(row[format.headers.clear]);
      const full = parseBoolean(row[format.headers.full]);
      const scutes = parseInteger(row[format.headers.scutes]);

      if (clear == null) pushError(errors, rowNumber, `${format.headers.clear} must be TRUE or FALSE`);
      if (full == null) pushError(errors, rowNumber, `${format.headers.full} must be TRUE or FALSE`);
      if (scutes == null || scutes < 0 || scutes > 13) {
        pushError(errors, rowNumber, `${format.headers.scutes} must be an integer from 0 to 13`);
      }

      addCalendarRecord({
        seq,
        day: derivedDay,
        month: derivedMonth,
        year: derivedYear,
        rowNumber,
      });

      if (derivedMonth === 12 && derivedDay === 1 && scutes != null) {
        derivedYearHasThirteenMonths = scutes === 13;
      }

      advanceDerivedDate({
        full: full === true,
        clear: clear === true,
      });
    }
  } catch (error) {
    pushError(errors, null, error.message);
  }

  if (!headers.length) {
    pushError(errors, null, 'calendar.csv appears to be empty');
  }

  const monthLengths = new Map();
  const yearMonths = new Map();
  const maxYear = monthsByYear.size ? Math.max(...monthsByYear.keys()) : null;
  const finalMonthKey = lastDate ? monthKey(lastDate.year, lastDate.month) : null;

  for (const [key, days] of daysByMonth.entries()) {
    const [yearText, monthText] = key.split(':');
    const year = Number(yearText);
    const month = Number(monthText);
    const maxDay = Math.max(...days);
    const isFinalPartialMonth = key === finalMonthKey && maxDay < 28;

    for (let day = 1; day <= maxDay; day += 1) {
      if (!days.has(day)) {
        pushError(errors, null, `Month ${month} in year ${year} is missing local day ${day}`);
      }
    }

    if (!isFinalPartialMonth && (maxDay < 28 || maxDay > 31)) {
      pushError(errors, null, `Month ${month} in year ${year} has ${maxDay} days; expected 28-31`);
    } else if (isFinalPartialMonth) {
      warnings.push(`Final month ${month} in year ${year} is partial with ${maxDay} day(s)`);
    }

    monthLengths.set(key, maxDay);
  }

  for (const [year, months] of monthsByYear.entries()) {
    const sortedMonths = [...months].sort((left, right) => left - right);
    yearMonths.set(year, sortedMonths);

    const expectedMonths = Array.from({ length: sortedMonths[sortedMonths.length - 1] }, (_, index) => index + 1);
    for (const expectedMonth of expectedMonths) {
      if (!months.has(expectedMonth)) {
        pushError(errors, null, `Year ${year} is missing local month ${expectedMonth}`);
      }
    }

    if (year !== maxYear && sortedMonths.length !== 12 && sortedMonths.length !== 13) {
      pushError(errors, null, `Year ${year} has ${sortedMonths.length} months; expected 12 or 13`);
    }
  }

  if (errors.length) {
    const details = errors.slice(0, 20).join('; ');
    const suffix = errors.length > 20 ? `; plus ${errors.length - 20} more error(s)` : '';
    throw new Error(`${details}${suffix}`);
  }

  return {
    index: new CalendarIndex({
      dateToSeq,
      seqToDate,
      monthLengths,
      yearMonths,
      firstSeq,
      lastSeq,
      firstDate,
      lastDate,
    }),
    meta: {
      headers,
      rowCount,
      sourceFormat: format?.type ?? 'unknown',
      firstSeq,
      lastSeq,
      firstDate,
      lastDate,
      years: yearMonths.size,
      warnings,
    },
  };
}
