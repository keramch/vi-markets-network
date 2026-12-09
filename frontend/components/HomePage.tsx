import HandCheckedMark from './HandCheckedMark';
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import type {
  Organizer,
  Vendor,
  Coordinates,
  MarketCategory,
  VendorType,
  Review,
  Market,
  User,
} from "../types";
import { MarketCategories, VendorTypes } from "../types";
import MarketCard from "./MarketCard";
import OrganizerCard from "./OrganizerCard";
import VendorCard from "./VendorCard";
import ComingUp from "./ComingUp";
import { SearchIcon, MapPinIcon, FilterIcon, XIcon } from "./Icons";
import { getDistance, rememberBrowseList, applyScrollRestore, loadTabState, saveTabState, nextOccurrence } from "../utils";

interface HomePageProps {
  organizers: Organizer[];
  markets: Market[]; // published markets (the events people go to, T128)
  vendors: Vendor[];
  currentUser: User | null;
  isLoading: boolean;
  onSelectMarket: (id: string) => void;
  onSelectVendor: (id: string) => void;
  onSelectOrganizer: (id: string) => void;
  onViewAllMarkets: () => void;
  onViewAllVendors: () => void;
}

interface SearchableMarket extends Market {
  distance?: number;
}
interface SearchableVendor extends Vendor {
  distance?: number;
}

// How many listings the homepage Featured grid shows (3 rows of 4 on desktop)
const FEATURED_COUNT = 12;

// --- helpers ---

const fuzzySearch = (term: string, text: string | undefined) => {
  if (!text) return false;
  const searchWords = term.toLowerCase().split(" ").filter((w) => w);
  const targetText = text.toLowerCase();
  return searchWords.every((word) => targetText.includes(word));
};

const noResultsMessages = [
  "🥕 No matches found — maybe try 'bread' instead of 'sourdough'?",
  "🌾 Nothing sprouting here yet! Try widening your search.",
  "🧺 Empty basket! Maybe your next favorite is setting up soon.",
  "🐝 Buzz buzz… no vendors found nearby.",
  "🍯 Sweet nothing! Try checking another town or tag.",
  "🦦 No luck, but the otters say hi!",
  "🌲 Nothing here yet — maybe it's still growing.",
  "🍁 Crickets… or maybe just the wind in the cedars.",
  "🪶 No vendors nearby — but the ravens are talking about it.",
  "🌊 No matches found — take a deep breath of salty air and try again.",
];

// --- Flat tag list for More Filters panel ---
const SHOPPER_TAGS = [
  "Organic", "Vegan", "Gluten-Free", "Dairy-Free", "Nut-Free",
  "Keto", "Ready to Eat", "Handmade", "Sustainable", "Fair Trade",
  "Upcycled/Recycled", "Cruelty-Free", "Local Ingredients", "Family Farm",
];

// --- Chevron icon (inline, no extra import needed) ---
const ChevronDownIcon = ({ className }: { className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 20 20"
    fill="currentColor"
    className={className}
  >
    <path
      fillRule="evenodd"
      d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
      clipRule="evenodd"
    />
  </svg>
);

// --- Slim dropdown select ---
function FilterSelect<T extends string>({
  value,
  onChange,
  placeholder,
  options,
}: {
  value: T | "all";
  onChange: (val: T | "all") => void;
  placeholder: string;
  options: readonly T[];
}) {
  const isActive = value !== "all";
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T | "all")}
        className={`appearance-none text-xs pl-3 pr-7 py-1.5 rounded-full border-0 focus:outline-none focus:ring-2 focus:ring-white cursor-pointer transition-colors ${
          isActive
            ? "bg-white text-brand-gold font-semibold"
            : "bg-white/90 text-gray-800 hover:bg-white"
        }`}
      >
        <option value="all">{placeholder}</option>
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
      <ChevronDownIcon
        className={`pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${
          isActive ? "text-brand-gold" : "text-gray-500"
        }`}
      />
    </div>
  );
}

