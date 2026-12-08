import React from 'react';

// A time picker in quarter hours (Kera, Dec 8, T176/T181): three short
// dropdowns, hour · minutes · am/pm, instead of one list of 96 times or the
// browser's time box (which can't be limited to :00/:15/:30/:45 everywhere).
// Values stay "HH:MM" (24-hour), as stored; '' means not set yet ("Times to
// be confirmed"), chosen with the hour's "--". A stored minute that isn't a
// quarter (e.g. :23) stays selectable, so opening a market never changes it.

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const QUARTERS = ['00', '15', '30', '45'];

export const timeLabel = (value: string): string => {
  const [h, m] = value.split(':').map(Number);
  const suffix = h < 12 ? 'am' : 'pm';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
};

const to24 = (hour12: number, minute: string, period: 'am' | 'pm') =>
  `${String((hour12 % 12) + (period === 'pm' ? 12 : 0)).padStart(2, '0')}:${minute}`;

interface TimeSelectProps {
  id?: string;           // goes on the hour dropdown, so the field's label points at it
  value: string;
  onChange: (value: string) => void;
  className?: string;    // the form's input style, used on each dropdown
  label?: string;        // e.g. "Start time": names the minute and am/pm dropdowns for screen readers
}

const TimeSelect: React.FC<TimeSelectProps> = ({ id, value, onChange, className = '', label = 'Time' }) => {
  const set = !!value;
  const [h24, m] = set ? value.split(':') : ['', ''];
  const hourNum = set ? Number(h24) : NaN;
  const hour12 = set ? (hourNum % 12 === 0 ? 12 : hourNum % 12) : '';
  const period: 'am' | 'pm' = set && hourNum >= 12 ? 'pm' : 'am';
  const minutes = set && !QUARTERS.includes(m) ? [...QUARTERS, m].sort() : QUARTERS;

  const pickHour = (raw: string) => {
    if (!raw) { onChange(''); return; }
    const h = Number(raw);
    // First pick: guess the likely half of the day (6–11 morning, else afternoon)
    const p = set ? period : (h >= 6 && h <= 11 ? 'am' : 'pm');
    onChange(to24(h, set ? m : '00', p));
  };

  const cls = `${className.replace(/\bw-full\b/g, '')} min-w-0 flex-1`;

  return (
    <div className="flex gap-1.5">
      <select id={id} value={hour12} onChange={e => pickHour(e.target.value)} className={cls}>
        <option value="">--</option>
        {HOURS.map(h => <option key={h} value={h}>{h}</option>)}
      </select>
      <select
        aria-label={`${label}, minutes`}
        value={set ? m : ''}
        disabled={!set}
        onChange={e => onChange(to24(Number(hour12), e.target.value, period))}
        className={`${cls} disabled:bg-gray-50 disabled:text-gray-400`}
      >
        {!set && <option value="">--</option>}
        {minutes.map(q => <option key={q} value={q}>:{q}</option>)}
      </select>
      <select
        aria-label={`${label}, am or pm`}
        value={set ? period : ''}
        disabled={!set}
        onChange={e => onChange(to24(Number(hour12), m, e.target.value as 'am' | 'pm'))}
        className={`${cls} disabled:bg-gray-50 disabled:text-gray-400`}
      >
        {!set && <option value="">--</option>}
        <option value="am">am</option>
        <option value="pm">pm</option>
      </select>
    </div>
  );
};

export default TimeSelect;
