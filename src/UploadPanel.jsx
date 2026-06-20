import { useRef, useState } from 'react';
import { CheckCircle2, FileUp, Loader2, Trash2, UploadCloud, XCircle } from 'lucide-react';
import { formatBytes, formatNumber } from './api.js';

function StatusBadge({ status, error }) {
  if (error) {
    return (
      <span className="status-badge danger">
        <XCircle size={15} aria-hidden="true" />
        Error
      </span>
    );
  }

  if (status === 'loading' || status === 'uploading' || status === 'processing') {
    return (
      <span className="status-badge working">
        <Loader2 size={15} aria-hidden="true" />
        {status === 'processing' ? 'Processing' : 'Uploading'}
      </span>
    );
  }

  if (status === 'loaded' || status === 'completed') {
    return (
      <span className="status-badge good">
        <CheckCircle2 size={15} aria-hidden="true" />
        Ready
      </span>
    );
  }

  return <span className="status-badge neutral">Waiting</span>;
}

export function UploadPanel({
  title,
  file,
  loadedName,
  loadedSize,
  rowCount,
  headers = [],
  warnings = [],
  status = 'idle',
  error,
  progress = 0,
  disabled = false,
  actions,
  onSelectFile,
  onUpload,
  onClear,
}) {
  const inputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);
  const currentName = file?.name || loadedName;
  const currentSize = file?.size ?? loadedSize;

  const chooseFile = () => inputRef.current?.click();

  const handleDrop = (event) => {
    event.preventDefault();
    setDragActive(false);
    const [droppedFile] = event.dataTransfer.files;
    if (droppedFile && !disabled) onSelectFile(droppedFile);
  };

  return (
    <section className="upload-panel" aria-label={title}>
      <div className="panel-heading">
        <div>
          <h2>{title}</h2>
          <StatusBadge status={status} error={error} />
        </div>
        <div className="panel-actions">
          {actions}
          {onClear ? (
            <button type="button" className="icon-button subtle" onClick={onClear} title="Reset" disabled={disabled && !currentName}>
              <Trash2 size={17} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <button
        type="button"
        className={`drop-zone ${dragActive ? 'drag-active' : ''}`}
        onClick={chooseFile}
        onDragEnter={(event) => {
          event.preventDefault();
          setDragActive(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        disabled={disabled}
      >
        <UploadCloud size={22} aria-hidden="true" />
        <span>{currentName || 'Select CSV'}</span>
        {currentSize ? <small>{formatBytes(currentSize)}</small> : null}
      </button>

      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        accept=".csv,text/csv"
        onChange={(event) => {
          const [selected] = event.target.files;
          if (selected) onSelectFile(selected);
          event.target.value = '';
        }}
      />

      <div className="file-meta">
        <span>Rows: {rowCount == null ? '-' : formatNumber(rowCount)}</span>
        <span>Headers: {headers.length ? headers.length : '-'}</span>
      </div>

      {headers.length ? (
        <div className="header-list" aria-label={`${title} detected headers`}>
          {headers.map((header) => (
            <span key={header}>{header}</span>
          ))}
        </div>
      ) : null}

      {warnings.length ? (
        <div className="warning-list">
          {warnings.slice(0, 2).map((warning) => (
            <span key={warning}>{warning}</span>
          ))}
        </div>
      ) : null}

      {status === 'uploading' || status === 'processing' ? (
        <div className="progress" aria-label={`${title} progress`}>
          <span style={{ width: `${Math.max(2, Math.min(100, progress))}%` }} />
        </div>
      ) : null}

      {error ? <p className="panel-error">{error}</p> : null}

      <button
        type="button"
        className="primary-action"
        onClick={onUpload}
        disabled={disabled || !file || status === 'uploading' || status === 'processing'}
      >
        <FileUp size={17} aria-hidden="true" />
        Upload
      </button>
    </section>
  );
}
