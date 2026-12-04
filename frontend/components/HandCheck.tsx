import React, { useEffect, useState } from 'react';
import type { User, Verification, VerificationLogEntry, VerificationMethod } from '../types';
import { VERIFICATION_METHODS, VERIFICATION_METHOD_LABELS } from '../types';
import * as api from '../services/api.live';
import type { VerifiableCollection } from '../services/api.live';
import Modal from './Modal';

// HQ hand checks (T151): a person at VI Markets checked who is behind a market,
// organizer or vendor. Admins only. "Hand-checked" is HQ's working name; the
// public wording is still open (OD-17), and nothing here shows publicly.

const shortDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

const methodLabel = (m?: VerificationMethod) => (m ? VERIFICATION_METHOD_LABELS[m] ?? m : 'Method not recorded');

// The small tag used in HQ lists. It reads the same however the check was
// made (Kera, Dec 4); only the hover text says when it came from the organizer.
export const HandCheckedTag: React.FC<{ throughOrganizer?: boolean }> = ({ throughOrganizer }) => (
  <span
    className="text-sm px-2 py-0.5 rounded-full bg-brand-cream text-brand-light-blue border border-brand-light-blue/30 whitespace-nowrap"
    title={throughOrganizer ? 'Hand-checked through its organizer' : 'Hand-checked by VI Markets'}
  >
    ✓ Hand-checked
  </span>
);

interface HandCheckDialogProps {
  isOpen: boolean;
  onClose: () => void;
  collection: VerifiableCollection;
  record: { id: string; name: string; verification?: Verification } | null;
  // Markets only: the organizer's name when the organizer is hand-checked
  organizerCheckedName?: string;
  users: User[];
  currentUser: User;
  onChanged: (collection: VerifiableCollection, id: string, verification: Verification | null) => void;
}

export const HandCheckDialog: React.FC<HandCheckDialogProps> = ({
  isOpen, onClose, collection, record, organizerCheckedName, users, currentUser, onChanged,
}) => {
  const existing = record?.verification;
  const [checked, setChecked] = useState(!!existing);
  const [method, setMethod] = useState<VerificationMethod | ''>(existing?.method ?? '');
  const [note, setNote] = useState(existing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<VerificationLogEntry[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Start fresh each time it opens for a record
  useEffect(() => {
    setChecked(!!record?.verification);
    setMethod(record?.verification?.method ?? '');
    setNote(record?.verification?.note ?? '');
    setError('');
    setHistory(null);
  }, [record?.id, isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!record) return null;

  const who = (uid?: string) => {
    if (!uid) return 'someone';
    if (uid === currentUser.id) return 'you';
    const u = users.find(x => x.id === uid);
    return [u?.firstName, u?.lastName].filter(Boolean).join(' ') || u?.email || 'another admin';
  };

  const kind = collection === 'markets' ? 'market' : collection === 'organizers' ? 'organizer' : 'vendor';

  const save = async () => {
    setError('');
    if (checked && !method) { setError('Please choose how it was checked.'); return; }
    if (!checked && !existing) { onClose(); return; }
    if (!checked && !window.confirm(`Remove the hand check from ${record.name}?`)) return;
    setSaving(true);
    try {
      if (checked) {
        const res = await api.setVerification(collection, record.id, { method: method as VerificationMethod, note: note.trim() });
        onChanged(collection, record.id, res.verification);
      } else {
        await api.clearVerification(collection, record.id);
        onChanged(collection, record.id, null);
      }
      onClose();
    } catch {
      setError("Couldn't save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      setHistory(await api.getVerificationHistory(collection, record.id));
    } catch {
      setError("Couldn't load the history.");
    } finally {
      setHistoryLoading(false);
    }
  };

  const actionText = (e: VerificationLogEntry) => {
    if (e.action === 'set') return `Hand-checked: ${methodLabel(e.verification?.method)}`;
    if (e.action === 'cleared_organizer_change') return 'Check removed: organizer changed';
    return 'Check removed';
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} onClickOutside={saving ? undefined : onClose} title={`Hand check: ${record.name || 'Unnamed'}`} maxWidth="lg">
      <div className="space-y-4">
        <p className="text-sm text-gray-600">
          Mark this {kind} as checked by a person at VI Markets: you know who is behind it. Only HQ sees this for now.
        </p>

        {organizerCheckedName !== undefined && (
          <p className="text-sm p-3 rounded-md bg-brand-cream text-brand-text">
            Hand-checked through its organizer{organizerCheckedName ? `, ${organizerCheckedName}` : ''}. It shows as checked whatever you set here; this market's own check is for when you've checked the market itself.
          </p>
        )}

        {existing && (
          <p className="text-sm text-gray-700">
            Checked {shortDate(existing.at)} by {who(existing.by)} · {methodLabel(existing.method)}
          </p>
        )}

        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={checked}
            onChange={e => setChecked(e.target.checked)}
            className="h-5 w-5 rounded border-gray-300 text-brand-light-blue focus:ring-brand-light-blue"
          />
          <span className="text-base font-medium text-brand-text">Hand-checked</span>
        </label>

        {checked && (
          <>
            <div>
              <label htmlFor="handcheck-method" className="block text-sm font-medium text-gray-700">How was it checked?</label>
              <select
                id="handcheck-method"
                value={method}
                onChange={e => setMethod(e.target.value as VerificationMethod | '')}
                className="mt-1 block w-full border border-gray-300 rounded-md py-2.5 px-3 text-base bg-white"
              >
                <option value="">Choose…</option>
                {VERIFICATION_METHODS.map(m => (
                  <option key={m} value={m}>{VERIFICATION_METHOD_LABELS[m]}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="handcheck-note" className="block text-sm font-medium text-gray-700">Note (only HQ sees this)</label>
              <textarea
                id="handcheck-note"
                rows={3}
                maxLength={500}
                value={note}
                onChange={e => setNote(e.target.value)}
                className="mt-1 block w-full border border-gray-300 rounded-md py-2 px-3 text-base resize-y"
              />
            </div>
          </>
        )}

        {error && <p className="text-sm text-red-700">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={loadHistory}
            disabled={historyLoading}
            className="text-sm font-medium text-brand-light-blue hover:underline disabled:opacity-60"
          >
            {historyLoading ? 'Loading…' : history ? 'Refresh history' : 'Show history'}
          </button>
          <div className="flex items-center gap-3">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-600 hover:text-gray-800">
              Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="min-h-[2.75rem] px-5 rounded-md bg-brand-light-blue text-white text-sm font-semibold disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>

        {history && (
          <div className="border-t border-gray-200 pt-3">
            {history.length === 0 ? (
              <p className="text-sm text-gray-600">No changes recorded yet.</p>
            ) : (
              <ul className="space-y-2">
                {history.map(e => (
                  <li key={e.id} className="text-sm text-gray-700">
                    <span className="font-medium">{shortDate(e.at)}</span> · {actionText(e)} · by {who(e.by)}
                    {e.verification?.note ? <span className="block text-gray-600">“{e.verification.note}”</span> : null}
                    {e.action === 'cleared_organizer_change' && e.note ? <span className="block text-gray-600">{e.note}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
