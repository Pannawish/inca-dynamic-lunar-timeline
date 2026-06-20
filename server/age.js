export const ERROR_CODES = {
  MISSING_ID: 'MISSING_ID',
  DUPLICATE_ID: 'DUPLICATE_ID',
  INVALID_BIRTH_DATE_FORMAT: 'INVALID_BIRTH_DATE_FORMAT',
  INVALID_DEATH_DATE_FORMAT: 'INVALID_DEATH_DATE_FORMAT',
  BIRTH_DATE_NOT_FOUND: 'BIRTH_DATE_NOT_FOUND',
  DEATH_DATE_NOT_FOUND: 'DEATH_DATE_NOT_FOUND',
  DEATH_BEFORE_BIRTH: 'DEATH_BEFORE_BIRTH',
};

const ERROR_MESSAGES = {
  [ERROR_CODES.MISSING_ID]: 'Missing id',
  [ERROR_CODES.DUPLICATE_ID]: 'Duplicate id',
  [ERROR_CODES.INVALID_BIRTH_DATE_FORMAT]: 'Invalid birth_dt format',
  [ERROR_CODES.INVALID_DEATH_DATE_FORMAT]: 'Invalid dead_dt format',
  [ERROR_CODES.BIRTH_DATE_NOT_FOUND]: 'Birth date not found in calendar',
  [ERROR_CODES.DEATH_DATE_NOT_FOUND]: 'Death date not found in calendar',
  [ERROR_CODES.DEATH_BEFORE_BIRTH]: 'Death date is before birth date',
};

export function parseLocalDateText(value) {
  const text = String(value ?? '').trim();
  const match = /^(\d{1,2})-(\d{1,2})-(\d{1,4})$/.exec(text);
  if (!match) return null;

  const [, dayText, monthText, yearText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);

  if (!Number.isSafeInteger(day) || !Number.isSafeInteger(month) || !Number.isSafeInteger(year)) {
    return null;
  }
  if (day < 1 || month < 1 || year < 1) return null;

  return { day, month, year };
}

function resolveDate(calendar, value, invalidCode, missingCode, errors) {
  const parsed = parseLocalDateText(value);
  if (!parsed) {
    errors.push(invalidCode);
    return { parsed: null, resolved: null };
  }

  const resolved = calendar.lookupDate(parsed);
  if (!resolved) {
    errors.push(missingCode);
    return { parsed, resolved: null };
  }

  return { parsed, resolved };
}

function compareSeq(left, right) {
  return left.seq - right.seq;
}

export function calculateLocalAge(calendar, birthDate, deathDate) {
  const maxCandidateYears = Math.max(0, deathDate.year - birthDate.year);
  let low = 0;
  let high = maxCandidateYears;
  let completedYears = 0;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const anniversary = calendar.anniversaryForYear(birthDate, mid);

    if (anniversary && compareSeq(anniversary, deathDate) <= 0) {
      completedYears = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const yearAnniversary = calendar.anniversaryForYear(birthDate, completedYears);
  let completedMonths = 0;

  for (let candidateMonths = 1; candidateMonths <= 24; candidateMonths += 1) {
    const monthAnniversary = calendar.monthAnniversaryFrom(
      yearAnniversary,
      birthDate.day,
      candidateMonths,
    );

    if (!monthAnniversary || compareSeq(monthAnniversary, deathDate) > 0) {
      break;
    }

    completedMonths = candidateMonths;
  }

  return {
    years: completedYears,
    months: completedMonths,
    display: `${completedYears}/${completedMonths}`,
  };
}

export function buildProcessedCivilRow(row, calendar, { rowNumber, isDuplicate = false } = {}) {
  const id = String(row.id ?? '').trim();
  const birthText = String(row.birth_dt ?? '').trim();
  const deathText = String(row.dead_dt ?? '').trim();
  const errors = [];

  if (!id) errors.push(ERROR_CODES.MISSING_ID);
  if (isDuplicate) errors.push(ERROR_CODES.DUPLICATE_ID);

  const birth = resolveDate(
    calendar,
    birthText,
    ERROR_CODES.INVALID_BIRTH_DATE_FORMAT,
    ERROR_CODES.BIRTH_DATE_NOT_FOUND,
    errors,
  );
  const death = resolveDate(
    calendar,
    deathText,
    ERROR_CODES.INVALID_DEATH_DATE_FORMAT,
    ERROR_CODES.DEATH_DATE_NOT_FOUND,
    errors,
  );

  let ageInDays = null;
  let ageYears = null;
  let ageMonths = null;
  let ageLocalDisplay = null;

  if (birth.resolved && death.resolved) {
    ageInDays = death.resolved.seq - birth.resolved.seq;
    if (ageInDays < 0) {
      errors.push(ERROR_CODES.DEATH_BEFORE_BIRTH);
      ageInDays = null;
    } else {
      const localAge = calculateLocalAge(calendar, birth.resolved, death.resolved);
      ageYears = localAge.years;
      ageMonths = localAge.months;
      ageLocalDisplay = localAge.display;
    }
  }

  return {
    row_number: rowNumber,
    id,
    birth_dt: birthText,
    dead_dt: deathText,
    birth_seq: birth.resolved?.seq ?? null,
    death_seq: death.resolved?.seq ?? null,
    age_in_days: ageInDays,
    age_years: ageYears,
    age_months: ageMonths,
    age_local_display: ageLocalDisplay,
    is_valid: errors.length === 0,
    error_codes: errors,
    error_message: errors.map((code) => ERROR_MESSAGES[code] ?? code).join('; '),
    birth_year: birth.parsed?.year ?? null,
    birth_month: birth.parsed?.month ?? null,
    death_year: death.parsed?.year ?? null,
    death_month: death.parsed?.month ?? null,
  };
}
