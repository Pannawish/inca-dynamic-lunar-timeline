import { AlertTriangle, CalendarSearch, CheckCircle2, Gauge, Hash, Sigma, XCircle } from 'lucide-react';
import { formatNumber } from './api.js';

function SummaryCard({ label, value, icon: Icon, tone = 'neutral' }) {
  return (
    <article className={`summary-card ${tone}`}>
      <div className="summary-icon">
        <Icon size={18} aria-hidden="true" />
      </div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </article>
  );
}

export function SummaryDashboard({ summary }) {
  const cards = [
    ['Total records', summary?.processed_rows, Sigma, 'neutral'],
    ['Valid records', summary?.valid_rows, CheckCircle2, 'good'],
    ['Invalid records', summary?.invalid_rows, XCircle, 'danger'],
    ['Average days', summary?.average_age_days, Gauge, 'neutral'],
    ['Minimum age', summary?.min_age, Hash, 'neutral'],
    ['Maximum age', summary?.max_age, Hash, 'neutral'],
    ['Duplicate IDs', summary?.duplicate_ids, AlertTriangle, 'warn'],
    ['Lookup failures', summary?.calendar_date_lookup_failures, CalendarSearch, 'warn'],
  ];

  return (
    <section className="dashboard-section" aria-label="Summary dashboard">
      <div className="section-heading">
        <h2>Summary</h2>
        <span className="section-note">{summary?.status ? summary.status : 'No job'}</span>
      </div>
      <div className="summary-grid">
        {cards.map(([label, value, Icon, tone]) => (
          <SummaryCard
            key={label}
            label={label}
            value={formatNumber(value, label === 'Average days' ? { maximumFractionDigits: 1 } : undefined)}
            icon={Icon}
            tone={tone}
          />
        ))}
      </div>
    </section>
  );
}
