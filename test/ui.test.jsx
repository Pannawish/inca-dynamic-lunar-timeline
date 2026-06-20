import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ResultsTable } from '../src/ResultsTable.jsx';
import { SummaryDashboard } from '../src/SummaryDashboard.jsx';

describe('React UI components', () => {
  it('renders summary counters', () => {
    render(<SummaryDashboard summary={{
      status: 'completed',
      processed_rows: 3,
      valid_rows: 2,
      invalid_rows: 1,
      average_age_days: 123.4,
      min_age: 10,
      max_age: 999,
      duplicate_ids: 1,
      calendar_date_lookup_failures: 2,
    }} />);

    expect(screen.getByText('Total records')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Lookup failures')).toBeInTheDocument();
    expect(screen.getAllByText('2')).toHaveLength(2);
  });

  it('renders a paginated virtualized result table and emits sorting', () => {
    const onSort = vi.fn();
    render(<ResultsTable
      rows={[{
        row_number: 1,
        id: '1000001',
        birth_dt: '11-03-003',
        dead_dt: '31-11-011',
        age_in_days: 3074,
        age_local_display: '8/8',
        is_valid: true,
        error_message: '',
      }]}
      total={1}
      page={1}
      pageSize={100}
      loading={false}
      error=""
      sortBy="row_number"
      sortDir="asc"
      validFilter="all"
      search=""
      onSort={onSort}
      onPageChange={vi.fn()}
      onPageSizeChange={vi.fn()}
      onValidFilterChange={vi.fn()}
      onSearchChange={vi.fn()}
    />);

    expect(screen.getByText('1000001')).toBeInTheDocument();
    expect(screen.getByText('3,074')).toBeInTheDocument();
    expect(screen.getByText('8/8')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Age days/i }));
    expect(onSort).toHaveBeenCalledWith('age_in_days');
  });
});
