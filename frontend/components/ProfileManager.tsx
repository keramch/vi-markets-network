

import React, { useState, useEffect } from 'react';
import { vendorTypeLabel, cleanSocial, socialUrl, socialProblem, SOCIAL_PLATFORMS, SOCIAL_LABEL, isProActive, ORGANIZER_ABOUT_MIN, organizerPageMissing, type SocialPlatform } from '../utils';
import ReviewRemovalRequest from './ReviewRemovalRequest';
import type { Organizer, Vendor, Review, Application, User, Market } from '../types';
import { DayOfWeek, VendorTypes, VendorTags, MarketTags, MarketCategories } from '../types';
import ImageUploader from './ImageUploader';
import HelpTip from './HelpTip';
import { WarningIcon, InboxIcon, RibbonIcon, XIcon } from './Icons';
import { uploadImage, ALLOWED_IMAGE_TYPES, MAX_IMAGE_SIZE_BYTES } from '../services/storageUpload';
import * as api from '../services/api.live';

interface ProfileManagerProps {
  profileData: Organizer | Vendor;
  user: User | null;
  allMarkets: Market[]; // published markets, for a vendor's "Find us at" picker
  applications?: Application[];
  vendors?: Vendor[];
  listingReviews: Review[]; // pending + approved reviews of this listing (read-only)
  onRequestReviewRemoval: (reviewId: string, reason: string) => Promise<void>;
  onUpdateApplicationStatus?: (applicationId: string, status: 'approved' | 'rejected') => void;
  onSaveChanges: (updatedData: Organizer | Vendor) => void;
  onBack: () => void;
  isAdmin: boolean;
  onToggleAutoRenew: (autoRenew: boolean) => void;
  onOpenUpgradeModal?: () => void;
  // The member's account after their contact name changes here
  onUserUpdated?: (user: User) => void;
}

const isOrganizer = (profile: Organizer | Vendor): profile is Organizer => {
  return 'location' in profile;
};

const fuzzyMatch = (term: string, target: string | undefined): boolean => {
  if (!target) return false; // skip malformed records (e.g. a market with no name) instead of crashing
  const words = term.toLowerCase().split(' ').filter(Boolean);
  const t = target.toLowerCase();
  return words.every(w => t.includes(w));
};

type ActiveTab = 'details' | 'applications' | 'settings' | 'reviews' | 'promotions' | 'billing';

