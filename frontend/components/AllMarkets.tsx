import React, { useMemo, useState } from 'react';
import type { Market, Organizer } from '../types';
import { marketPath, isMarketVerified } from '../utils';
import { HandCheckedTag } from './HandCheck';

// HQ › All markets (T151): every market, claimed or not, in one list, so Kera
// can hand-check any of them from HQ. Organizers never check their own markets,
// so this is admin-only. Editing stays where it was: the organizer's markets
// page for claimed ones, the Unclaimed tab for the rest.

interface AllMarketsProps {
  markets: Market[];        // every market (admins get drafts and unclaimed ones too)
  organizers: Organizer[];
  onHandCheck: (market: Market) => void;
  onOpenOrganizerMarkets: (organizerId: string) => void;
  onOpenUnclaimed: () => void;
}

type Filter = 'all' | 'checked' | 'unchecked' | 'unclaimed';

const AllMarkets: React.FC<AllMarketsProps> = ({ markets, organizers, onHandCheck, onOpenOrganizerMarkets, onOpenUnclaimed }) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [showArchived, setShowArchived] = useState(false);

  const organizerById = useMemo(() => new Map(organizers.map(o => [o.id, o])), [organizers]);

  const rows = useMemo(() => markets
    .filter(m => showArchived || m.status !== 'archived')
    .map(m => {
      const organizer = m.organizerId ? organizerById.get(m.organizerId) : undefined;
      return {
        market: m,
        organizer,
        checked: isMarketVerified(m, organizer),
        throughOrganizer: !m.verification && isMarketVerified({ organizerId: m.organizerId }, organizer),
      };
    })
    .sort((a, b) => a.market.name.localeCompare(b.market.name)),
  [markets, organizerById, showArchived]);

  const q = search.trim().toLowerCase();
  const shown = rows.filter(r => {
    if (filter === 'checked' && !r.checked) return false;
    if (filter === 'unchecked' && r.checked) return false;
    if (filter === 'unclaimed' && r.market.organizerId) return false;
    if (!q) return true;
    const m = r.market;
    return `${m.name} ${m.location?.city ?? ''} ${m.location?.venueName ?? ''} ${r.organizer?.name ?? ''}`.toLowerCase().includes(q);
  });

  const checkedCount = rows.filter(r => r.checked).length;

  return (
    <div className="bg-white rounded-lg shadow-md p-6">
      <div className="mb-4">
        <h2 className="font-serif text-2xl text-brand-blue">
          All markets <span className="font-sans font-medium text-base text-gray-600 tracking-normal">· {rows.length} · {checkedCount} hand-checked</span>
        </h2>
        <p className="text-sm text-gray-600 mt-1 max-w-2xl">
          Every market, claimed or not. A market counts as hand-checked if you've checked it, or its organizer. Only HQ sees this for now.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-4 mb-4">
        <div>
          <label htmlFor="all-markets-search" className="block text-sm font-medium text-gray-700">Search markets</label>
          <input
            id="all-markets-search"
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="mt-1 block w-full md:w-80 border border-gray-300 rounded-md py-2.5 px-3"
          />
        </div>
        <div>
          <label htmlFor="all-markets-filter" className="block text-sm font-medium text-gray-700">Show</label>
          <select
            id="all-markets-filter"
            value={filter}
            onChange={e => setFilter(e.target.value as Filter)}
            className="mt-1 block border border-gray-300 rounded-md py-2.5 px-3 bg-white"
          >
            <option value="all">All markets</option>
            <option value="checked">Hand-checked</option>
            <option value="unchecked">Not hand-checked</option>
            <option value="unclaimed">Unclaimed only</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700 pb-3 cursor-pointer">
          <input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} className="h-4 w-4 rounded border-gray-300" />
          Include archived
        </label>
      </div>

      {shown.length === 0 ? (
        <p className="text-gray-600 py-6">{rows.length === 0 ? 'No markets yet.' : 'No matches.'}</p>
      ) : (
        <ul className="divide-y divide-gray-200 border-t border-gray-200">
          {shown.map(({ market: m, organizer, checked, throughOrganizer }) => (
            <li key={m.id} className="py-4 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <a href={marketPath(m)} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-light-blue hover:underline">{m.name}</a>
                  {checked && <HandCheckedTag throughOrganizer={throughOrganizer} />}
                  {m.status !== 'published' && (
                    <span className="text-sm px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">{m.status === 'draft' ? 'Draft: not public' : m.status}</span>
                  )}
                </div>
                <p className="text-sm text-gray-600 mt-0.5">
                  {m.organizerId
                    ? `Run by ${organizer?.name || (organizer ? 'an organizer with no page name yet' : 'an organizer not found')}`
                    : 'Unclaimed'}
                  {m.location?.city ? ` · ${m.location.city}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onHandCheck(m)}
                  className="min-h-[2.75rem] px-4 rounded-md border border-brand-light-blue text-brand-light-blue text-sm font-semibold hover:bg-brand-cream"
                >
                  Hand check
                </button>
                <button
                  type="button"
                  onClick={() => (m.organizerId ? onOpenOrganizerMarkets(m.organizerId) : onOpenUnclaimed())}
                  className="min-h-[2.75rem] px-4 rounded-md border border-gray-300 text-gray-700 text-sm font-semibold hover:bg-gray-50"
                >
                  {m.organizerId ? 'Organizer’s markets' : 'Unclaimed tab'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default AllMarkets;
