import React, { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

// The public hand-checked mark (T182, OD-17, Kera Dec 8): a small rhubarb
// pennant after the name of a market, organizer or vendor that a person at
// VI Markets has checked. `verified` comes from the server (T151); this only
// draws it. Deliberately not the word "verified", which means a confirmed
// email elsewhere on the site.
//
// interactive (profile pages): a button that opens the tip on hover, focus or
// tap. Not interactive (cards and lists, which are links already, so no
// button inside): the icon alone, with the tip as hover text.

export type HandCheckedKind = 'market' | 'organizer' | 'vendor';

const RHUBARB = '#D43B6A';
const tipText = (kind: HandCheckedKind) =>
  `Hand-checked: a person at VI Markets confirmed who runs this ${kind}.`;

export const PennantIcon: React.FC<{ size: number; label?: string }> = ({ size, label }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    style={{ display: 'inline-block', flexShrink: 0 }}
  >
    <path d="M1.5 4.6 Q12 6.4 22.5 4.6" stroke={RHUBARB} strokeWidth="1.4" fill="none" strokeLinecap="round" />
    <path d="M4.6 5.4 L19.4 5.4 L12 21.6 Z" fill={RHUBARB} stroke={RHUBARB} strokeWidth="1.2" strokeLinejoin="round" />
    <path d="M8.6 9.6 L11 12 L15.4 7.8" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </svg>
);

interface HandCheckedMarkProps {
  kind: HandCheckedKind;
  size?: number;          // px; about the cap height of the name beside it
  interactive?: boolean;
  className?: string;
}

const HandCheckedMark: React.FC<HandCheckedMarkProps> = ({ kind, size = 18, interactive = false, className = '' }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tipId = useId();

  // A tap elsewhere, or Escape, closes the tip
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!interactive) {
    return (
      <span className={`inline-flex align-middle ${className}`} title={tipText(kind)}>
        <PennantIcon size={size} label="Hand-checked by VI Markets" />
      </span>
    );
  }

  return (
    <span
      ref={wrapRef}
      className={`relative inline-flex align-middle ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label="Hand-checked by VI Markets. What this means"
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        onClick={() => setOpen(o => !o)}
        onFocus={() => setOpen(true)}
        className="inline-flex items-center justify-center rounded p-1 -m-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/60"
      >
        <PennantIcon size={size} />
      </button>
      {open && (
        // pt-2 bridges the gap so the pointer can move onto the tip and its link
        <span className="absolute left-1/2 top-full z-30 -translate-x-1/2 pt-2 w-72 max-w-[80vw]">
          <span
            id={tipId}
            role="tooltip"
            className="block bg-white border border-gray-200 rounded-lg shadow-lg p-3 text-sm leading-snug text-brand-text font-sans font-normal tracking-normal text-left"
          >
            <strong className="font-semibold">Hand-checked:</strong> a person at VI Markets confirmed who runs this {kind}.{' '}
            <Link to="/terms#hand-checked" className="text-brand-light-blue font-semibold underline hover:no-underline">
              What this means →
            </Link>
          </span>
        </span>
      )}
    </span>
  );
};

export default HandCheckedMark;