const ProfileManager: React.FC<ProfileManagerProps> = ({ 
    profileData,
    user, 
    allMarkets, 
    applications = [],
    vendors = [],
    onSaveChanges, 
    onBack, 
    listingReviews,
    onRequestReviewRemoval,
    onUpdateApplicationStatus,
    isAdmin,
    onToggleAutoRenew,
    onOpenUpgradeModal,
    onUserUpdated
}) => {
  // The editor used to have two Website boxes (contact and socials); start from
  // whichever one was filled in, and save the same value to both
  const [formData, setFormData] = useState<typeof profileData>(() => ({
    ...profileData,
    contact: { ...profileData.contact, website: profileData.contact?.website || profileData.contact?.socials?.website || '' },
  }));
  const scheduleConflicts: string[] = [];
  const [activeTab, setActiveTab] = useState<ActiveTab>('details');

  useEffect(() => { window.scrollTo(0, 0); }, [activeTab]);

  // Pending image files (set on selection, uploaded on save)
  const [pendingLogoFile, setPendingLogoFile]       = useState<File | null>(null);
  const [pendingGalleryFiles, setPendingGalleryFiles] = useState<File[]>([]);
  const [uploadProgress, setUploadProgress]           = useState<number | null>(null);
  const [uploadError, setUploadError]                 = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Markets I attend — vendor section (staged until save, not part of formData)
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingLinks, setPendingLinks] = useState<{ marketId: string; date: string; name: string; city?: string; status: string }[]>([]);
  const [pendingNewMarkets, setPendingNewMarkets] = useState<{ name: string; city?: string; venueName?: string; address?: string; date: string }[]>([]);
  const [manualFormOpen, setManualFormOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualCity, setManualCity] = useState('');
  const [manualVenue, setManualVenue] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualDate, setManualDate] = useState('');
  const [selectedSearchResult, setSelectedSearchResult] = useState<{ id: string; name: string; city?: string; status: string } | null>(null);
  const [selectedSearchDate, setSelectedSearchDate] = useState('');
  const [dismissedSuggestionId, setDismissedSuggestionId] = useState<string | null>(null);

  const isProMember = isProActive(user?.subscription);
  const isFreeUser = !isProMember;

  // (The schedule-conflict check between organizers' profile schedules was
  // removed in stage 1, T128: market dates live on markets, OD-06.)

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };
  
  const handleContactChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const { name, value } = e.target;
      setFormData(prev => ({...prev, contact: {...prev.contact, [name]: value}}));
  };

  const handleSocialChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      contact: {
        ...prev.contact,
        socials: {
          ...prev.contact?.socials,
          [name]: value
        }
      }
    }));
  };
  
  // Turns "https://www.instagram.com/name/", "@name" etc. into the plain username
  const handleSocialBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    const platform = e.target.name as SocialPlatform;
    const cleaned = cleanSocial(platform, e.target.value);
    // Leave it as typed if it can't become a link, so the member can see and fix it
    if (!socialUrl(platform, e.target.value) || cleaned === e.target.value) return;
    setFormData(prev => ({
      ...prev,
      contact: { ...prev.contact, socials: { ...prev.contact?.socials, [platform]: cleaned } },
    }));
  };

  const handleCheckboxChange = (
      e: React.ChangeEvent<HTMLInputElement>,
      group: 'amenities' | 'tags' | 'vendorTypes'
  ) => {
    const { value, checked } = e.target;

    if ((group === 'tags' || group === 'vendorTypes') && !isOrganizer(formData)) {
        const currentValues = (formData[group] as string[]) || [];
        const newValues = checked
            ? [...currentValues, value]
            : currentValues.filter(item => item !== value);
        setFormData({ ...formData, [group]: newValues });
        return;
    }

    if (!isOrganizer(formData)) return;

    const currentValues = formData[group as 'amenities'] || [];
    const newValues = checked
        ? [...currentValues, value]
        : currentValues.filter(item => item !== value);

    setFormData({ ...formData, [group]: newValues });
  };
  
  // Storage folder: organizers/<id> since stage 1 (T128), vendors/<id>
  const profileType = isOrganizer(formData) ? 'organizers' : 'vendors';
  const [showPageError, setShowPageError] = useState('');
  // The organizer's contact person: the names on their account, never shown publicly
  const showContactPerson = isOrganizer(profileData) && !isAdmin && !!user;
  const [contactFirst, setContactFirst] = useState(user?.firstName ?? '');
  const [contactLast, setContactLast] = useState(user?.lastName ?? '');
  // Quick-fill choices for the organizer name (T140)
  const ownName = `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim();
  const ownMarketNames = isOrganizer(profileData)
    ? [...new Set(allMarkets.filter(m => m.organizerId === profileData.id).map(m => m.name))]
    : [];

  // extra: fields to change on this save only (showing a hidden organizer page, T140)
  // Organizer page rule (Kera, Dec 5): what a page still needs before it shows
  const pageNeeds = isOrganizer(formData) ? organizerPageMissing(formData.name, formData.description) : null;
  const pageIsHidden = isOrganizer(profileData) && !!profileData.pageHidden;
  // Suspended by HQ (T167): the server refuses their saves, so say so up front
  const isClosed = !isAdmin && (profileData.status === 'suspended' || profileData.status === 'archived');
  // HQ editing a suspended member's page: say so (Kera, Dec 6)
  const hqSuspendedNote = isAdmin && profileData.status === 'suspended';

  const saveWithUploads = async (extra: Partial<Organizer> = {}) => {
    // A public organizer page must keep its name and About Us (HQ is exempt).
    // A hidden one saves as it is, and goes public once both are there.
    if (pageNeeds && !isAdmin && !pageIsHidden && (pageNeeds.name || pageNeeds.about)) {
      setShowPageError(pageNeeds.name
        ? 'Please add your organizer name before saving.'
        : `Please write at least ${ORGANIZER_ABOUT_MIN} characters in About Us before saving (you have ${pageNeeds.aboutLength}).`);
      window.scrollTo(0, 0);
      return;
    }
    setShowPageError('');
    setIsSaving(true);
    setSaveSuccess(false);
    setUploadError(null);

    const socials = { ...formData.contact?.socials };
    for (const platform of SOCIAL_PLATFORMS) {
      if (socials[platform] && socialUrl(platform, socials[platform])) socials[platform] = cleanSocial(platform, socials[platform]);
    }
    const website = (formData.contact?.website ?? '').trim();
    let updatedData: Organizer | Vendor = { ...formData, ...extra, contact: { ...formData.contact, website, socials: { ...socials, website } } };
    const totalFiles = (pendingLogoFile ? 1 : 0) + pendingGalleryFiles.length;

    if (totalFiles > 0) {
      setUploadProgress(0);

      try {
        if (pendingLogoFile) {
          const ext = pendingLogoFile.name.split('.').pop() ?? 'jpg';
          const path = `${profileType}/${formData.id}/logo_${Date.now()}.${ext}`;
          const logoUrl = await uploadImage(pendingLogoFile, path);
          updatedData = { ...updatedData, logoUrl };
        }

        if (pendingGalleryFiles.length > 0) {
          const urls: string[] = [];
          for (const file of pendingGalleryFiles) {
            const ext = file.name.split('.').pop() ?? 'jpg';
            const path = `${profileType}/${formData.id}/gallery_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
            urls.push(await uploadImage(file, path));
          }
          updatedData = { ...updatedData, photos: [...(formData.photos ?? []), ...urls] };
        }
      } catch {
        setUploadError('Image upload failed. Please try again.');
        setUploadProgress(null);
        setIsSaving(false);
        return;
      }

      setUploadProgress(null);
      setPendingLogoFile(null);
      setPendingGalleryFiles([]);
    }

    try {
      if (!isOrganizer(updatedData)) {
        const vendor = updatedData;
        const linkedEntries = pendingLinks.map(pl => ({ marketId: pl.marketId, date: pl.date, source: 'self' as const }));
        const newMarketEntries: { marketId: string; date: string; source: 'self' }[] = [];
        for (const pm of pendingNewMarkets) {
          try {
            // Goes up straight away as an unclaimed market, its date marked as from a vendor (T128)
            const created = await api.addMarketFromVendor({ vendorId: vendor.id, name: pm.name, city: pm.city, venueName: pm.venueName, address: pm.address, date: pm.date });
            newMarketEntries.push({ marketId: created.id, date: pm.date, source: 'self' });
          } catch {
            setUploadError('One or more markets could not be created. Your other changes will still be saved.');
          }
        }
        const existing = vendor.attendingMarkets || [];
        updatedData = { ...vendor, attendingMarkets: [...existing, ...linkedEntries, ...newMarketEntries] };
      }
      // Contact person changed: it lives on their account (users), not the listing
      if (showContactPerson && user && (contactFirst.trim() !== (user.firstName ?? '') || contactLast.trim() !== (user.lastName ?? ''))) {
        if (!contactFirst.trim() || !contactLast.trim()) {
          setUploadError('Please fill in both contact names.');
          return;
        }
        try {
          const updatedUser = await api.updateUser(user.id, {
            firstName: contactFirst.trim(),
            lastName: contactLast.trim(),
            displayName: `${contactFirst.trim()} ${contactLast.trim()}`,
          });
          onUserUpdated?.(updatedUser);
        } catch {
          setUploadError("Your contact name couldn't be saved. Please try again.");
          return;
        }
      }
      await onSaveChanges(updatedData);
      setPendingLinks([]);
      setPendingNewMarkets([]);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveWithUploads();
  };

  const TabButton: React.FC<{tab: ActiveTab, label: string}> = ({tab, label}) => (
     <button 
        type="button"
        onClick={() => setActiveTab(tab)}
        className={`px-4 py-3 text-sm font-medium rounded-md min-h-[3rem] ${activeTab === tab ? 'bg-brand-blue text-white' : 'text-gray-600 hover:bg-gray-100'}`}
    >
        {label}
    </button>
  );

  const ApplicationSettings = ({marketData}: {marketData: Organizer}) => (
    <div className="space-y-6">
        <div>
            <h3 className="text-lg font-semibold text-brand-blue mb-2">Allowed Vendor Types</h3>
            <p className="text-sm text-gray-500 mb-3">Select which vendor types can apply to your market. If none are selected, all types are allowed.</p>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {(VendorTypes as readonly string[]).map(vt => (
                    <label key={vt} className="flex items-center min-h-[2.75rem]">
                        <input
                            type="checkbox"
                            value={vt}
                            checked={marketData.allowedVendorCategories?.includes(vt) || false}
                            onChange={(e) => {
                                const { value, checked } = e.target;
                                const current = marketData.allowedVendorCategories || [];
                                const updated = checked ? [...current, value] : current.filter((v: string) => v !== value);
                                setFormData({ ...formData, allowedVendorCategories: updated as string[] });
                            }}
                            className="h-4 w-4 rounded border-gray-300 text-brand-blue focus:ring-brand-gold"
                        />
                        <span className="ml-2 text-sm text-gray-600">{vt}</span>
                    </label>
                ))}
            </div>
        </div>
        <div>
            <h3 className="text-lg font-semibold text-brand-blue mb-2">Custom Application Questions</h3>
            <p className="text-sm text-gray-500 mb-3">Add questions to your application form (one per line).</p>
            <textarea 
                value={(marketData.applicationFormQuestions || []).join('\n')}
                onChange={e => setFormData({...formData, applicationFormQuestions: e.target.value.split('\n')})}
                rows={4}
                className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
            />
        </div>
    </div>
  );

  const ManageApplications = ({marketData}: {marketData: Organizer}) => {
    const marketApplications = applications.filter(app => app.organizerId === marketData.id);

    return (
        <div>
             {marketApplications.length > 0 ? (
                <div className="space-y-4">
                    {marketApplications.map(app => {
                        const vendor = vendors.find(v => v.id === app.vendorId);
                        if (!vendor) return null;
                        return (
                             <div key={app.id} className="p-4 border rounded-md bg-white shadow-sm">
                                <div className="flex justify-between items-start">
                                    <div>
                                        <p className="font-bold text-brand-blue">{vendor.name} <span className="text-sm font-normal text-gray-500">({vendorTypeLabel(vendor)})</span></p>
                                        <p className="text-sm text-gray-500">Applied on {app.date}</p>
                                        {app.customResponses.map(res => (
                                            <div key={res.question} className="mt-2 text-xs">
                                                <p className="font-semibold text-gray-600">{res.question}</p>
                                                <p className="text-gray-800">{res.answer}</p>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="flex flex-col items-end space-y-2 flex-shrink-0 ml-4">
                                        {app.status === 'pending' && onUpdateApplicationStatus ? (
                                             <div className="flex space-x-2">
                                                <button type="button" onClick={() => onUpdateApplicationStatus?.(app.id, 'approved')} className="text-xs font-semibold bg-green-200 text-green-800 px-3 py-1 rounded-full hover:bg-green-300">Approve</button>
                                                <button type="button" onClick={() => onUpdateApplicationStatus?.(app.id, 'rejected')} className="text-xs font-semibold bg-red-200 text-red-800 px-3 py-1 rounded-full hover:bg-red-300">Reject</button>
                                            </div>
                                        ) : (
                                            <span className={`text-xs font-bold px-3 py-1 rounded-full ${app.status === 'approved' ? 'bg-green-200 text-green-800' : 'bg-red-200 text-red-800'}`}>
                                                {app.status.charAt(0).toUpperCase() + app.status.slice(1)}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>
            ) : (
                <div className="text-center py-12 bg-gray-50 rounded-lg">
                    <InboxIcon className="w-12 h-12 mx-auto text-gray-400" />
                    <h3 className="mt-2 text-sm font-medium text-gray-900">No Applications Yet</h3>
                    <p className="mt-1 text-sm text-gray-500">When vendors apply to your market, you'll see their applications here.</p>
                </div>
            )}
        </div>
    );
  }
  
  const BillingPanel = () => {
    if (!user) return null;

    const sub = user.subscription;
    const termEndsDate = sub?.termEnds ? new Date(sub.termEnds) : null;
    const tier = sub?.tier ?? 'free';
    const isWithin30Days = termEndsDate
      ? (termEndsDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24) <= 30
      : false;
    const showRenewButton = (tier === 'pro' && termEndsDate && isWithin30Days) || tier === 'free';
    const cycleLabel = sub?.billingCycle === 'annual' ? '12-month term' : sub?.billingCycle === '6month' ? '6-month term' : null;

    if (sub?.foundingMember) {
      return (
        <div className="bg-brand-gold/10 border-l-4 border-brand-gold text-brand-blue p-4 rounded-r-lg">
            <div className="flex">
                <div className="py-1"><RibbonIcon className="h-6 w-6 text-brand-gold mr-3"/></div>
                <div>
                    <h3 className="font-bold">Founding Member</h3>
                    <p className="text-sm">You're a Founding Member with lifetime Pro access to all features.</p>
                </div>
            </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <h3 className="text-lg font-semibold text-brand-blue">
          Current Plan:{' '}
          <span className="font-normal capitalize">
            {tier === 'pro' ? (sub?.introRate ? 'Pro (Introductory Rate)' : 'Pro') : 'Free'}
          </span>
        </h3>

        <div className="bg-brand-cream/60 p-4 rounded-lg space-y-1">
          {tier === 'pro' && termEndsDate ? (
            <>
              <p className="text-sm text-gray-700">
                Your Pro membership is active until{' '}
                <span className="font-semibold">{termEndsDate.toLocaleDateString()}</span>.
              </p>
              {sub?.introRate && (
                <p className="text-sm text-gray-600">
                  Renew before this date to keep your introductory rate.
                </p>
              )}
              {cycleLabel && (
                <p className="text-xs text-gray-500">{cycleLabel}</p>
              )}
            </>
          ) : (
            <p className="text-sm text-gray-700">
              You're on the Free plan. Upgrade to Pro to unlock unlimited photos and market connections.
            </p>
          )}
        </div>

        {showRenewButton && onOpenUpgradeModal && (
          <button
            type="button"
            onClick={onOpenUpgradeModal}
            className="w-full bg-brand-gold text-white font-semibold py-3 px-6 rounded-full hover:bg-brand-gold/90 transition-colors"
          >
            {tier === 'pro' ? 'Renew Membership' : 'Upgrade to Pro'}
          </button>
        )}
      </div>
    );
  }
  
  return (
    <>
      {/* Sticky save bar — outside the overflow container so sticky positioning works correctly */}
      <div className="sticky top-20 z-10 bg-white/95 backdrop-blur-sm border-y shadow-md">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between">
          <span className="font-semibold text-brand-blue truncate mr-4">{formData.name}</span>
          <div className="flex items-center gap-3 flex-shrink-0">
            <button type="button" onClick={onBack} className="text-sm text-gray-600 hover:text-gray-800 px-3 py-3 rounded-md hover:bg-gray-100 transition-colors min-h-[3rem]">Cancel</button>
            <button
              type="button"
              onClick={() => saveWithUploads()}
              disabled={isClosed || uploadProgress !== null || isSaving}
              className="bg-brand-blue text-white text-sm font-semibold py-3 px-5 rounded-md hover:bg-opacity-90 transition-colors disabled:opacity-60 min-h-[3rem]"
            >
              {saveSuccess ? '✓ Saved' : (uploadProgress !== null || isSaving) ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 sm:px-6 lg:px-8 pb-8 overflow-x-hidden">
        {isOrganizer(formData) && !isAdmin && (
          <button onClick={onBack} className="mb-4 text-brand-light-blue hover:text-brand-blue font-semibold">
            &larr; Back to My Market
          </button>
        )}

        <div className="bg-white px-8 pb-8 pt-14 rounded-lg shadow-xl">
        {isAdmin && (
            <div className="bg-yellow-100 border-l-4 border-yellow-500 text-yellow-700 p-4 mb-6" role="alert">
                <p className="font-bold">Admin Mode</p>
                <p>You are editing this profile as an administrator. Changes will be saved directly.</p>
            </div>
        )}
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h2 className="text-3xl font-serif text-brand-blue mb-2">{isOrganizer(formData) ? 'Market Profile' : 'Vendor Profile'}</h2>
            <p className="text-gray-600">Edit your public profile and settings.</p>
          </div>
          {/* Opens in a new tab so unsaved edits here aren't lost. Owners also
              see their "Help shoppers find you" checklist there (T119). */}
          {profileData.slug && !(isOrganizer(profileData) && profileData.pageHidden) && (
            <a
              href={`/${isOrganizer(profileData) ? 'organizers' : 'vendors'}/${profileData.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 min-h-[3rem] px-5 rounded-full border-2 border-brand-light-blue text-brand-light-blue text-sm font-semibold hover:bg-brand-cream"
            >
              {isAdmin ? 'View public profile' : 'See my profile'}
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" /></svg>
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          )}
        </div>

        {/* Made at signup with their first market, not public yet (T140). It goes
            public by itself once it has a name and an About Us (Kera, Dec 5). */}
        {hqSuspendedNote && (
          <div role="status" className="bg-amber-50 border border-amber-200 rounded-xl p-5 mb-6 text-base text-brand-text">
            This account is suspended. The owner sees an "on hold" notice and can't save changes. You can still edit it here; reactivate it from Memberships.
          </div>
        )}

        {isClosed && (
          <div role="alert" className="bg-amber-50 border border-amber-200 rounded-xl p-5 mb-6 text-brand-text">
            <h3 className="font-serif text-xl text-brand-blue">Your account is on hold</h3>
            <p className="mt-1 text-base">
              Your {isOrganizer(profileData) ? 'organizer' : 'vendor'} page is off the site for now, and changes can't be saved while your account is on hold.
              If you think this is a mistake, or you'd like to sort it out, email us at{' '}
              <a href="mailto:hello@vimarkets.ca" className="font-semibold text-brand-light-blue underline">hello@vimarkets.ca</a>. We're happy to help.
            </p>
          </div>
        )}

        {isOrganizer(profileData) && pageIsHidden && !isClosed && pageNeeds && (
          <div className="bg-brand-cream border border-brand-light-blue/30 rounded-xl p-5 mb-6">
            <h3 className="font-serif text-xl text-brand-blue">Your organizer page isn't on the site yet</h3>
            <p className="mt-1 text-base text-brand-text">
              Your markets are already on the site. To give your group its own page, fill in:
            </p>
            <ul className="mt-2 space-y-1 text-base text-brand-text">
              <li className="flex gap-2">
                <span aria-hidden="true" className={pageNeeds.name ? 'text-gray-400' : 'text-brand-light-blue font-bold'}>{pageNeeds.name ? '○' : '✓'}</span>
                <span>Organizer name{pageNeeds.name ? '' : ' (done)'}</span>
              </li>
              <li className="flex gap-2">
                <span aria-hidden="true" className={pageNeeds.about ? 'text-gray-400' : 'text-brand-light-blue font-bold'}>{pageNeeds.about ? '○' : '✓'}</span>
                <span>About Us, at least {ORGANIZER_ABOUT_MIN} characters {pageNeeds.about ? `(${pageNeeds.aboutLength} so far)` : '(done)'}</span>
              </li>
            </ul>
            <p className="mt-2 text-base text-brand-text">
              {pageNeeds.name || pageNeeds.about
                ? 'Then press Save Changes, and your page goes on the site.'
                : 'All set: press Save Changes and your page goes on the site.'}
            </p>
          </div>
        )}
        {showPageError && (
          <p className="mb-6 p-3 rounded-md bg-red-50 text-base text-red-700" role="alert">{showPageError}</p>
        )}

        <div className="border-b mb-6">
            <div className="flex space-x-2 flex-wrap">
                <TabButton tab="details" label="Profile Details" />
                 {isOrganizer(formData) && isProMember && (
                    <>
                        <TabButton tab="settings" label="Application Settings" />
                        <TabButton tab="applications" label="Manage Applications" />
                    </>
                 )}
                {!isAdmin && (
                     <TabButton tab="reviews" label="Reviews" />
                )}
                {isProMember && !isAdmin && (
                    <TabButton tab="billing" label="Billing & Membership" />
                )}
            </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
            {activeTab === 'details' && (
                <>
                    <div>
                        <label htmlFor="profile-name" className="block text-sm font-medium text-gray-700">{isOrganizer(formData) ? 'Organizer name' : 'Name'}</label>
                        {isOrganizer(formData) && (
                          <p id="profile-name-help" className="text-sm text-gray-500 mt-1">
                            Your group or business, or your own name if you run markets yourself. Shown on your organizer page and your markets.
                          </p>
                        )}
                        <input id="profile-name" aria-describedby={isOrganizer(formData) ? 'profile-name-help' : undefined} type="text" name="name" value={formData.name ?? ''} onChange={handleChange} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"/>
                        {isOrganizer(formData) && !isAdmin && (ownName || ownMarketNames.length > 0) && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {[...(ownName ? [{ label: `Use my name (${ownName})`, value: ownName }] : []),
                              ...ownMarketNames.map(n => ({ label: `Use my market's name (${n})`, value: n }))]
                              .filter(o => o.value !== formData.name)
                              .map(o => (
                                <button
                                  key={o.label}
                                  type="button"
                                  onClick={() => setFormData(prev => ({ ...prev, name: o.value }))}
                                  className="min-h-[2.75rem] px-3 rounded-lg border border-brand-light-blue/40 text-brand-light-blue text-sm font-semibold hover:bg-brand-cream"
                                >
                                  {o.label}
                                </button>
                              ))}
                          </div>
                        )}
                    </div>
                    {!isOrganizer(formData) && (
                        <div>
                            <label htmlFor="vendor-city" className="block text-sm font-medium text-gray-700">Town or area</label>
                            <input id="vendor-city" type="text" name="city" maxLength={60} autoComplete="address-level2" value={(formData as Vendor).city ?? ''} onChange={handleChange} className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"/>
                            <p className="text-sm text-gray-500 mt-1">Where you're based, for example Comox Valley or Nanaimo. Shown under your name on your profile.</p>
                        </div>
                    )}
                    <div className="border-t pt-6">
                        <h3 className="text-lg font-semibold text-brand-blue mb-2">Contact Info</h3>
                        {showContactPerson && (
                          <fieldset className="mb-4">
                            <legend className="block text-sm font-medium text-gray-700">Contact person</legend>
                            <p className="text-sm text-gray-500 mb-2">Not shown publicly. For VI Markets to reach you.</p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                <label htmlFor="contact-first" className="block text-sm font-medium text-gray-700 mb-1">First name</label>
                                <input id="contact-first" type="text" autoComplete="given-name" maxLength={100} value={contactFirst} onChange={e => setContactFirst(e.target.value)} className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"/>
                              </div>
                              <div>
                                <label htmlFor="contact-last" className="block text-sm font-medium text-gray-700 mb-1">Last name</label>
                                <input id="contact-last" type="text" autoComplete="family-name" maxLength={100} value={contactLast} onChange={e => setContactLast(e.target.value)} className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"/>
                              </div>
                            </div>
                          </fieldset>
                        )}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                                <input id="contact-email" type="email" name="email" placeholder="e.g. hello@yourmarket.ca" autoComplete="email" value={formData.contact?.email ?? ''} onChange={handleContactChange} className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"/>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
                                <input id="contact-phone" type="tel" name="phone" placeholder="e.g. 250-555-0100" autoComplete="tel" value={formData.contact?.phone ?? ''} onChange={handleContactChange} className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"/>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Website</label>
                                <input id="contact-website" type="text" name="website" placeholder="e.g. yoursite.com" autoComplete="url" value={formData.contact?.website ?? ''} onChange={handleContactChange} className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"/>
                            </div>
                        </div>
                        <div className="mt-6">
                            <h4 className="text-sm font-semibold text-brand-blue mb-1">Social Links</h4>
                            <p className="text-sm text-gray-600 mb-3">Type your username or paste the link to your page. We'll tidy it up.</p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {SOCIAL_PLATFORMS.map(platform => {
                                    const value = formData.contact?.socials?.[platform] ?? '';
                                    const problem = socialProblem(platform, value);
                                    return (
                                        <div key={platform}>
                                            <label htmlFor={`social-${platform}`} className="block text-sm font-medium text-gray-700 mb-1">{SOCIAL_LABEL[platform]}</label>
                                            <input id={`social-${platform}`} type="text" name={platform} placeholder="Username or link" autoComplete="off" value={value} onChange={handleSocialChange} onBlur={handleSocialBlur} aria-invalid={!!problem} className={`block w-full border rounded-md shadow-sm py-3 px-3 ${problem ? 'border-brand-gold' : 'border-gray-300'}`}/>
                                            {problem && <p className="text-sm text-brand-gold mt-1">{problem}</p>}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {isOrganizer(formData) ? (
                        <>
                           <div className="border-t pt-6">
                                <label htmlFor="organizer-about" className="block text-lg font-semibold text-brand-blue mb-2">About Us</label>
                                <p id="organizer-about-help" className="text-sm text-gray-600 mb-1">
                                    Who you are and the markets you run: what makes them special, and what shoppers and vendors can expect. At least {ORGANIZER_ABOUT_MIN} characters.
                                </p>
                                <HelpTip tip="On iOS Safari, if the microphone button is greyed out, go to Settings › Safari › Microphone and select Ask instead of Allow." />
                                <textarea
                                    id="organizer-about"
                                    aria-describedby="organizer-about-help organizer-about-count"
                                    name="description"
                                    value={formData.description ?? ''}
                                    onChange={handleChange}
                                    rows={4}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                />
                                <p id="organizer-about-count" className={`text-sm mt-1 ${pageNeeds?.about ? 'text-gray-600' : 'text-brand-light-blue'}`}>
                                    {pageNeeds?.about
                                      ? `${pageNeeds.aboutLength} of ${ORGANIZER_ABOUT_MIN} characters needed`
                                      : `✓ ${pageNeeds?.aboutLength ?? 0} characters`}
                                </p>
                            </div>
                           <div>
                                <label className="block text-sm font-medium text-gray-700">Address</label>
                                <input 
                                    type="text" 
                                    name="address"
                                    value={formData.location.address} 
                                    onChange={e => setFormData({...formData, location: {...formData.location, address: e.target.value }})}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                />
                            </div>
                            <div className="border-t pt-6">
                                <h3 className="text-lg font-semibold text-brand-blue mb-2">Schedule</h3>
                                <div className="grid grid-cols-3 gap-4">
                                <select
                                        value={formData.schedule?.rules[0]?.dayOfWeek}
                                        onChange={e => {
                                            const newRules = [...(formData.schedule?.rules ?? [])];
                                            if(newRules.length > 0) {
                                                newRules[0] = {...newRules[0], dayOfWeek: e.target.value as DayOfWeek};
                                                setFormData({...formData, schedule: {...formData.schedule, rules: newRules }});
                                            }
                                        }}
                                        className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                >
                                    {Object.values(DayOfWeek).map(day => <option key={day} value={day}>{day}</option>)}
                                </select>
                                    <input type="time" value={formData.schedule?.rules[0]?.startTime} className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"/>
                                    <input type="time" value={formData.schedule?.rules[0]?.endTime} className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"/>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
                                    <input
                                        type="text"
                                        placeholder="e.g. Year-round, May–October"
                                        value={formData.schedule?.notes ?? ''}
                                        onChange={e => setFormData({...formData, schedule: {...formData.schedule, notes: e.target.value}})}
                                        className="mt-2 block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                    />
                                </div>
                                {scheduleConflicts.length > 0 && (
                                    <div className="mt-4 p-4 bg-yellow-100 border-l-4 border-yellow-500 text-yellow-700">
                                        <div className="flex">
                                            <div className="py-1"><WarningIcon className="h-5 w-5 text-yellow-500 mr-3"/></div>
                                            <div>
                                                <p className="font-bold">Potential Schedule Conflict</p>
                                                <ul className="list-disc list-inside text-sm">
                                                    {scheduleConflicts.map((conflict, i) => <li key={i}>{conflict}</li>)}
                                                </ul>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                            <div className="border-t pt-6">
                                <h3 className="text-lg font-semibold text-brand-blue mb-2">Market Type</h3>
                                <p className="text-sm text-gray-500 mb-3">Select the type that best describes your market.</p>
                                <div className="grid grid-cols-2 gap-1.5">
                                    {Object.values(MarketCategories).map(cat => (
                                        <label key={cat} className="flex items-center">
                                            <input
                                                type="checkbox"
                                                value={cat}
                                                checked={(formData as Organizer).marketTypes?.includes(cat) || false}
                                                onChange={() => {
                                                    const market = formData as Organizer;
                                                    const current = market.marketTypes || [];
                                                    const updated = current.includes(cat)
                                                        ? current.filter(t => t !== cat)
                                                        : [...current, cat];
                                                    setFormData({ ...formData, marketTypes: updated });
                                                }}
                                                className="h-4 w-4 border-gray-300 text-brand-blue focus:ring-brand-gold"
                                            />
                                            <span className="ml-2 text-sm text-gray-600">{cat}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>
                            <div className="border-t pt-6">
                                <h3 className="text-lg font-semibold text-brand-blue mb-2">Market Tags</h3>
                                <p className="text-sm text-gray-500 mb-4">Select all tags that describe your market's format, amenities, and policies.</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                {[
                                  { label: "Schedule & Format", tags: ["Weekly", "Bi-Weekly", "Monthly", "Annual", "Seasonal", "Indoor", "Outdoor", "Street Closure", "On-Farm"] },
                                  { label: "Vendor Policy", tags: ["Juried", "Non-Juried", "Youth Vendors Welcome", "Commercial Vendors Welcome", "Invitation Only"] },
                                  { label: "Admission", tags: ["Free Admission", "Paid Admission", "Pay-What-You-Can"] },
                                  { label: "Amenities", tags: ["Free Parking", "Paid Parking", "Street Parking", "Wheelchair Accessible", "Public Washrooms", "Picnic Area", "Seating Available", "Kids Play Area", "Dog Friendly"] },
                                  { label: "Experience", tags: ["Live Music", "Entertainment", "Licensed (Alcohol)", "Food Available", "ATM On-Site"] },
                                  { label: "Payment Accepted", tags: ["Cash", "Debit/Credit", "E-Transfer"] },
                                ].map(({ label, tags }) => (
                                  <div key={label} className="bg-gray-50 border border-gray-200 rounded-lg p-3">
                                    <p className="text-xs font-semibold text-brand-blue uppercase tracking-wider mb-2">{label}</p>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
                                      {tags.map(tag => (
                                        <label key={tag} className="flex items-center gap-1.5">
                                          <input
                                            type="checkbox"
                                            value={tag}
                                            checked={(formData as Organizer).tags?.includes(tag) || false}
                                            onChange={(e) => {
                                              const market = formData as Organizer;
                                              const current = market.tags || [];
                                              const updated = e.target.checked
                                                ? [...current, e.target.value]
                                                : current.filter((t: string) => t !== e.target.value);
                                              setFormData({ ...formData, tags: updated });
                                            }}
                                            className="h-3.5 w-3.5 rounded border-gray-300 text-brand-blue focus:ring-brand-gold flex-shrink-0"
                                          />
                                          <span className="text-sm text-gray-600 leading-tight">{tag}</span>
                                        </label>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                                </div>
                            </div>
                        </>
                    ) : (
                         <>
                            <div className="border-t pt-6">
                                <h3 className="text-lg font-semibold text-brand-blue mb-2">About Us</h3>
                                <p className="text-xs text-gray-400 mb-1">Tell shoppers who you are, what you make, and what makes you different.</p>
                                <HelpTip tip="On iOS Safari, if the microphone button is greyed out, go to Settings › Safari › Microphone and select Ask instead of Allow." />
                                <textarea
                                    name="description"
                                    value={formData.description ?? ''}
                                    onChange={handleChange}
                                    rows={4}
                                    className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                />
                            </div>
                            <div className="border-t pt-6">
                                <h3 className="text-lg font-semibold text-brand-blue mb-2">Vendor Type</h3>
                                <p className="text-sm text-gray-500 mb-3">Select all types that describe your business.</p>
                                {(formData.vendorTypes?.length ?? 0) >= 3 && (
                                    <p className="text-xs text-amber-600 mb-2">Maximum 3 types selected.</p>
                                )}
                                <div className="grid grid-cols-2 gap-2">
                                    {(VendorTypes as readonly string[]).map(vt => (
                                        <label key={vt} className="flex items-start">
                                            <input
                                                type="checkbox"
                                                value={vt}
                                                checked={formData.vendorTypes?.includes(vt) || false}
                                                disabled={!formData.vendorTypes?.includes(vt) && (formData.vendorTypes?.length ?? 0) >= 3}
                                                onChange={(e) => handleCheckboxChange(e, 'vendorTypes')}
                                                className="h-4 w-4 rounded border-gray-300 text-brand-blue focus:ring-brand-gold"
                                            />
                                            <span className="ml-2 text-sm text-gray-600">{vt}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>
                            <div className="border-t pt-6">
                                <h3 className="text-lg font-semibold text-brand-blue mb-2">Tags</h3>
                                <p className="text-sm text-gray-500 mb-4">Select all tags that describe your products, practices, and payment methods.</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                {[
                                  { label: "Fresh & Farm", tags: ["Fresh Vegetables", "Fresh Fruits", "Organic Produce", "Herbs & Spices", "Spices & Seasonings", "Plants & Flowers", "Gardening Supplies", "Fresh Meat", "Seafood", "Poultry", "Milk & Cheese", "Eggs", "Yogurt & Butter"] },
                                  { label: "Food & Drink", tags: ["Bread & Pastries", "Cakes & Cookies", "Jam & Preserves", "Hot Sauce & Condiments", "Jerky & Dried Meats", "Meal Kits", "Pickles & Fermented", "Ready-to-Eat Meals", "Street Food", "Food Truck", "Coffee & Tea", "Juices & Smoothies", "Craft Beverages", "Beer", "Wine", "Cider", "Spirits"] },
                                  { label: "Art & Craft", tags: ["Paintings & Drawings", "Prints & Posters", "Sculptures", "Photography", "Glass Art", "Jewelry - Metal", "Jewelry - Non-metal", "Pottery", "Woodworking", "Textiles", "Fibre Art", "Quilting", "Leather Goods", "Candles", "Macrame", "Knit & Crochet", "Sewing", "Stickers & Paper Goods", "Resin", "3D Printing", "Sublimation"] },
                                  { label: "Clothing & Accessories", tags: ["Apparel", "Hats & Scarves", "Handbags & Purses", "Children's Clothing"] },
                                  { label: "Home & Wellness", tags: ["Home Decor", "Skincare Products", "Handmade Soaps", "Essential Oils", "Cosmetics", "Crystals"] },
                                  { label: "Kids & Pets", tags: ["Toys & Games", "Educational Products", "Pet Food & Treats", "Pet Accessories", "Pet Toys"] },
                                  { label: "Vintage & Collectibles", tags: ["Antique Furniture", "Vintage Clothing", "Vintage Items", "Collectible Memorabilia"] },
                                  { label: "Books & Music", tags: ["New Books", "Used Books", "Rare & Antiquarian Books", "Author", "CDs & Vinyl Records", "Musical Instruments", "Recording Artist"] },
                                  { label: "Services & Experiences", tags: ["Face Painting", "Henna Art", "Massage", "Tarot Reading", "Repair Services", "Music Performance"] },
                                  { label: "Commercial / Reseller", tags: ["Norwex", "Sweetlegs", "Usborne Books", "doTERRA", "Young Living", "Arbonne", "Mary Kay", "Avon", "Tupperware", "Pampered Chef", "Scentsy", "Amway", "Herbalife", "Isagenix", "Forever Living", "Nu Skin", "Shaklee"] },
                                  { label: "How you make it", tags: ["Original Artwork", "Commissions Available", "Handmade", "Upcycled", "Sustainable", "Organic", "Fair Trade", "Local Ingredients", "Pesticide-Free", "Hydroponic", "Free Range", "Grass Fed", "Cruelty-Free"] },
                                  { label: "Dietary & Allergen", tags: ["Gluten-Free", "Dairy-Free", "Nut-Free", "Keto", "Vegan"] },
                                  { label: "Payment", tags: ["Cash", "Debit/Credit", "E-Transfer"] },
                                ].map(({ label, tags }) => (
                                  <div key={label} className="bg-gray-50 border border-gray-200 rounded-lg p-3">
                                    <p className="text-xs font-semibold text-brand-blue uppercase tracking-wider mb-2">{label}</p>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
                                      {tags.map(tag => (
                                        <label key={tag} className="flex items-start gap-1.5">
                                          <input
                                            type="checkbox"
                                            value={tag}
                                            checked={formData.tags?.includes(tag) || false}
                                            onChange={(e) => handleCheckboxChange(e, 'tags')}
                                            className="h-3.5 w-3.5 rounded border-gray-300 text-brand-blue focus:ring-brand-gold flex-shrink-0"
                                          />
                                          <span className="text-sm text-gray-600 leading-tight">{tag}</span>
                                        </label>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                                </div>
                                <p className="mt-2 text-xs text-gray-400">Don't see the right tag? Let us know at hello@vimarkets.ca</p>
                            </div>
                            <div className="border-t pt-6">
                                <h3 className="text-lg font-semibold text-brand-blue mb-2">Markets I'm Attending:</h3>
                                <p className="text-sm text-gray-500 mb-4">Link your profile to the markets where you sell.</p>

                                {/* Combined current list */}
                                {(() => {
                                  const vendor = formData as Vendor;
                                  const existingItems = (vendor.attendingMarkets || []).map(entry => {
                                    const m = allMarkets.find(am => am.id === entry.marketId);
                                    return {
                                      key: `existing-${entry.marketId}`,
                                      name: m?.name ?? entry.marketId,
                                      city: m?.location?.city,
                                      date: entry.date,
                                      isUnclaimed: !!m && !m.organizerId,
                                      onRemove: () => setFormData({
                                        ...formData,
                                        attendingMarkets: (vendor.attendingMarkets || []).filter(e => e.marketId !== entry.marketId),
                                      } as Vendor),
                                    };
                                  });
                                  const pendingLinkItems = pendingLinks.map(pl => ({
                                    key: `pl-${pl.marketId}`,
                                    name: pl.name,
                                    city: pl.city,
                                    date: pl.date,
                                    isUnclaimed: pl.status === 'unclaimed',
                                    onRemove: () => setPendingLinks(prev => prev.filter(p => p.marketId !== pl.marketId)),
                                  }));
                                  const pendingNewItems = pendingNewMarkets.map((pn, i) => ({
                                    key: `pn-${i}-${pn.name}`,
                                    name: pn.name,
                                    city: pn.city,
                                    date: pn.date,
                                    isUnclaimed: true as const,
                                    onRemove: () => setPendingNewMarkets(prev => prev.filter((_, j) => j !== i)),
                                  }));
                                  const allItems = [...existingItems, ...pendingLinkItems, ...pendingNewItems];
                                  if (allItems.length === 0) return null;
                                  return (
                                    <ul className="mb-4 space-y-2">
                                      {allItems.map(item => (
                                        <li key={item.key} className="flex items-center justify-between gap-2 p-3 border border-gray-200 rounded-md bg-gray-50">
                                          <div className="flex items-center gap-2 flex-wrap min-w-0">
                                            <span className="font-medium text-sm text-gray-800 truncate">{item.name}</span>
                                            {item.city && <span className="text-xs text-gray-500">{item.city}</span>}
                                            <span className="text-xs text-gray-400">{item.date}</span>
                                            {item.isUnclaimed && (
                                              <span className="bg-brand-gold/10 text-brand-gold text-sm rounded-full px-2 py-0.5 whitespace-nowrap">no organizer yet</span>
                                            )}
                                          </div>
                                          <button
                                            type="button"
                                            onClick={item.onRemove}
                                            className="flex-shrink-0 text-gray-400 hover:text-red-500 transition-colors"
                                            aria-label={`Remove ${item.name}`}
                                          >
                                            <XIcon className="w-4 h-4" />
                                          </button>
                                        </li>
                                      ))}
                                    </ul>
                                  );
                                })()}

                                {isFreeUser && ((formData as Vendor).attendingMarkets?.length ?? 0) + pendingLinks.length + pendingNewMarkets.length >= 3 ? (
                                  <p className="text-sm text-gray-500 italic mt-2">
                                    Free accounts can connect to up to 3 markets.{' '}
                                    {onOpenUpgradeModal ? (
                                      <button type="button" onClick={onOpenUpgradeModal} className="underline text-brand-light-blue hover:text-brand-blue">Upgrade to Pro</button>
                                    ) : 'Upgrade to Pro'}{' '}
                                    for unlimited connections.
                                  </p>
                                ) : (<>
                                {/* Search for an existing market */}
                                {!selectedSearchResult ? (
                                  <div className="mb-4">
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Search for a market</label>
                                    <input
                                      type="text"
                                      value={searchQuery}
                                      onChange={e => setSearchQuery(e.target.value)}
                                      placeholder="Type a market name…"
                                      className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                    />
                                    {searchQuery.length > 0 && (() => {
                                      const vendor = formData as Vendor;
                                      const alreadyLinked = new Set([
                                        ...(vendor.attendingMarkets || []).map(m => m.marketId),
                                        ...pendingLinks.map(pl => pl.marketId),
                                      ]);
                                      const results = allMarkets.filter(m => !alreadyLinked.has(m.id) && fuzzyMatch(searchQuery, m.name));
                                      if (results.length === 0) {
                                        return <p className="mt-2 text-sm text-gray-500">No markets found matching "{searchQuery}".</p>;
                                      }
                                      return (
                                        <ul className="mt-1 border border-gray-200 rounded-md bg-white shadow-sm divide-y divide-gray-100 max-h-48 overflow-y-auto">
                                          {results.map(m => (
                                            <li key={m.id}>
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setSelectedSearchResult({ id: m.id, name: m.name, city: m.location?.city, status: m.organizerId ? 'claimed' : 'unclaimed' });
                                                  setSearchQuery('');
                                                }}
                                                className="w-full text-left px-4 py-3 text-sm hover:bg-brand-cream/60 transition-colors flex items-center justify-between gap-2"
                                              >
                                                <span>
                                                  <span className="font-medium">{m.name}</span>
                                                  {m.location?.city && <span className="ml-2 text-gray-500 text-xs">{m.location.city}</span>}
                                                </span>
                                                {!m.organizerId && (
                                                  <span className="bg-brand-gold/10 text-brand-gold text-sm rounded-full px-2 py-0.5 flex-shrink-0">no organizer yet</span>
                                                )}
                                              </button>
                                            </li>
                                          ))}
                                        </ul>
                                      );
                                    })()}
                                  </div>
                                ) : (
                                  <div className="mb-4 p-3 border border-gray-200 rounded-md bg-brand-cream/40">
                                    <p className="text-sm font-medium text-gray-700 mb-2">
                                      Adding <span className="font-semibold text-brand-blue">{selectedSearchResult.name}</span>
                                      {selectedSearchResult.city && <span className="text-gray-500"> — {selectedSearchResult.city}</span>}
                                    </p>
                                    <div className="flex items-end gap-2">
                                      <div className="flex-1">
                                        <label className="block text-xs font-medium text-gray-600 mb-1">Date you attend (or next date)</label>
                                        <input
                                          type="date"
                                          value={selectedSearchDate}
                                          onChange={e => setSelectedSearchDate(e.target.value)}
                                          className="block w-full border border-gray-300 rounded-md shadow-sm py-2.5 px-3 text-sm"
                                        />
                                      </div>
                                      <button
                                        type="button"
                                        disabled={!selectedSearchDate}
                                        onClick={() => {
                                          setPendingLinks(prev => [...prev, {
                                            marketId: selectedSearchResult.id,
                                            date: selectedSearchDate,
                                            name: selectedSearchResult.name,
                                            city: selectedSearchResult.city,
                                            status: selectedSearchResult.status,
                                          }]);
                                          setSelectedSearchResult(null);
                                          setSelectedSearchDate('');
                                        }}
                                        className="bg-brand-blue text-white text-sm font-semibold px-4 py-2.5 rounded-md hover:bg-opacity-90 disabled:opacity-50 min-h-[2.75rem]"
                                      >
                                        Add
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => { setSelectedSearchResult(null); setSelectedSearchDate(''); }}
                                        className="text-sm text-gray-600 px-3 py-2.5 rounded-md hover:bg-gray-100 min-h-[2.75rem]"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {/* Manual add fallback */}
                                {!manualFormOpen ? (
                                  <button
                                    type="button"
                                    onClick={() => setManualFormOpen(true)}
                                    className="text-sm text-brand-light-blue hover:text-brand-blue underline"
                                  >
                                    Can't find your market? Add it manually
                                  </button>
                                ) : (
                                  <div className="border border-gray-200 rounded-md p-4 bg-gray-50 mt-2">
                                    <h4 className="text-sm font-semibold text-brand-blue mb-3">Add a Market Not Yet in the Directory</h4>
                                    {manualName.length >= 3 && (() => {
                                      const suggestion = allMarkets.find(m => fuzzyMatch(manualName, m.name));
                                      if (!suggestion || suggestion.id === dismissedSuggestionId) return null;
                                      return (
                                        <div className="mb-3 p-3 border border-gray-200 rounded-md bg-brand-cream/40 text-sm">
                                          <p className="font-medium text-gray-700 mb-1">Did you mean this market?</p>
                                          <p className="font-semibold text-brand-blue">{suggestion.name}{suggestion.location?.city ? ` — ${suggestion.location.city}` : ''}</p>
                                          <div className="flex gap-2 mt-2">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setSelectedSearchResult({ id: suggestion.id, name: suggestion.name, city: suggestion.location?.city, status: suggestion.status });
                                                setManualFormOpen(false);
                                                setManualName(''); setManualCity(''); setManualVenue(''); setManualAddress(''); setManualDate('');
                                                setDismissedSuggestionId(null);
                                              }}
                                              className="text-xs font-semibold text-white bg-brand-blue px-3 py-1.5 rounded-md hover:bg-opacity-90"
                                            >
                                              Yes, this one
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setDismissedSuggestionId(suggestion.id)}
                                              className="text-xs text-gray-600 px-3 py-1.5 rounded-md hover:bg-gray-200"
                                            >
                                              No, different
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })()}
                                    <div className="space-y-3">
                                      <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Market name <span className="text-red-500">*</span></label>
                                        <input
                                          type="text"
                                          value={manualName}
                                          onChange={e => setManualName(e.target.value)}
                                          className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                          placeholder="e.g. Comox Valley Farmers Market"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Venue name</label>
                                        <input
                                          type="text"
                                          value={manualVenue}
                                          onChange={e => setManualVenue(e.target.value)}
                                          className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                          placeholder="e.g. Florence Filberg Centre"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Address</label>
                                        <input
                                          type="text"
                                          value={manualAddress}
                                          onChange={e => setManualAddress(e.target.value)}
                                          className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                          placeholder="e.g. 411 Anderton Ave"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">City</label>
                                        <input
                                          type="text"
                                          value={manualCity}
                                          onChange={e => setManualCity(e.target.value)}
                                          className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                          placeholder="e.g. Courtenay"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-sm font-medium text-gray-700 mb-1">Date you attend (or next date) <span className="text-red-500">*</span></label>
                                        <input
                                          type="date"
                                          value={manualDate}
                                          onChange={e => setManualDate(e.target.value)}
                                          className="block w-full border border-gray-300 rounded-md shadow-sm py-3 px-3"
                                        />
                                      </div>
                                      <div className="flex gap-2 pt-1">
                                        <button
                                          type="button"
                                          disabled={!manualName.trim() || !manualDate}
                                          onClick={() => {
                                            setPendingNewMarkets(prev => [...prev, {
                                              name: manualName.trim(),
                                              city: manualCity.trim() || undefined,
                                              venueName: manualVenue.trim() || undefined,
                                              address: manualAddress.trim() || undefined,
                                              date: manualDate,
                                            }]);
                                            setManualName(''); setManualCity(''); setManualVenue(''); setManualAddress(''); setManualDate('');
                                            setManualFormOpen(false);
                                            setDismissedSuggestionId(null);
                                          }}
                                          className="bg-brand-blue text-white text-sm font-semibold px-4 py-2.5 rounded-md hover:bg-opacity-90 disabled:opacity-50 min-h-[2.75rem]"
                                        >
                                          Add Market
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setManualFormOpen(false);
                                            setManualName(''); setManualCity(''); setManualVenue(''); setManualAddress(''); setManualDate('');
                                            setDismissedSuggestionId(null);
                                          }}
                                          className="text-sm text-gray-600 px-3 py-2.5 rounded-md hover:bg-gray-100 min-h-[2.75rem]"
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                )}
                                </>)}
                            </div>
                        </>
                    )}

                    <div className="border-t pt-6 space-y-6">
                        <h3 className="text-lg font-semibold text-brand-blue">Images</h3>

                        {/* Current logo preview */}
                        {formData.logoUrl && (
                            <div>
                                <p className="text-sm font-medium text-gray-700 mb-2">Current Logo</p>
                                <img src={formData.logoUrl} alt="Current logo" className="w-24 h-24 rounded-full object-cover border-2 border-gray-200" />
                            </div>
                        )}
                        <ImageUploader
                            id="logo-manager"
                            label="Upload New Logo (square)"
                            onFilesChanged={(files) => setPendingLogoFile(files[0] ?? null)}
                            maxFiles={1}
                            maxSizeKB={MAX_IMAGE_SIZE_BYTES / 1024}
                            allowedTypes={ALLOWED_IMAGE_TYPES}
                            aspectRatio="1:1"
                            maxDimension={600}
                        />

                        {/* Current gallery — square thumbnails with header designation */}
                        {formData.photos && formData.photos.length > 0 && (
                            <div>
                                <p className="text-sm font-medium text-gray-700 mb-1">
                                    Current Gallery ({formData.photos.length} photo{formData.photos.length !== 1 ? 's' : ''})
                                </p>
                                <p className="text-xs text-gray-500 mb-2">Hover a photo and click "Set header" to use it as the hero banner. Wide, simple compositions work best — busy or portrait-oriented photos may get cropped. Use the Top / Ctr / Bot control on the active header to adjust framing.</p>
                                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                                    {formData.photos.map((url, i) => {
                                        const isHeader = formData.headerPhotoUrl === url;
                                        return (
                                            <div key={i} className="relative group">
                                                <img
                                                    src={url}
                                                    alt={`Gallery ${i + 1}`}
                                                    className={`w-full aspect-square object-cover rounded-md border-2 transition-colors ${isHeader ? 'border-brand-blue' : 'border-gray-200'}`}
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const updatedPhotos = formData.photos!.filter((_, j) => j !== i);
                                                        setFormData({
                                                            ...formData,
                                                            photos: updatedPhotos,
                                                            ...(isHeader ? { headerPhotoUrl: undefined } : {}),
                                                        });
                                                    }}
                                                    className="absolute top-1 right-1 bg-black/60 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                                                    aria-label={`Remove photo ${i + 1}`}
                                                >
                                                    <XIcon className="w-3 h-3" />
                                                </button>
                                                {isHeader && (
                                                    <div className="absolute inset-x-0 bottom-5 flex">
                                                        {(['top', 'center', 'bottom'] as const).map(pos => {
                                                            const active = (formData.headerPhotoPosition ?? 'center') === pos;
                                                            return (
                                                                <button
                                                                    key={pos}
                                                                    type="button"
                                                                    onClick={(e) => { e.stopPropagation(); setFormData({ ...formData, headerPhotoPosition: pos }); }}
                                                                    className={`flex-1 text-[9px] leading-none py-0.5 font-medium transition-colors border-x border-white/20 first:border-l-0 last:border-r-0 ${active ? 'bg-brand-blue text-white' : 'bg-black/55 text-white/80 hover:bg-black/70'}`}
                                                                >
                                                                    {pos === 'top' ? 'Top' : pos === 'center' ? 'Ctr' : 'Bot'}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => setFormData({ ...formData, headerPhotoUrl: isHeader ? undefined : url, headerPhotoPosition: undefined })}
                                                    className={`absolute inset-x-0 bottom-0 text-xs py-0.5 rounded-b-md font-medium transition-all ${isHeader ? 'bg-brand-blue text-white' : 'bg-black/60 text-white opacity-0 group-hover:opacity-100'}`}
                                                >
                                                    {isHeader ? '★ Header' : 'Set header'}
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                        {isFreeUser && (formData.photos?.length ?? 0) >= 3 ? (
                            <p className="text-sm text-gray-500 italic">
                                Free accounts include up to 3 gallery photos.{' '}
                                {onOpenUpgradeModal ? (
                                    <button type="button" onClick={onOpenUpgradeModal} className="underline text-brand-light-blue hover:text-brand-blue">Upgrade to Pro</button>
                                ) : 'Upgrade to Pro'}{' '}
                                for unlimited photos.
                            </p>
                        ) : (
                            <ImageUploader
                                id="gallery-manager"
                                label={isFreeUser ? `Add Gallery Photos (${3 - (formData.photos?.length ?? 0)} of 3 slots remaining)` : 'Add Gallery Photos'}
                                onFilesChanged={(files) => setPendingGalleryFiles(files)}
                                maxFiles={isFreeUser ? 3 - (formData.photos?.length ?? 0) : undefined}
                                maxSizeKB={MAX_IMAGE_SIZE_BYTES / 1024}
                                allowedTypes={ALLOWED_IMAGE_TYPES}
                            />
                        )}
                    </div>
                </>
            )}

            {activeTab === 'settings' && isOrganizer(formData) && (
                // Called as a function (not <ApplicationSettings />): it's defined inside this component,
                // so rendering it as a component remounts it on every keystroke and the textarea loses focus
                ApplicationSettings({ marketData: formData })
            )}

             {activeTab === 'applications' && isOrganizer(formData) && (
                <ManageApplications marketData={formData} />
            )}

            {activeTab === 'reviews' && (
                 <div>
                    <h2 className="text-2xl font-serif text-brand-blue mb-2">Your Reviews</h2>
                    <p className="text-sm text-gray-600 mb-4">
                        Every review is checked by the VI Markets team before it appears on your profile.
                    </p>
                    {listingReviews.length > 0 ? (
                        <div className="space-y-4">
                            {listingReviews.map(review => (
                                <div key={review.id} className="p-3 border rounded-md bg-brand-cream/60">
                                    <div className="flex items-start justify-between gap-3">
                                        <p className="font-semibold">{review.author} <span className="font-normal text-gray-600">rated {review.rating}/5 · {review.date}</span></p>
                                        <span className={`text-sm font-medium px-2 py-0.5 rounded-full flex-shrink-0 ${review.status === 'approved' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>
                                            {review.status === 'approved' ? 'Published' : 'Awaiting approval'}
                                        </span>
                                    </div>
                                    <p className="text-sm text-gray-800 my-1">"{review.comment}"</p>
                                    <ReviewRemovalRequest review={review} onSubmit={onRequestReviewRemoval} />
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-sm text-gray-600">You don't have any reviews yet.</p>
                    )}
                </div>
            )}
            
            {activeTab === 'billing' && (
                <BillingPanel />
            )}
          
          {/* Upload progress */}
          {uploadProgress !== null && (
            <div className="pt-4">
              <div className="flex items-center justify-between text-sm text-brand-blue mb-1">
                <span>Uploading images…</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div
                  className="bg-brand-blue h-2 rounded-full transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}
          {uploadError && (
            <p className="text-sm text-red-600 pt-2">{uploadError}</p>
          )}

          <div className="flex justify-end pt-6 border-t">
            <button type="button" onClick={onBack} className="bg-gray-200 text-gray-700 py-3 px-4 rounded-md mr-4 hover:bg-gray-300 min-h-[3rem]">Cancel</button>
            <button
              type="submit"
              disabled={isClosed || uploadProgress !== null || isSaving}
              className="bg-brand-blue text-white font-semibold py-3 px-6 rounded-md hover:bg-opacity-90 disabled:opacity-60 flex items-center gap-2 min-h-[3rem]"
            >
              {(uploadProgress !== null || isSaving) && (
                <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/>
                </svg>
              )}
              {saveSuccess ? '✓ Saved' : (uploadProgress !== null || isSaving) ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
      </div>
    </>
  );
};

export default ProfileManager;