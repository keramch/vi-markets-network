import React from 'react';

// A time picker in quarter hours (Kera, Dec 8): no market starts at :23, and
// the browser's own time box can't be limited to :00/:15/:30/:45 everywhere.
// Values stay "HH:MM" (24-hour), as stored; '' means not set yet ("Times to
// be confirmed"). A stored time that isn't on a quarter hour stays selectable,
// so opening an old market never changes its time.

const QUARTER_HOURS: string[] = Array.from({ length: 96 }, (_, i) =>
  `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`
);

export const timeLabel = (value: string): string => {
  const [h, m] = value.split(':').map(Number);
  const suffix = h < 12 ? 'am' : 'pm';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
};

interface TimeSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  emptyLabel?: string;
}

const TimeSelect: React.FC<TimeSelectProps> = ({ id, value, onChange, className, emptyLabel = 'Not set' }) => {
  const options = value && !QUARTER_HOURS.includes(value)
    ? [...QUARTER_HOURS, value].sort()
    : QUARTER_HOURS;
  return (
    <select id={id} value={value} onChange={e => onChange(e.target.value)} className={className}>
      <option value="">{emptyLabel}</option>
      {options.map(t => <option key={t} value={t}>{timeLabel(t)}</option>)}
    </select>
  );
};

export default TimeSelect;
