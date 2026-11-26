import React from 'react';

export function Card({ title, hint, right, children, className = '', bodyClass = '' }: {
  title?: React.ReactNode;
  hint?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClass?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {title && (
        <header className="card-hd">
          <div style={{ minWidth: 0 }}>
            <h2>{title}</h2>
            {hint && <div className="hint" style={{ marginTop: 3 }}>{hint}</div>}
          </div>
          <div style={{ marginLeft: 'auto' }}>{right}</div>
        </header>
      )}
      <div className={`card-bd ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function Field({ label, value, children, full }: {
  label: React.ReactNode;
  value?: React.ReactNode;
  children: React.ReactNode;
  full?: boolean;
}) {
  return (
    <div className={`field ${full ? 'full' : ''}`}>
      <label>{label}{value !== undefined && <output>{value}</output>}</label>
      {children}
    </div>
  );
}

export function NumberInput({ value, onChange, min, max, step, disabled }: {
  value: number;
  onChange: (v: number) => void;
  min?: number; max?: number; step?: number; disabled?: boolean;
}) {
  return (
    <input
      className="input" type="number" value={Number.isFinite(value) ? value : ''}
      min={min} max={max} step={step} disabled={disabled}
      onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))}
    />
  );
}

export function Slider({ value, onChange, min, max, step, format }: {
  value: number; onChange: (v: number) => void; min: number; max: number; step: number; format?: (v: number) => string;
}) {
  return (
    <Field label="数值" value={format ? format(value) : value} >
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </Field>
  );
}

export function Badge({ tone, children }: { tone?: 'good' | 'warn' | 'bad' | 'accent'; children: React.ReactNode }) {
  return <span className={`badge ${tone ?? ''}`}>{children}</span>;
}

export function Kpi({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return <div className="kpi"><div className="label">{label}</div><div className="value">{value}</div>{sub && <div className="sub">{sub}</div>}</div>;
}

export function Empty({ icon = '🛰️', title, children }: { icon?: string; title: string; children?: React.ReactNode }) {
  return <div className="empty"><div className="big">{icon}</div><strong>{title}</strong><div>{children}</div></div>;
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
