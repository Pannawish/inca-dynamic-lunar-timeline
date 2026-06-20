import { useCallback, useEffect, useMemo, useState } from 'react';
import { Database, PlayCircle, RotateCcw, Square } from 'lucide-react';
import { apiFetch, formatBytes, formatNumber, uploadFile } from './api.js';
import { ResultsTable } from './ResultsTable.jsx';
import { SummaryDashboard } from './SummaryDashboard.jsx';
import { UploadPanel } from './UploadPanel.jsx';

const ACTIVE_STATUSES = new Set(['queued', 'processing', 'cancelling']);

const EMPTY_RESULT_FILTERS = {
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

function ProgressLine({ job }) {
  if (!job) return null;

  const percent = job.file_size ? Math.min(100, Math.round((job.bytes_processed / job.file_size) * 100)) : 0;
  return (
    <div className="job-line">
      <span>{job.source_name}</span>
      <span>{formatNumber(job.processed_rows)} processed</span>
      <span>{formatBytes(job.bytes_processed)} / {formatBytes(job.file_size)}</span>
      <span>{job.status}</span>
      {ACTIVE_STATUSES.has(job.status) ? (
        <div className="inline-progress" aria-label="Processing progress">
          <span style={{ width: `${Math.max(2, percent)}%` }} />
        </div>
      ) : null}
    </div>
  );
}

export default function App() {
  const [calendar, setCalendar] = useState({ loaded: false });
  const [calendarFile, setCalendarFile] = useState(null);
  const [calendarStatus, setCalendarStatus] = useState('idle');
  const [calendarProgress, setCalendarProgress] = useState(0);
  const [calendarError, setCalendarError] = useState('');

  const [civilFile, setCivilFile] = useState(null);
  const [civilStatus, setCivilStatus] = useState('idle');
  const [civilProgress, setCivilProgress] = useState(0);
  const [civilError, setCivilError] = useState('');

  const [job, setJob] = useState(null);
  const [summary, setSummary] = useState(null);
  const [rows, setRows] = useState([]);
  const [totalRows, setTotalRows] = useState(0);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [resultsError, setResultsError] = useState('');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [sortBy, setSortBy] = useState('row_number');
  const [sortDir, setSortDir] = useState('asc');
  const [validFilter, setValidFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [resultFilters, setResultFilters] = useState(EMPTY_RESULT_FILTERS);

  const fetchResults = useCallback(async () => {
    const activeJob = job || summary;
    if (!activeJob) {
      setRows([]);
      setTotalRows(0);
      return;
    }

    setResultsLoading(true);
    setResultsError('');
    try {
      const params = new URLSearchParams({
        jobId: activeJob.id,
        page: String(page),
        pageSize: String(pageSize),
        sortBy,
        sortDir,
        valid: validFilter,
        q: search,
        ...resultFilters,
      });
      const payload = await apiFetch(`/api/results?${params.toString()}`);
      setRows(payload.rows);
      setTotalRows(payload.total);
    } catch (error) {
      setResultsError(error.message);
    } finally {
      setResultsLoading(false);
    }
  }, [job, summary, page, pageSize, sortBy, sortDir, validFilter, search, resultFilters]);

  const refreshLatest = useCallback(async () => {
    const [calendarPayload, jobPayload] = await Promise.all([
      apiFetch('/api/calendar'),
      apiFetch('/api/jobs/latest'),
    ]);
    setCalendar(calendarPayload.calendar);
    if (calendarPayload.calendar.loaded) setCalendarStatus('loaded');
    if (jobPayload.job) {
      setJob(jobPayload.job);
      setSummary(jobPayload.job);
      setCivilStatus(jobPayload.job.status === 'completed' ? 'completed' : jobPayload.job.status);
    }
  }, []);

  useEffect(() => {
    refreshLatest().catch((error) => {
      setCalendarError(error.message);
    });
  }, [refreshLatest]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchResults();
    }, 250);
    return () => clearTimeout(timer);
  }, [fetchResults]);

  useEffect(() => {
    if (!job || !ACTIVE_STATUSES.has(job.status)) return undefined;

    const interval = window.setInterval(async () => {
      try {
        const payload = await apiFetch(`/api/jobs/${job.id}`);
        setJob(payload.job);
        setSummary(payload.job);
        if (!ACTIVE_STATUSES.has(payload.job.status)) {
          setCivilStatus(payload.job.status === 'completed' ? 'completed' : 'idle');
          fetchResults();
        }
      } catch (error) {
        setCivilError(error.message);
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [job, fetchResults]);

  const processingPercent = useMemo(() => {
    if (civilStatus === 'uploading') return civilProgress;
    if (job?.file_size) return Math.min(100, Math.round((job.bytes_processed / job.file_size) * 100));
    return 0;
  }, [civilProgress, civilStatus, job]);

  const uploadCalendar = async () => {
    if (!calendarFile) return;
    setCalendarStatus('uploading');
    setCalendarError('');
    setCalendarProgress(0);
    try {
      const payload = await uploadFile('/api/calendar', calendarFile, setCalendarProgress);
      setCalendar(payload.calendar);
      setCalendarStatus('loaded');
      setCalendarFile(null);
    } catch (error) {
      setCalendarStatus('idle');
      setCalendarError(error.message);
    }
  };

  const loadSampleCalendar = async () => {
    setCalendarStatus('loading');
    setCalendarError('');
    try {
      const payload = await apiFetch('/api/calendar/sample', { method: 'POST' });
      setCalendar(payload.calendar);
      setCalendarStatus('loaded');
      setCalendarFile(null);
    } catch (error) {
      setCalendarStatus('idle');
      setCalendarError(error.message);
    }
  };

  const clearCalendar = async () => {
    setCalendarFile(null);
    setCalendarError('');
    await apiFetch('/api/calendar', { method: 'DELETE' });
    setCalendar({ loaded: false });
    setCalendarStatus('idle');
  };

  const processCivil = async () => {
    if (!civilFile || !calendar.loaded) return;
    setCivilStatus('uploading');
    setCivilError('');
    setCivilProgress(0);
    try {
      const payload = await uploadFile('/api/civil', civilFile, setCivilProgress);
      setJob(payload.job);
      setSummary(payload.job);
      setCivilStatus('processing');
      setCivilFile(null);
    } catch (error) {
      setCivilStatus('idle');
      setCivilError(error.message);
    }
  };

  const cancelJob = async () => {
    if (!job) return;
    const payload = await apiFetch(`/api/jobs/${job.id}`, { method: 'DELETE' });
    setJob(payload.job);
    setSummary(payload.job);
    setCivilStatus(payload.job?.status || 'idle');
  };

  const resetJobs = async () => {
    await apiFetch('/api/jobs', { method: 'DELETE' });
    setJob(null);
    setSummary(null);
    setRows([]);
    setTotalRows(0);
    setCivilFile(null);
    setCivilStatus('idle');
    setCivilError('');
    setPage(1);
    setSearch('');
    setValidFilter('all');
    setResultFilters(EMPTY_RESULT_FILTERS);
  };

  const changeSort = (nextSortBy) => {
    setPage(1);
    if (sortBy === nextSortBy) {
      setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(nextSortBy);
      setSortDir('asc');
    }
  };

  const updateResultFilter = (key, value) => {
    setResultFilters((current) => ({
      ...current,
      [key]: value,
    }));
    setPage(1);
  };

  const clearResultFilters = () => {
    setSearch('');
    setValidFilter('all');
    setResultFilters(EMPTY_RESULT_FILTERS);
    setPage(1);
  };

  const activeFilterCount = useMemo(() => {
    let count = search.trim() ? 1 : 0;
    if (validFilter !== 'all') count += 1;
    for (const [key, value] of Object.entries(resultFilters)) {
      if (key === 'errorType') {
        if (value !== 'all') count += 1;
      } else if (String(value).trim()) {
        count += 1;
      }
    }
    return count;
  }, [resultFilters, search, validFilter]);

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">Civil Registration</p>
          <h1>Local Calendar Age Processor</h1>
        </div>
        <div className="header-stats">
          <span>Calendar: {calendar.loaded ? calendar.fileName : 'none'}</span>
          <span>Rows: {summary ? formatNumber(summary.processed_rows) : '-'}</span>
        </div>
      </header>

      <section className="setup-grid" aria-label="Dataset setup">
        <UploadPanel
          title="Calendar CSV"
          file={calendarFile}
          loadedName={calendar.fileName}
          loadedSize={calendar.fileSize}
          rowCount={calendar.rowCount}
          headers={calendar.headers}
          warnings={calendar.warnings}
          status={calendarStatus}
          error={calendarError}
          progress={calendarProgress}
          onSelectFile={setCalendarFile}
          onUpload={uploadCalendar}
          onClear={clearCalendar}
          actions={(
            <button type="button" className="secondary-action" onClick={loadSampleCalendar} disabled={calendarStatus === 'uploading' || calendarStatus === 'loading'}>
              <Database size={17} aria-hidden="true" />
              Sample
            </button>
          )}
        />

        <UploadPanel
          title="Civil Registration CSV"
          file={civilFile}
          loadedName={job?.source_name}
          loadedSize={job?.file_size}
          rowCount={job?.processed_rows}
          headers={job?.headers}
          status={civilStatus}
          error={civilError || job?.error_message}
          progress={processingPercent}
          disabled={!calendar.loaded || civilStatus === 'processing' || civilStatus === 'cancelling'}
          onSelectFile={setCivilFile}
          onUpload={processCivil}
          onClear={resetJobs}
          actions={(
            <>
              {job && ACTIVE_STATUSES.has(job.status) ? (
                <button type="button" className="secondary-action danger" onClick={cancelJob}>
                  <Square size={15} aria-hidden="true" />
                  Cancel
                </button>
              ) : null}
              {civilFile ? (
                <button type="button" className="secondary-action" onClick={processCivil} disabled={!calendar.loaded}>
                  <PlayCircle size={17} aria-hidden="true" />
                  Process
                </button>
              ) : null}
              {job ? (
                <button type="button" className="icon-button subtle" onClick={resetJobs} title="Reset results">
                  <RotateCcw size={17} aria-hidden="true" />
                </button>
              ) : null}
            </>
          )}
        />
      </section>

      <ProgressLine job={job} />

      <SummaryDashboard summary={summary} />

      <ResultsTable
        rows={rows}
        total={totalRows}
        page={page}
        pageSize={pageSize}
        loading={resultsLoading}
        error={resultsError}
        sortBy={sortBy}
        sortDir={sortDir}
        validFilter={validFilter}
        search={search}
        filters={resultFilters}
        activeFilterCount={activeFilterCount}
        onSort={changeSort}
        onPageChange={setPage}
        onPageSizeChange={(value) => {
          setPageSize(value);
          setPage(1);
        }}
        onValidFilterChange={(value) => {
          setValidFilter(value);
          setPage(1);
        }}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
        onFilterChange={updateResultFilter}
        onClearFilters={clearResultFilters}
      />
    </main>
  );
}
