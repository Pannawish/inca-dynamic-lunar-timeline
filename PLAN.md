# Implementation Plan

1. Inspect the repository assets, sample calendar CSV, and screenshots to confirm the local-calendar rules, file shapes, and expected sample outputs.
2. Scaffold a JavaScript-only React + Vite application served by a lightweight Express backend.
3. Implement backend calendar ingestion:
   - Stream/parse `calendar.csv`.
   - Normalize BOM-prefixed headers and validate required columns.
   - Validate continuous unique `Seq` values and unique local dates.
   - Build indexed metadata for date-to-sequence, sequence-to-date, month lengths, and year month ordering.
4. Implement local age calculation from calendar indexes only:
   - Resolve birth/death dates through `(year, month, day)` lookups.
   - Compute elapsed days from sequence difference.
   - Compute completed local years and then completed local months using clamped anniversaries.
5. Implement scalable civil-registration processing:
   - Accept uploaded files through Express.
   - Stream rows with a CSV parser.
   - Validate rows incrementally, detect duplicate IDs with SQLite, batch inserts, and track summary counters.
   - Persist processed results and useful indexed columns in SQLite.
   - Expose progress, cancellation, summary, and paginated/filterable/sortable results APIs.
6. Build the frontend:
   - Dataset upload/drop controls with file metadata, status, progress, reset, and sample-calendar loading.
   - Summary dashboard for processed results.
   - Backend-paginated results table with a fixed-height virtualized viewport, sticky headers, sorting, filtering, loading, empty, and error states.
7. Add tests:
   - Unit tests for calendar validation and local age calculations, including the three required sample results.
   - Processor tests for valid, invalid, duplicate, missing-date, and death-before-birth rows.
   - React Testing Library tests for key UI rendering behavior.
8. Verify with automated tests and run the app locally.
