import { useMemo, useState } from 'react';
import { ArrowDownUp, ChevronLeft, ChevronRight, Loader2, RotateCcw, Search } from 'lucide-react';
import { formatNumber } from './api.js';

const ROW_HEIGHT = 52;
const VIEWPORT_HEIGHT = 416;

const COLUMNS = [
  { key: 'id', sortKey: 'id', label: 'ID' },
  { key: 'birth_dt', sortKey: 'birth_dt', label: 'Birth date' },
  { key: 'dead_dt', sortKey: 'dead_dt', label: 'Death date' },
  { key: 'age_in_days', sortKey: 'age_in_days', label: 'Age days' },
  { key: 'age_local_display', sortKey: 'age_years', label: 'Local age' },
  { key: 'is_valid', sortKey: 'is_valid', label: 'Status' },
  { key: 'error_message', sortKey: 'error_message', label: 'Error' },
];

const ERROR_OPTIONS = [
  ['all', 'Any error'],
  ['missing_id', 'Missing ID'],
  ['duplicate_id', 'Duplicate ID'],
  ['invalid_birth_format', 'Bad birth format'],
  ['invalid_death_format', 'Bad death format'],
  ['birth_not_found', 'Birth not found'],
  ['death_not_found', 'Death not found'],
  ['death_before_birth', 'Death before birth'],
];

const DEFAULT_FILTERS = {
  errorType: 'all',
  birthYear: '',
  birthMonth: '',
  deathYear: '',
  deathMonth: '',
  ageDaysMin: '',
  ageDaysMax: '',
  ageYearsMin: '',
  ageYearsMax: '',
  ageMonthsMin: '',
  ageMonthsMax: '',
};

function NumericFilter({ label, value, min = 0, max, onChange }) {
  return (
    <label className="filter-field">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        inputMode="numeric"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function renderCell(row, key) {
  if (key === 'age_in_days') return formatNumber(row.age_in_days);
  if (key === 'age_local_display') return row.age_local_display || '-';
  if (key === 'is_valid') {
    return <span className={`validity-pill ${row.is_valid ? 'valid' : 'invalid'}`}>{row.is_valid ? 'Valid' : 'Invalid'}</span>;
  }
  return row[key] || '-';
}

export function ResultsTable({
  rows,
  total,
  page,
  pageSize,
  loading,
  error,
  sortBy,
  sortDir,
  validFilter,
  search,
  filters = DEFAULT_FILTERS,
  activeFilterCount = 0,
  onSort,
  onPageChange,
  onPageSizeChange,
  onValidFilterChange,
  onSearchChange,
  onFilterChange = () => {},
  onClearFilters = () => {},
}) {
  const [scrollTop, setScrollTop] = useState(0);
  const pageCount = Math.max(1, Math.ceil((total || 0) / pageSize));

  const visible = useMemo(() => {
    const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 4);
    const count = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT) + 8;
    const end = Math.min(rows.length, start + count);
    return rows.slice(start, end).map((row, offset) => ({
      row,
      index: start + offset,
    }));
  }, [rows, scrollTop]);

  const handleSort = (column) => {
    onSort(column.sortKey);
  };

  return (
    <section className="results-section" aria-label="Results table">
      <div className="section-heading">
        <h2>Results</h2>
        <span className="section-note">{formatNumber(total)} rows</span>
      </div>

      <div className="result-controls">
        <label className="search-control">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={search}
            placeholder="ID contains"
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </label>

        <label>
          <span>Validation</span>
          <select value={validFilter} onChange={(event) => onValidFilterChange(event.target.value)}>
            <option value="all">All</option>
            <option value="valid">Valid</option>
            <option value="invalid">Invalid</option>
          </select>
        </label>

        <label>
          <span>Page size</span>
          <select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))}>
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={200}>200</option>
            <option value={500}>500</option>
          </select>
        </label>

        <button
          type="button"
          className="secondary-action"
          onClick={onClearFilters}
          disabled={activeFilterCount === 0}
        >
          <RotateCcw size={16} aria-hidden="true" />
          Clear {activeFilterCount ? `(${activeFilterCount})` : ''}
        </button>
      </div>

      <div className="filter-grid" aria-label="Advanced filters">
        <label className="filter-field">
          <span>Error type</span>
          <select value={filters.errorType} onChange={(event) => onFilterChange('errorType', event.target.value)}>
            {ERROR_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>

        <NumericFilter label="Birth year" value={filters.birthYear} min={1} onChange={(value) => onFilterChange('birthYear', value)} />
        <NumericFilter label="Birth month" value={filters.birthMonth} min={1} max={13} onChange={(value) => onFilterChange('birthMonth', value)} />
        <NumericFilter label="Death year" value={filters.deathYear} min={1} onChange={(value) => onFilterChange('deathYear', value)} />
        <NumericFilter label="Death month" value={filters.deathMonth} min={1} max={13} onChange={(value) => onFilterChange('deathMonth', value)} />
        <NumericFilter label="Min days" value={filters.ageDaysMin} onChange={(value) => onFilterChange('ageDaysMin', value)} />
        <NumericFilter label="Max days" value={filters.ageDaysMax} onChange={(value) => onFilterChange('ageDaysMax', value)} />
        <NumericFilter label="Min years" value={filters.ageYearsMin} onChange={(value) => onFilterChange('ageYearsMin', value)} />
        <NumericFilter label="Max years" value={filters.ageYearsMax} onChange={(value) => onFilterChange('ageYearsMax', value)} />
        <NumericFilter label="Min months" value={filters.ageMonthsMin} max={13} onChange={(value) => onFilterChange('ageMonthsMin', value)} />
        <NumericFilter label="Max months" value={filters.ageMonthsMax} max={13} onChange={(value) => onFilterChange('ageMonthsMax', value)} />
      </div>

      <div className="table-shell">
        <div className="table-grid table-header" role="row">
          {COLUMNS.map((column) => (
            <button
              key={column.key}
              type="button"
              className={sortBy === column.sortKey ? 'sorted' : ''}
              onClick={() => handleSort(column)}
              title={`Sort by ${column.label}`}
            >
              <span>{column.label}</span>
              <ArrowDownUp size={14} aria-hidden="true" />
            </button>
          ))}
        </div>

        <div
          className="virtual-body"
          style={{ height: VIEWPORT_HEIGHT }}
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        >
          {loading ? (
            <div className="table-state">
              <Loader2 size={20} aria-hidden="true" />
              Loading
            </div>
          ) : error ? (
            <div className="table-state danger">{error}</div>
          ) : rows.length === 0 ? (
            <div className="table-state">No rows</div>
          ) : (
            <div className="virtual-spacer" style={{ height: rows.length * ROW_HEIGHT }}>
              {visible.map(({ row, index }) => (
                <div
                  className="table-grid table-row"
                  role="row"
                  key={`${row.row_number}-${row.id}`}
                  style={{ transform: `translateY(${index * ROW_HEIGHT}px)` }}
                >
                  {COLUMNS.map((column) => (
                    <div key={column.key} title={String(row[column.key] ?? '')}>
                      {renderCell(row, column.key)}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="pagination">
        <button type="button" className="icon-button" onClick={() => onPageChange(page - 1)} disabled={page <= 1 || loading} title="Previous page">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <span>
          Page {formatNumber(page)} of {formatNumber(pageCount)}
        </span>
        <button type="button" className="icon-button" onClick={() => onPageChange(page + 1)} disabled={page >= pageCount || loading} title="Next page">
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
