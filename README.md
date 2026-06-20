# Local Calendar Age Processor

React + Node application for processing civil-registration CSV files against a non-Gregorian local calendar. Calendar dates are resolved only through `calendar.csv`; JavaScript `Date` is not used for age calculations.

## Run

```bash
npm install
npm run dev
```

Open the printed local URL. The dev server hosts both the Express API and Vite frontend.

## Test

```bash
npm test
```

## Sample Data

- Calendar: `complete_csv/Q1_Sample_Calendar_Complete_Sequence.csv`
- Civil registration: `sample_civilRegistration/Q1_Sample_CivilRegistration.csv`

The UI also includes a `Sample` button for loading the bundled calendar directly.

## Calendar Inputs

The calendar upload accepts either format:

- Generated mapping: `Seq,Date,Month,Year`
- Raw observations: `Seq,Clear?,Full ?,#Scutes`

For raw observations, the backend derives `Date`, `Month`, and `Year` before building the lookup indexes.

## Processing Model

- `calendar.csv` is parsed and validated into in-memory lookup indexes.
- `civilregistration.csv` is streamed server-side with `csv-parse`.
- Processed rows and duplicate-ID state are persisted in SQLite under `data/`.
- Results are queried through backend pagination, filtering, and sorting.
- The frontend renders only the visible rows for the selected result page.