const SkeletonCard = () => (
  <div className="rounded-xl bg-white shadow-sm animate-pulse">
    <div className="h-36 bg-gray-200 rounded-t-xl" />
    <div className="p-3 space-y-2">
      <div className="h-3 bg-gray-200 rounded w-3/4" />
      <div className="h-3 bg-gray-200 rounded w-1/2" />
    </div>
  </div>
);

const HomePage: React.FC<HomePageProps> = ({
  organizers,
  markets,
  vendors,
  currentUser,
  isLoading,
  onSelectMarket,
  onSelectVendor,
  onSelectOrganizer,
  onViewAllMarkets,
  onViewAllVendors,
}) => {
  // Search words and filters are kept for this browser tab, so coming back
  // from a profile shows the same results (T118)
  const [savedSearch] = useState(() =>
    loadTabState("vim-home-search", {
      searchTerm: "",
      marketCategory: "all" as MarketCategory | "all",
      vendorType: "all" as VendorType | "all",
      vendorTags: [] as string[],
    })
  );
  const [searchTerm, setSearchTerm] = useState(savedSearch.searchTerm);
  const [locationTerm, setLocationTerm] = useState("");

  const [filteredMarkets, setFilteredMarkets] = useState<SearchableMarket[]>(
    []
  );
  const [filteredVendors, setFilteredVendors] = useState<SearchableVendor[]>(
    []
  );

  const [userLocation, setUserLocation] = useState<Coordinates | null>(null);
  const [locationStatus, setLocationStatus] = useState("Checking location...");
  const [searchCenter, setSearchCenter] = useState<Coordinates | null>(null);

  const [selectedMarketCategory, setSelectedMarketCategory] =
    useState<MarketCategory | "all">(savedSearch.marketCategory);
  const [selectedVendorTypes, setSelectedVendorTypes] =
    useState<VendorType | "all">(savedSearch.vendorType);
  const [selectedVendorTags, setSelectedVendorTags] = useState<string[]>(savedSearch.vendorTags);

  useEffect(() => {
    saveTabState("vim-home-search", {
      searchTerm,
      marketCategory: selectedMarketCategory,
      vendorType: selectedVendorTypes,
      vendorTags: selectedVendorTags,
    });
  }, [searchTerm, selectedMarketCategory, selectedVendorTypes, selectedVendorTags]);
  const [sortBy, setSortBy] = useState<"match" | "distance">("match");

  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);

  // What's New carousel
  const carouselRef = useRef<HTMLDivElement>(null);
  // card width (w-36 = 144px) + gap (gap-3 = 12px)
  const CARD_STEP = 156;

  // Opening a profile from a list remembers that list for Previous / Next (T118)
  const resultsLabel = () => {
    const parts = [
      searchTerm.trim() && `"${searchTerm.trim()}"`,
      selectedMarketCategory !== "all" && selectedMarketCategory,
      selectedVendorTypes !== "all" && selectedVendorTypes,
      ...selectedVendorTags,
    ].filter(Boolean);
    return parts.length ? `Back to results: ${parts.join(", ")}` : "Back to results";
  };
  const openMarketFrom = (ids: string[], backLabel: string) => (id: string) => {
    rememberBrowseList("markets", ids, backLabel);
    onSelectMarket(id);
  };
  const openVendorFrom = (ids: string[], backLabel: string) => (id: string) => {
    rememberBrowseList("vendors", ids, backLabel);
    onSelectVendor(id);
  };
  const openOrganizerFrom = (ids: string[], backLabel: string) => (id: string) => {
    rememberBrowseList("organizers", ids, backLabel);
    onSelectOrganizer(id);
  };
  const organizerById = useMemo(() => new Map(organizers.map(o => [o.id, o])), [organizers]);

  const handleTagSelection = (tag: string) => {
    setSelectedVendorTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  // Organizers stay in Featured until stage 4 (T131) decides how Featured works for markets
  const activeOrganizers = useMemo(
    () => organizers.filter((m) => m.status === "active"),
    [organizers]
  );
  const activeMarkets = useMemo(
    () => markets.filter((m) => m.status === "published"),
    [markets]
  );
  const activeVendors = useMemo(
    () => vendors.filter((v) => v.status === "active"),
    [vendors]
  );

  const activeTagCount = selectedVendorTags.length;

  const featuredItems = useMemo(() => {
    const getApprovedRating = (reviews: Review[]) => {
      const approved = (reviews || []).filter(r => r.status === 'approved');
      if (approved.length === 0) return 0;
      return approved.reduce((acc, r) => acc + r.rating, 0) / approved.length;
    };

    const allActive = [
      ...activeOrganizers.map(m => ({ type: "organizer" as const, data: m as Organizer })),
      ...activeVendors.map(v => ({ type: "vendor" as const, data: v as Vendor })),
    ];

    // Tier 1: explicitly featured, shuffled
    const tier1 = allActive
      .filter(item => item.data.isFeatured === true)
      .sort(() => Math.random() - 0.5);

    // Tier 2: at least 1 approved review, sorted by rating desc, shuffled within same rating
    const tier2 = allActive
      .filter(item => (item.data.reviews || []).some(r => r.status === 'approved'))
      .sort((a, b) => {
        const diff = getApprovedRating(b.data.reviews) - getApprovedRating(a.data.reviews);
        return diff !== 0 ? diff : Math.random() - 0.5;
      });

    // Tier 3: no approved reviews, sorted by joinDate descending
    const tier3 = allActive
      .filter(item => !(item.data.reviews || []).some(r => r.status === 'approved'))
      .sort((a, b) => new Date(b.data.joinDate).getTime() - new Date(a.data.joinDate).getTime());

    const uniqueItems = Array.from(
      new Map([...tier1, ...tier2, ...tier3].map(item => [item.data.id, item])).values()
    );

    return uniqueItems.slice(0, FEATURED_COUNT);
  }, [activeOrganizers, activeVendors]);

  // Newest markets, organizers and vendors. A market only shows while it has a
  // date coming up, so past ones drop off (T134).
  const whatsNewItems = useMemo(() => {
    const allItems: { id: string; name: string; type: "market" | "organizer" | "vendor"; image?: string; added: string; verified?: boolean }[] = [
      ...activeMarkets.filter((m) => nextOccurrence(m) !== null).map((m) => ({
        id: m.id, name: m.name, type: "market" as const, verified: m.verified,
        image: m.posterUrl || m.logoUrl || (m.organizerId ? organizerById.get(m.organizerId)?.logoUrl : undefined),
        added: m.createdAt ?? "",
      })),
      ...activeOrganizers.map((o) => ({
        id: o.id, name: o.name, type: "organizer" as const, verified: o.verified,
        image: o.logoUrl || o.photos?.[0], added: o.joinDate ?? "",
      })),
      ...activeVendors.map((v) => ({
        id: v.id, name: v.name, type: "vendor" as const, verified: v.verified,
        image: v.logoUrl || v.photos?.[0], added: v.joinDate ?? "",
      })),
    ];
    return allItems
      .sort((a, b) => new Date(b.added).getTime() - new Date(a.added).getTime())
      .slice(0, 20);
  }, [activeMarkets, activeOrganizers, activeVendors, organizerById]);

  useEffect(() => {
    const STORAGE_KEY = "vi_markets_geolocation";
    const cached = sessionStorage.getItem(STORAGE_KEY);

    if (cached === null) {
      setLocationStatus("Use my location");
      return;
    }

    if (cached === "denied") {
      setLocationStatus("Enter a location to find nearby results.");
      return;
    }

    const coords = JSON.parse(cached) as Coordinates;
    setUserLocation(coords);
    setSearchCenter(coords);
    setLocationStatus("Using current location");
    setLocationTerm("Current Location");
  }, []);

  const handleResetLocation = () => {
    sessionStorage.removeItem("vi_markets_geolocation");
    setUserLocation(null);
    setSearchCenter(null);
    setLocationStatus("Use my location");
    setLocationTerm("");
  };

  const handleRequestLocation = () => {
    const STORAGE_KEY = "vi_markets_geolocation";
    setLocationStatus("Finding your location...");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(coords));
        setUserLocation(coords);
        setSearchCenter(coords);
        setLocationStatus("Using current location");
        setLocationTerm("Current Location");
      },
      () => {
        sessionStorage.setItem(STORAGE_KEY, "denied");
        setLocationStatus("Enter a location to find nearby results.");
      }
    );
  };

  const handleLocationTermChange = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const newLocationTerm = e.target.value;
    setLocationTerm(newLocationTerm);
    if (newLocationTerm === "" || newLocationTerm === "Current Location") {
      setSearchCenter(userLocation);
    } else {
      const term = newLocationTerm.toLowerCase();
      const foundMarket = activeMarkets.find((m) =>
        `${m.location?.address || ""} ${m.location?.city || ""}`.toLowerCase().includes(term)
      );
      if (foundMarket && foundMarket.location?.lat != null && foundMarket.location?.lng != null) {
        setSearchCenter({ lat: foundMarket.location.lat, lng: foundMarket.location.lng });
      } else {
        setSearchCenter(null);
      }
    }
  };

  const performSearch = useCallback(() => {
    let resultsMarkets: SearchableMarket[] = activeMarkets.filter((market) => {
      const organizer = market.organizerId ? organizerById.get(market.organizerId) : undefined;
      const searchTextMatch =
        searchTerm === "" ||
        fuzzySearch(
          searchTerm,
          [market.name, market.description, market.location?.city, market.location?.venueName,
            (market.marketType || []).join(' '), organizer?.name].join(' ')
        );
      const categoryMatch =
        selectedMarketCategory === "all" ||
        (market.marketType || []).includes(selectedMarketCategory);
      return searchTextMatch && categoryMatch;
    });

    let resultsVendors: SearchableVendor[] = activeVendors.filter((vendor) => {
      const searchTextMatch =
        searchTerm === "" ||
        fuzzySearch(
          searchTerm,
          `${vendor.name} ${vendor.description} ${
            (vendor.vendorTypes || []).join(" ")
          } ${(vendor.tags || []).join(" ")}`
        );
      const typeMatch =
        selectedVendorTypes === "all" ||
        (vendor.vendorTypes || []).includes(selectedVendorTypes);
      const tagMatch =
        selectedVendorTags.length === 0 ||
        selectedVendorTags.every((tag) => vendor.tags?.includes(tag));
      return searchTextMatch && typeMatch && tagMatch;
    });

    if (searchCenter) {
      const coordsOf = (m: Market): Coordinates | null =>
        m.location?.lat != null && m.location?.lng != null ? { lat: m.location.lat, lng: m.location.lng } : null;
      const marketsWithCoords = resultsMarkets.filter((m) => coordsOf(m));

      resultsMarkets = marketsWithCoords.map((m) => ({
        ...m,
        distance: getDistance(searchCenter, coordsOf(m)!),
      }));

      const marketCoordsMap = new Map(
        activeMarkets.filter((m) => coordsOf(m)).map((m) => [m.id, coordsOf(m)!])
      );

      resultsVendors = resultsVendors.map((v) => {
        const distances = (v.attendingMarkets || [])
          .map(({ marketId }) => marketCoordsMap.get(marketId))
          .filter(
            (coords): coords is Coordinates => coords !== undefined
          )
          .map((coords) => getDistance(searchCenter, coords));

        const nearestMarketDist =
          distances.length > 0 ? Math.min(...distances) : undefined;

        return { ...v, distance: nearestMarketDist };
      });

      const sortByDistance = <T extends { distance?: number }>(arr: T[]) => {
        return arr.sort((a, b) => {
          if (a.distance == null && b.distance == null) return 0;
          if (a.distance == null) return 1;
          if (b.distance == null) return -1;
          return a.distance - b.distance;
        });
      };

      resultsMarkets = sortByDistance(resultsMarkets);
      resultsVendors = sortByDistance(resultsVendors);
    }

    setFilteredMarkets(resultsMarkets);
    setFilteredVendors(resultsVendors);
  }, [
    searchTerm,
    activeMarkets,
    organizerById,
    activeVendors,
    selectedMarketCategory,
    selectedVendorTypes,
    selectedVendorTags,
    searchCenter,
  ]);

  useEffect(() => {
    performSearch();
  }, [performSearch]);

  // Back from a profile: return to where the visitor was (T118)
  useEffect(() => {
    if (!isLoading && (markets.length > 0 || vendors.length > 0)) applyScrollRestore();
  }, [isLoading, markets.length, vendors.length]);

  const showSearchResults =
    searchTerm.trim().length > 0 ||
    (locationTerm.trim().length > 0 &&
        locationTerm !== "Current Location") ||
    selectedMarketCategory !== "all" ||
    selectedVendorTypes !== "all" ||
    selectedVendorTags.length > 0;

  const randomNoResults =
    noResultsMessages[Math.floor(Math.random() * noResultsMessages.length)];

  const scrollToResults = () => {
    const el = document.getElementById("results");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const resultCount = filteredMarkets.length + filteredVendors.length;

  // Search button / phone keyboard "Search" key: close the keyboard and jump
  // to the results
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
    scrollToResults();
  };

  const clearAllFilters = () => {
    setSearchTerm("");
    setSelectedMarketCategory("all");
    setSelectedVendorTypes("all");
    setSelectedVendorTags([]);
  };

  return (
    <main>
      {/* Hero section */}
      <div id="pagetop-header" className={`relative bg-brand-light-blue text-white px-4 text-center transition-all ${showSearchResults ? "py-6 md:py-16" : "py-16"}`}>
        <div className="relative z-10 max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center gap-8 lg:gap-12">
        <div className="flex-1 min-w-0">
          <h1 className="text-4xl md:text-5xl font-extrabold mb-4 font-serif">
            Your Guide to Island Markets
          </h1>
          <p className={`max-w-2xl mx-auto mb-8 text-lg text-white ${showSearchResults ? "hidden md:block" : ""}`}>
            Find all things handmade, homemade, and locally grown or created on Vancouver
            Island.
          </p>

          {/* Search inputs */}
          <div className="max-w-3xl mx-auto">
            <form
              role="search"
              aria-label="Search markets and vendors"
              onSubmit={handleSearchSubmit}
              className="grid grid-cols-1 md:grid-cols-6 gap-2 bg-white/20 p-2 rounded-3xl md:rounded-full"
            >
              <div className="relative md:col-span-3">
                <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                <input
                  type="search"
                  enterKeyHint="search"
                  aria-label="What are you looking for?"
                  placeholder="Search for sourdough, pottery, etc..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full p-3 pl-12 rounded-full text-gray-900 focus:outline-none focus:ring-4 focus:ring-white/70 border-0"
                />
              </div>
              <div className="relative md:col-span-2">
                <MapPinIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                <input
                  type="search"
                  enterKeyHint="search"
                  aria-label="City or postal code"
                  placeholder="City or postal code"
                  value={locationTerm}
                  onChange={handleLocationTermChange}
                  className="w-full p-3 pl-12 rounded-full text-gray-900 focus:outline-none focus:ring-4 focus:ring-white/70 border-0"
                />
              </div>
              <button
                type="submit"
                className="md:col-span-1 bg-white text-brand-gold font-semibold rounded-full py-3 px-5 hover:bg-brand-cream focus:outline-none focus:ring-4 focus:ring-white/60 transition-colors"
              >
                Search
              </button>
            </form>
            {showSearchResults && (
              <p className="mt-3 text-base" aria-live="polite">
                <button
                  type="button"
                  onClick={scrollToResults}
                  className="text-white font-semibold underline underline-offset-4 hover:no-underline"
                >
                  {resultCount === 0
                    ? "No matches yet — try another word"
                    : `${resultCount} ${resultCount === 1 ? "match" : "matches"} · See results ↓`}
                </button>
              </p>
            )}
            <div className="flex items-center justify-center mt-3 text-sm text-white">
              {locationStatus === "Use my location" ? (
                <button
                  type="button"
                  onClick={handleRequestLocation}
                  className="flex items-center gap-1.5 text-white hover:no-underline underline underline-offset-2 transition-colors"
                >
                  <MapPinIcon className="w-4 h-4" />
                  Use my location
                </button>
              ) : locationStatus === "Using current location" ? (
                <>
                  <span>Using current location</span>
                  <button
                    type="button"
                    onClick={handleResetLocation}
                    className="ml-2 text-xs underline hover:no-underline"
                  >
                    change
                  </button>
                </>
              ) : (
                <span>{locationStatus}</span>
              )}
            </div>
          </div>

          {/* Slim filter bar */}
          <div className="max-w-3xl mx-auto mt-4">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <FilterSelect
                value={selectedMarketCategory}
                onChange={(val) => setSelectedMarketCategory(val as MarketCategory | "all")}
                placeholder="Market Type"
                options={Object.values(MarketCategories) as MarketCategory[]}
              />

              <FilterSelect
                value={selectedVendorTypes}
                onChange={(val) => setSelectedVendorTypes(val as VendorType | "all")}
                placeholder="Vendor Type"
                options={Object.values(VendorTypes) as VendorType[]}
              />

              {/* Sort select */}
              <div className="relative">
                <select
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as "match" | "distance")
                  }
                  className="appearance-none text-xs pl-3 pr-7 py-1.5 rounded-full border-0 bg-white/90 text-gray-800 hover:bg-white focus:outline-none focus:ring-2 focus:ring-white cursor-pointer transition-colors"
                >
                  <option value="match">Best Match</option>
                  <option value="distance" disabled={!searchCenter}>
                    Distance{!searchCenter ? " (needs location)" : ""}
                  </option>
                </select>
                <ChevronDownIcon className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-500" />
              </div>

              {/* More Filters button */}
              <button
                type="button"
                onClick={() => setMoreFiltersOpen((open) => !open)}
                className={`flex items-center gap-1.5 text-xs px-4 py-1.5 rounded-full font-medium transition-colors ${
                  moreFiltersOpen || activeTagCount > 0
                    ? "bg-white text-brand-gold"
                    : "bg-white/90 text-gray-800 hover:bg-white"
                }`}
              >
                <FilterIcon className="w-4 h-4" />
                More Filters
                {activeTagCount > 0 && (
                  <span className="bg-brand-gold text-white text-xs w-5 h-5 rounded-full flex items-center justify-center font-bold leading-none">
                    {activeTagCount}
                  </span>
                )}
              </button>

              {/* Clear all — only shown when filters are active */}
              {showSearchResults && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-full text-white hover:underline transition-colors"
                >
                  <XIcon className="w-3.5 h-3.5" />
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>
          {/* Next market dates, live (T122); hidden while search results are showing */}
          {!showSearchResults && <ComingUp markets={activeMarkets} currentUser={currentUser} />}
        </div>
      </div>

      {/* More Filters expanded panel */}
      {moreFiltersOpen && (
        <div className="bg-white border-b border-gray-200 shadow-sm">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <div className="flex flex-wrap gap-1.5">
              {SHOPPER_TAGS.map((tag) => {
                const isActive = selectedVendorTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleTagSelection(tag)}
                    className={`px-2 py-0.5 text-sm rounded transition-colors ${
                      isActive
                        ? "bg-brand-blue text-white font-semibold"
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            {activeTagCount > 0 && (
              <div className="mt-4 pt-4 border-t border-gray-100 flex items-center gap-3">
                <span className="text-sm text-gray-500">
                  {activeTagCount} tag{activeTagCount !== 1 ? "s" : ""} selected
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedVendorTags([])}
                  className="text-sm text-brand-blue hover:underline"
                >
                  Clear tags
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-12">
        {showSearchResults ? (
          <>
            <div id="results" className="scroll-mt-4" />
            <div className="flex flex-wrap items-baseline justify-between gap-3 mb-6">
              <h2 className="text-3xl font-sans font-semibold text-brand-blue">
                {resultCount} {resultCount === 1 ? "result" : "results"}
                {searchTerm.trim() && <> for &ldquo;{searchTerm.trim()}&rdquo;</>}
              </h2>
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-base text-brand-light-blue font-semibold underline underline-offset-4 hover:no-underline"
              >
                Clear search
              </button>
            </div>
            {filteredMarkets.length === 0 && filteredVendors.length === 0 ? (
              <div className="text-center text-gray-600 py-8">
                <p className="text-lg font-medium mb-2">{randomNoResults}</p>
                <p className="text-sm mb-4">
                  Try different keywords or check out a nearby market instead.
                </p>
                <button
                  onClick={clearAllFilters}
                  className="bg-brand-blue text-white px-4 py-2 rounded-full font-semibold hover:bg-brand-gold transition"
                >
                  Clear Filters
                </button>
              </div>
            ) : (
              <>
                {filteredMarkets.length > 0 && (
                  <section className="mb-12">
                    <h3 className="text-2xl font-sans font-semibold text-brand-blue mb-4">
                      Markets
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
                      {filteredMarkets.map((market) => (
                        <MarketCard
                          key={market.id}
                          market={market}
                          organizer={market.organizerId ? organizerById.get(market.organizerId) : undefined}
                          onSelect={openMarketFrom(filteredMarkets.map((m) => m.id), resultsLabel())}
                          distance={market.distance}
                        />
                      ))}
                    </div>
                  </section>
                )}
                {filteredVendors.length > 0 && (
                  <section>
                    <h3 className="text-2xl font-sans font-semibold text-brand-blue mb-4">
                      Vendors
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
                      {filteredVendors.map((vendor) => (
                        <VendorCard
                          key={vendor.id}
                          vendor={vendor}
                          onSelect={openVendorFrom(filteredVendors.map((v) => v.id), resultsLabel())}
                          distance={vendor.distance}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <section className="mb-10">
              <h2 className="text-3xl font-bold font-sans font-semibold text-brand-blue mb-4">
                What's New
              </h2>
              {/* Carousel */}
              {isLoading ? (
                <div className="flex gap-3 overflow-hidden">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="flex-shrink-0 w-36"><SkeletonCard /></div>
                  ))}
                </div>
              ) : (
              <div className="relative overflow-x-hidden">
                {/* Left arrow */}
                <button
                  type="button"
                  onClick={() => carouselRef.current?.scrollBy({ left: -CARD_STEP, behavior: 'smooth' })}
                  className="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 flex items-center justify-center rounded-full bg-brand-gold text-white shadow hover:bg-brand-gold/80 transition-colors"
                  aria-label="Previous"
                >
                  ‹
                </button>

                {/* Track */}
                <div
                  ref={carouselRef}
                  className="flex gap-3 overflow-x-auto scroll-smooth snap-x snap-mandatory pr-8 mx-9 [&::-webkit-scrollbar]:hidden [scrollbar-width:none]"
                >
                  {whatsNewItems.map((item) => {
                    const imageSrc = item.image;
                    // "Added 3 days ago" rather than a date (Kera, Dec 9): a plain
                    // date read like the market's own date.
                    const addedLabel = (() => {
                      const t = new Date(item.added).getTime();
                      if (!item.added || isNaN(t)) return null;
                      const days = Math.floor((Date.now() - t) / 86_400_000);
                      if (days < 1) return 'Added today';
                      if (days < 2) return 'Added yesterday';
                      if (days < 7) return `Added ${days} days ago`;
                      const weeks = Math.floor(days / 7);
                      if (days < 30) return `Added ${weeks} week${weeks > 1 ? 's' : ''} ago`;
                      const months = Math.floor(days / 30);
                      if (days < 365) return `Added ${months} month${months > 1 ? 's' : ''} ago`;
                      return 'Added over a year ago';
                    })();
                    return (
                      <div
                        key={`${item.type}-${item.id}`}
                        className="flex-shrink-0 w-36 snap-start bg-white rounded-lg shadow-md overflow-hidden cursor-pointer hover:shadow-lg transition-shadow"
                        onClick={() => {
                          const sameType = whatsNewItems.filter((w) => w.type === item.type).map((w) => w.id);
                          const open = item.type === "market" ? openMarketFrom : item.type === "organizer" ? openOrganizerFrom : openVendorFrom;
                          open(sameType, "Back to What's New")(item.id);
                        }}
                      >
                        {imageSrc
                          ? <img src={imageSrc} alt={item.name} className="w-full h-24 object-cover" />
                          : <div className="w-full h-24 bg-brand-cream flex items-center justify-center">
                              <span className="text-brand-blue/40 text-3xl font-serif">{item.name[0]}</span>
                            </div>
                        }
                        <div className="p-2">
                          <span className={`text-xs font-semibold uppercase tracking-wide ${item.type === "market" ? "text-brand-gold" : item.type === "organizer" ? "text-brand-violet" : "text-brand-light-blue"}`}>
                            {item.type === "market" ? "Market" : item.type === "organizer" ? "Organizer" : "Vendor"}
                          </span>
                          <p className="flex items-center gap-1 text-sm font-bold text-brand-blue leading-tight"><span className="truncate">{item.name}</span>{item.verified && <HandCheckedMark kind={item.type} size={15} />}</p>
                          {addedLabel && <p className="text-sm text-gray-500 mt-0.5">{addedLabel}</p>}                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Right arrow */}
                <button
                  type="button"
                  onClick={() => carouselRef.current?.scrollBy({ left: CARD_STEP, behavior: 'smooth' })}
                  className="absolute right-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 flex items-center justify-center rounded-full bg-brand-gold text-white shadow hover:bg-brand-gold/80 transition-colors"
                  aria-label="Next"
                >
                  ›
                </button>
              </div>
              )}
            </section>

            <section className="bg-white rounded-2xl p-6 mx-0 my-6">
              <h2 className="text-3xl font-bold font-sans font-semibold text-brand-blue mb-6">
                Featured Markets & Vendors
              </h2>
              {isLoading ? (
                <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
                  {Array.from({ length: FEATURED_COUNT }).map((_, i) => <SkeletonCard key={i} />)}
                </div>
              ) : (
              <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
                {featuredItems.map((item) =>
                  item.type === "organizer" ? (
                    <OrganizerCard
                      key={item.data.id}
                      organizer={item.data as Organizer}
                      onSelect={openOrganizerFrom(featuredItems.filter((f) => f.type === "organizer").map((f) => f.data.id), "Back to Featured")}
                    />
                  ) : (
                    <VendorCard
                      key={item.data.id}
                      vendor={item.data as Vendor}
                      onSelect={openVendorFrom(featuredItems.filter((f) => f.type !== "organizer").map((f) => f.data.id), "Back to Featured")}
                    />
                  )
                )}
              </div>
              )}
              <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
                <button
                  onClick={() => onViewAllMarkets()}
                  className="px-6 py-2.5 rounded-full border-2 border-brand-blue text-brand-blue font-semibold hover:bg-brand-blue hover:text-white transition-colors"
                >
                  View all markets →
                </button>
                <button
                  onClick={() => onViewAllVendors()}
                  className="px-6 py-2.5 rounded-full border-2 border-brand-blue text-brand-blue font-semibold hover:bg-brand-blue hover:text-white transition-colors"
                >
                  View all vendors →
                </button>
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
};

export default HomePage;
