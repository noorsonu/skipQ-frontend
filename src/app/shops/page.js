"use client";

import React, { useState, useEffect, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Search, MapPin, Ticket, Star, ArrowRight, Navigation, X,
  Store, ShieldCheck, Heart, Clock, Scissors, Activity, Utensils, Wrench, Pill, Stethoscope,
  ChevronRight, ChevronLeft, Sparkles, Building2, History
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { shopApi } from '@/lib/api';
import { getFavoriteShopSlugs, toggleFavoriteShopSlug } from '@/lib/favorites';
import { enforceCleanSlate } from '@/lib/storageSync';
import { INDIAN_STATES, getCurrentGpsPosition, reverseGeocode, searchLocations, lookupIndianPincode, fetchCityLocalities, isLocationFieldMatch, formatDistance } from '@/lib/location';

// Standard business categories with full aliases so home page & query params match perfectly
const CATEGORIES = [
  {
    id: 'salon',
    name: 'Salon & Barber',
    icon: Scissors,
    desc: 'Haircut, styling, grooming & spa',
    aliases: ['salon', 'barber', 'parlour', 'parlours'],
    keywords: ['salon', 'barber', 'parlour', 'hair', 'beauty', 'spa']
  },
  {
    id: 'pharmacy',
    name: 'Medical & Pharmacy',
    icon: Pill,
    desc: 'Medicines, chemist & health supplies',
    aliases: ['pharmacy', 'medical', 'chemist', 'medicine', 'health'],
    keywords: ['medical', 'pharmacy', 'chemist', 'drug', 'medicine']
  },
  {
    id: 'clinic',
    name: 'Doctor & Clinic',
    icon: Stethoscope,
    desc: 'Consultations, dental & checkups',
    aliases: ['clinic', 'doctor', 'dental', 'hospital'],
    keywords: ['doctor', 'clinic', 'consultation', 'dental', 'health']
  },
  {
    id: 'food',
    name: 'Food & Chaat Points',
    icon: Utensils,
    desc: 'Snacks, chaat, cafe & takeaways',
    aliases: ['food', 'chaat', 'restaurant', 'cafe', 'sweets'],
    keywords: ['food', 'chaat', 'sweets', 'restaurant', 'cafe', 'tea', 'bites']
  },
  {
    id: 'diagnostic',
    name: 'Diagnostic & Lab',
    icon: Activity,
    desc: 'Blood tests, pathology & scans',
    aliases: ['diagnostic', 'lab', 'pathology', 'scans'],
    keywords: ['diagnostic', 'lab', 'blood', 'pathology', 'scan', 'test']
  },
  {
    id: 'auto',
    name: 'Auto & Repair Service',
    icon: Wrench,
    desc: 'Bike & car service, puncture repair',
    aliases: ['auto', 'auto-repair', 'repair', 'garage', 'bike', 'car'],
    keywords: ['auto', 'repair', 'garage', 'mechanic', 'bike', 'car', 'puncture']
  },
  {
    id: 'retail',
    name: 'General Retail & Stores',
    icon: Store,
    desc: 'Kirana, apparel & essentials',
    aliases: ['retail', 'store', 'shop', 'kirana'],
    keywords: ['store', 'retail', 'grocery', 'market', 'shop', 'kirana']
  }
];

function findCategory(catParam) {
  if (!catParam) return null;
  const p = catParam.toLowerCase().trim();
  return CATEGORIES.find(c => c.id === p || (c.aliases && c.aliases.includes(p))) || null;
}

function getShopCategoryId(shop) {
  const catName = (shop?.categoryName || '').toLowerCase();
  const catSlug = (shop?.category || shop?.slug || '').toLowerCase();
  const name = (shop?.name || '').toLowerCase();

  for (const cat of CATEGORIES) {
    if (cat.keywords.some(kw => catName.includes(kw) || catSlug.includes(kw) || name.includes(kw))) {
      return cat.id;
    }
  }
  return 'retail';
}

function ShopsDirectoryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeCategory = searchParams.get('cat') || null;

  const [search, setSearch] = useState('');
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [favoriteSlugs, setFavoriteSlugs] = useState([]);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [historyCount, setHistoryCount] = useState(0);
  const [catPage, setCatPage] = useState(1);

  // Location & Real-Time Address Discovery State
  const [locationMode, setLocationMode] = useState('ALL'); // 'ALL' | 'GPS' | 'ADDRESS'
  const [activeCoords, setActiveCoords] = useState(null);
  const [radiusKm, setRadiusKm] = useState(10); // Default 10 km
  const [locationLabel, setLocationLabel] = useState('All Locations');
  const [detectingGps, setDetectingGps] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [addressPanelOpen, setAddressPanelOpen] = useState(false);
  const [addrState, setAddrState] = useState('');
  const [addrCity, setAddrCity] = useState('');
  const [addrPincode, setAddrPincode] = useState('');
  const [addrMohalla, setAddrMohalla] = useState('');
  const [addrLocalityOrPincode, setAddrLocalityOrPincode] = useState('');
  const [addrSuggestions, setAddrSuggestions] = useState([]);
  const [cityLocalities, setCityLocalities] = useState([]);
  const [searchingAddr, setSearchingAddr] = useState(false);
  const [pincodeLoading, setPincodeLoading] = useState(false);
  const [addrMismatchError, setAddrMismatchError] = useState('');
  const [resolvedPinInfo, setResolvedPinInfo] = useState(null);
  const editSourceRef = useRef(null);
  const cityManualRef = useRef(false);
  const cityLocalitiesRef = useRef([]);
  const resolvedPinRef = useRef('');

  useEffect(() => {
    setCatPage(1);
  }, [search]);

  useEffect(() => {
    enforceCleanSlate();
    setFavoriteSlugs(getFavoriteShopSlugs());
    const onFavUpdate = () => setFavoriteSlugs(getFavoriteShopSlugs());
    window.addEventListener('ak_favorites_updated', onFavUpdate);

    try {
      const raw = localStorage.getItem('ak_my_tokens');
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          setHistoryCount(arr.filter(t => ['COMPLETED', 'SERVED', 'CANCELLED', 'EXPIRED'].includes(t.status)).length);
        }
      }
    } catch (e) { }

    return () => window.removeEventListener('ak_favorites_updated', onFavUpdate);
  }, []);

  // Sync favorites state with URL query parameters
  useEffect(() => {
    const cat = searchParams.get('cat');
    const category = searchParams.get('category');
    if (category === 'favorites' || cat === 'favorites') {
      setShowFavoritesOnly(true);
    } else {
      setShowFavoritesOnly(false);
    }
  }, [searchParams]);

  // Auto-fill State, City & Mohalla list from 6-digit Pincode + validate mismatch only if City was manually typed
  useEffect(() => {
    if (!addressPanelOpen) return;
    if (editSourceRef.current === 'picked') return;
    const pinFromQuick = /^\d{6}$/.test(addrLocalityOrPincode.trim()) ? addrLocalityOrPincode.trim() : '';
    const pin = pinFromQuick || (addrPincode.length === 6 ? addrPincode : '');
    if (pin.length !== 6) {
      resolvedPinRef.current = '';
      setResolvedPinInfo(null);
      if (!addrLocalityOrPincode.trim() && editSourceRef.current === 'pincode') setAddrMismatchError('');
      return;
    }

    // Prevent re-resolving the same pincode when City/State/Localities update
    if (resolvedPinRef.current === pin && editSourceRef.current !== 'pincode' && !pinFromQuick) {
      return;
    }

    let cancelled = false;
    (async () => {
      setPincodeLoading(true);
      try {
        const info = await lookupIndianPincode(pin);
        if (cancelled) return;
        if (!info) {
          resolvedPinRef.current = '';
          setResolvedPinInfo(null);
          setAddrMismatchError(`Pincode ${pin} is invalid or not found. Please enter a valid 6-digit pincode.`);
          setAddrSuggestions([]);
          cityLocalitiesRef.current = [];
          setCityLocalities([]);
          return;
        }
        resolvedPinRef.current = info.pincode;
        setResolvedPinInfo(info);

        // Only flag mismatch when user manually typed City first and then entered a different Pincode
        if (!pinFromQuick && cityManualRef.current && addrCity.trim() && info.city && !isLocationFieldMatch(addrCity, info.city)) {
          setAddrMismatchError(`Pincode ${pin} belongs to ${info.city}, ${info.state} — it does not match "${addrCity.trim()}".`);
          setAddrSuggestions([]);
          return;
        }

        setAddrMismatchError('');
        cityManualRef.current = false;
        if (info.state) setAddrState(info.state);
        if (info.city) setAddrCity(info.city);
        if (addrPincode !== info.pincode) setAddrPincode(info.pincode);
        if (Array.isArray(info.postOffices) && info.postOffices.length > 0) {
          cityLocalitiesRef.current = info.postOffices;
          setCityLocalities(info.postOffices);
        }
        if (info.coords) {
          const pinSuggestions = (info.localities || []).slice(0, 6).map((locName, idx) => ({
            id: `pin-${info.pincode}-${idx}`,
            displayName: `${locName}, ${info.city}, ${info.state} ${info.pincode}`,
            lat: info.coords.lat,
            lng: info.coords.lng,
            state: info.state,
            city: info.city,
            pincode: info.pincode,
            locality: locName
          }));
          if (pinSuggestions.length > 0) setAddrSuggestions(pinSuggestions);
        }
      } finally {
        if (!cancelled) setPincodeLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [addrPincode, addrLocalityOrPincode, addressPanelOpen]);

  // Auto-fill State & load Mohallas/Localities automatically whenever City is typed
  useEffect(() => {
    if (!addressPanelOpen) return;
    if (editSourceRef.current === 'picked' || editSourceRef.current === 'pincode') return;
    const cityTrim = addrCity.trim();
    if (cityTrim.length < 2) {
      if (addrPincode.length !== 6) {
        cityLocalitiesRef.current = [];
        setCityLocalities([]);
      }
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        if (addrPincode.length !== 6) {
          const res = await searchLocations({ city: cityTrim, state: addrState.trim() });
          if (!cancelled && res.length > 0 && res[0].state && editSourceRef.current === 'city') {
            setAddrState(res[0].state);
          }
          const locs = await fetchCityLocalities(cityTrim, res[0]?.state || addrState);
          if (!cancelled && locs.length > 0) {
            cityLocalitiesRef.current = locs;
            setCityLocalities(locs);
          }
        }
      } catch (e) { }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [addrCity, addrPincode, addressPanelOpen]);

  // Real-time Quick Search (always searches fresh globally, clears old city suggestions, and auto-fills City/State/Pincode/Mohalla)
  useEffect(() => {
    if (!addressPanelOpen) return;
    const quickTrim = addrLocalityOrPincode.trim();
    if (!quickTrim) return;
    if (/^\d{6}$/.test(quickTrim)) return; // Handled by Pincode effect above

    setAddrSuggestions([]);
    setAddrMismatchError('');
    setLocationError('');

    if (quickTrim.length < 2) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingAddr(true);
      try {
        const results = await searchLocations({ query: quickTrim });
        if (cancelled) return;
        setAddrSuggestions(results);
        if (results.length > 0) {
          const top = results[0];
          cityManualRef.current = false;
          if (top.city) setAddrCity(top.city);
          if (top.state) setAddrState(top.state);
          if (top.pincode) setAddrPincode(top.pincode);
          if (top.locality) setAddrMohalla(top.locality);
        }
      } catch (e) {
      } finally {
        if (!cancelled) setSearchingAddr(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [addrLocalityOrPincode, addressPanelOpen]);

  // Real-time debounced geocoding, State->City scoped search & Mohalla validation (when Quick Search is empty)
  useEffect(() => {
    if (!addressPanelOpen) return;
    if (editSourceRef.current === 'picked' || editSourceRef.current === 'pincode' || editSourceRef.current === 'quick') return;
    if (addrLocalityOrPincode.trim()) return;
    const mohallaTrim = addrMohalla.trim();
    const cityTrim = addrCity.trim();
    const stateTrim = addrState.trim();
    const pinTrim = addrPincode.trim();
    const hasInput = stateTrim || cityTrim || pinTrim || mohallaTrim;
    if (!hasInput) {
      setAddrSuggestions([]);
      return;
    }

    // If a Pincode-City mismatch is already active, don't overwrite it with structured search
    if (cityManualRef.current && resolvedPinInfo && cityTrim && resolvedPinInfo.city && !isLocationFieldMatch(cityTrim, resolvedPinInfo.city)) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingAddr(true);
      try {
        // Scoped Search Priority:
        // Scoped Search Priority with Smart Fallback:
        // 1. If City is filled -> search inside that City (+ State)
        // 2. Else if State is filled -> search inside that State
        // 3. Else -> search all India & auto-fill City/State/Pincode
        // 2. If not found in that City (e.g. user typed "Deoria" while "Lucknow" was filled) -> fallback to State, then All India
        let results = [];
        if (editSourceRef.current === 'mohalla' && mohallaTrim.length >= 2) {
          if (cityTrim) {
            results = await searchLocations({ query: mohallaTrim, city: cityTrim, state: stateTrim });
          } else if (stateTrim) {
          }
          if (results.length === 0 && stateTrim && (!cityManualRef.current || !cityTrim)) {
            results = await searchLocations({ query: mohallaTrim, state: stateTrim });
          } else {
          }
          if (results.length === 0 && !cityManualRef.current) {
            results = await searchLocations({ query: mohallaTrim });
          }
        } else {
          results = await searchLocations({
            query: mohallaTrim,
            state: stateTrim,
            city: cityTrim,
            pincode: pinTrim
          });
        }
        if (cancelled) return;

        if (editSourceRef.current === 'mohalla' && mohallaTrim.length >= 2) {
          const inLocalities = cityLocalitiesRef.current.some((item) =>
            item.locality.toLowerCase().includes(mohallaTrim.toLowerCase())
          );

          if (results.length > 0) {
            const top = results[0];
            if (cityManualRef.current && cityTrim && top.city && !isLocationFieldMatch(cityTrim, top.city)) {
              setAddrMismatchError(`Mohalla "${mohallaTrim}" was not found in ${cityTrim}. It matched ${top.city}, ${top.state}.`);
              setAddrSuggestions([]);
              return;
            }
            if (!cityTrim && stateTrim && top.state && !isLocationFieldMatch(stateTrim, top.state)) {
              setAddrMismatchError(`Mohalla "${mohallaTrim}" was not found in ${stateTrim}.`);
              setAddrSuggestions([]);
              return;
            }
            setAddrMismatchError('');
            const cityChanged = top.city && (!cityTrim || !isLocationFieldMatch(cityTrim, top.city));
            if (cityChanged) {
              cityManualRef.current = false;
              setAddrCity(top.city);
              if (top.state) setAddrState(top.state);
              resolvedPinRef.current = top.pincode || '';
              setAddrPincode(top.pincode || '');
              cityLocalitiesRef.current = [];
              setCityLocalities([]);
            } else {
              if (top.city && !cityTrim) setAddrCity(top.city);
              if (top.state && (!stateTrim || !isLocationFieldMatch(stateTrim, top.state))) setAddrState(top.state);
              if (top.pincode && (!pinTrim || pinTrim !== top.pincode)) {
                resolvedPinRef.current = top.pincode;
                setAddrPincode(top.pincode);
              }
            }
            setAddrSuggestions(results);
          } else if (inLocalities) {
              setAddrMismatchError('');
            } else if (mohallaTrim.length >= 3) {
              setAddrMismatchError(
                cityTrim || stateTrim || pinTrim
                  ? `Mohalla / Colony "${mohallaTrim}" was not found in ${cityTrim || stateTrim || pinTrim}. Please enter a valid area.`
                  : `Mohalla / Colony "${mohallaTrim}" was not found. Please check the name or choose a City / Pincode.`
              );
              setAddrSuggestions([]);
            }
            return;
          }

          if (results.length > 0) {
            setAddrMismatchError('');
            setAddrSuggestions(results);
          }
        } catch (e) {
        } finally {
          if (!cancelled) setSearchingAddr(false);
        }
      }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [addrState, addrCity, addrPincode, addrMohalla, addrLocalityOrPincode, addressPanelOpen]);

  const handleApplyDirectAddress = async () => {
    if (addrMismatchError) return;
    setLocationError('');
    const quickTrim = addrLocalityOrPincode.trim();
    const mohallaTrim = addrMohalla.trim();

    if (!searchingAddr && addrSuggestions.length > 0) {
      handleSelectAddressLocation(addrSuggestions[0], true);
      return;
    }

    setSearchingAddr(true);
    try {
      let results = [];
      if (quickTrim) {
        if (/^\d{6}$/.test(quickTrim)) {
          const info = await lookupIndianPincode(quickTrim);
          if (info?.coords) {
            results = [{
              id: `pin-${info.pincode}-direct`,
              displayName: `${info.localities?.[0] || info.city}, ${info.city}, ${info.state} ${info.pincode}`,
              lat: info.coords.lat,
              lng: info.coords.lng,
              state: info.state,
              city: info.city,
              pincode: info.pincode,
              locality: info.localities?.[0] || ''
            }];
          }
        } else {
          results = await searchLocations({ query: quickTrim });
        }
      }

      if (results.length === 0) {
        results = await searchLocations({
          query: mohallaTrim,
          state: addrState.trim(),
          city: addrCity.trim(),
          pincode: addrPincode.trim()
        });
      }

      // If user explicitly entered a Mohalla, verify it exists (either in Maps results or India Post localities)
      if (results.length === 0 && mohallaTrim) {
        const inLocalities = cityLocalities.some((item) =>
          item.locality.toLowerCase().includes(mohallaTrim.toLowerCase())
        );
        if (!inLocalities) {
          setAddrMismatchError(
            addrCity.trim() || addrPincode.trim()
              ? `Mohalla / Colony "${mohallaTrim}" was not found in ${addrCity.trim() || addrPincode.trim()}. Please enter a valid area.`
              : `Mohalla / Colony "${mohallaTrim}" was not found.`
          );
          return;
        }
      }

      // Fallback only when no unverified mohalla was typed (or when verified in India Post localities)
      if (results.length === 0 && (addrCity.trim() || addrPincode.trim())) {
        const cityResults = await searchLocations({
          state: addrState.trim(),
          city: addrCity.trim(),
          pincode: addrPincode.trim()
        });
        if (cityResults.length > 0) {
          results = [{
            ...cityResults[0],
            locality: mohallaTrim || cityResults[0].locality
          }];
        } else if (resolvedPinInfo?.coords) {
          results = [{
            id: `pin-${resolvedPinInfo.pincode}-fallback`,
            displayName: `${mohallaTrim || resolvedPinInfo.city}, ${resolvedPinInfo.city}, ${resolvedPinInfo.state}`,
            lat: resolvedPinInfo.coords.lat,
            lng: resolvedPinInfo.coords.lng,
            state: resolvedPinInfo.state,
            city: resolvedPinInfo.city,
            pincode: resolvedPinInfo.pincode,
            locality: mohallaTrim || resolvedPinInfo.localities?.[0] || ''
          }];
        }
      }

      if (results.length > 0) {
        handleSelectAddressLocation(results[0], true);
      } else {
        setLocationError('No matching location found. Try entering a valid city, mohalla, or 6-digit pincode.');
      }
    } finally {
      setSearchingAddr(false);
    }
  };

  const handleUseCurrentGps = async () => {
    setDetectingGps(true);
    setLocationError('');
    try {
      const coords = await getCurrentGpsPosition();
      setActiveCoords(coords);
      setLocationMode('GPS');
      setRadiusKm(10);
      setAddressPanelOpen(false);
      setLocationLabel('Near You (GPS)');
      try {
        const rev = await reverseGeocode(coords.lat, coords.lng);
        const shortLoc = [rev.locality, rev.city].filter(Boolean).join(', ');
        if (shortLoc) setLocationLabel(shortLoc);
      } catch (e) { }
    } catch (err) {
      setLocationError(err?.message || 'Unable to detect GPS location.');
    } finally {
      setDetectingGps(false);
    }
  };

  const handleSelectAddressLocation = (loc, closePanel = false) => {
    if (!loc) return;
    editSourceRef.current = 'picked';
    cityManualRef.current = false;
    setActiveCoords({ lat: loc.lat, lng: loc.lng });
    setLocationMode('ADDRESS');
    setRadiusKm(10);
    if (loc.city) setAddrCity(loc.city);
    if (loc.state) setAddrState(loc.state);
    if (loc.pincode) setAddrPincode(loc.pincode);
    if (loc.locality) setAddrMohalla(loc.locality);
    setAddrSuggestions([]);
    setAddrMismatchError('');
    const chosenLocality = loc.locality || addrMohalla.trim();
    const label = [chosenLocality, loc.city, loc.pincode || loc.state].filter(Boolean).slice(0, 3).join(', ') || loc.displayName;
    setLocationLabel(label);
    setLocationError('');
    if (closePanel) setAddressPanelOpen(false);
  };

  const handleResetLocation = () => {
    setLocationMode('ALL');
    setActiveCoords(null);
    setLocationLabel('All Locations');
    setLocationError('');
  };

  useEffect(() => {
    const fetchShops = async () => {
      setLoading(true);
      let loadedShops = [];

      try {
        const params = activeCoords
          ? {
            lat: activeCoords.lat,
            lng: activeCoords.lng,
            ...(radiusKm > 0 ? { radiusKm } : {}),
            sortBy: 'DISTANCE'
          }
          : { lat: 26.8861, lng: 80.9951 };

        const res = await shopApi.getShops(params);
        if (res?.data?.data && Array.isArray(res.data.data)) {
          const DUMMY_SLUGS = [
            'royal-barber-indira-nagar', 'gupta-medical-indira-nagar', 'suresh-sweets-590',
            'city-style-salon', 'dr-verma-clinic', 'speedy-auto-bike-care',
            'apollo-pharmacy-lucknow', 'royal-hair-studio', 'shukla-chaat-bhandar'
          ];
          loadedShops = res.data.data.filter(s => {
            const slug = (s.slug || '').toLowerCase();
            const name = (s.name || '').toLowerCase();
            return (
              !DUMMY_SLUGS.includes(slug) &&
              !slug.includes('royal-barber') &&
              !slug.includes('gupta-medical') &&
              !name.includes('royal barber') &&
              !name.includes('gupta medical')
            );
          });

          if (activeCoords) {
            loadedShops.sort((a, b) => (Number(a.distanceKm) || 9999) - (Number(b.distanceKm) || 9999));
          } else {
            // Sort shops with highest ratings on top when browsing all locations
            loadedShops.sort((a, b) => {
              const rA = Number(a.rating || a.averageRating) || 0;
              const rB = Number(b.rating || b.averageRating) || 0;
              return rB - rA;
            });
          }
        }
      } catch (err) {
        console.warn('API shops fetch error:', err);
      }

      setShops(loadedShops);
      setLoading(false);
    };

    fetchShops();
  }, [activeCoords, radiusKm]);

  // Scroll restoration if returning from shop detail to category
  useEffect(() => {
    if (typeof window !== 'undefined' && activeCategory) {
      const lastShop = sessionStorage.getItem('ak_shops_last_shop');
      if (lastShop) {
        setTimeout(() => {
          const el = document.getElementById(`shop-card-${lastShop}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 150);
      }
    }
  }, [activeCategory, shops]);

  const handleToggleFav = (slug, e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleFavoriteShopSlug(slug);
    setFavoriteSlugs(getFavoriteShopSlugs());
  };

  const handleSelectCategory = (catId) => {
    // Pushes category state into browser history so phone back button returns 1 step back to All Categories
    router.push(`/shops?cat=${catId}`, { scroll: false });
  };

  // Group shops by category
  const shopsByCategory = {};
  CATEGORIES.forEach(c => {
    shopsByCategory[c.id] = [];
  });

  const query = search.toLowerCase().trim();

  shops.forEach(shop => {
    const sName = (shop.name || '').toLowerCase();
    const sCat = (shop.category || '').toLowerCase();
    const sAddr = (shop.address || '').toLowerCase();
    const matchesSearch = !query || sName.includes(query) || sCat.includes(query) || sAddr.includes(query);

    if (!matchesSearch) return;
    if (showFavoritesOnly && !favoriteSlugs.includes(shop.slug)) return;

    const catId = getShopCategoryId(shop);
    if (!shopsByCategory[catId]) shopsByCategory[catId] = [];
    shopsByCategory[catId].push(shop);
  });

  // Current category details if activeCategory is selected and not in favorites mode
  const currentCatObj = showFavoritesOnly ? null : findCategory(activeCategory);
  const currentCategoryShops = currentCatObj ? (shopsByCategory[currentCatObj.id] || []) : [];
  const favoriteShops = shops.filter(s => favoriteSlugs.includes(s.slug));

  // Pagination for Categories: 5 on Mobile, 12 on Laptop / Desktop
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const handleResize = () => {
      setIsDesktop(typeof window !== 'undefined' && window.innerWidth >= 1024);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const CATS_PER_PAGE = isDesktop ? 12 : 5;
  const filteredCategories = CATEGORIES.filter(cat => {
    if (!query) return true;
    return (
      cat.name.toLowerCase().includes(query) ||
      (cat.keywords && cat.keywords.some(k => k.includes(query))) ||
      (cat.desc && cat.desc.toLowerCase().includes(query))
    );
  });
  const totalCatPages = Math.ceil(filteredCategories.length / CATS_PER_PAGE) || 1;
  const currentCatPage = Math.min(catPage, totalCatPages);
  const paginatedCategories = filteredCategories.slice(
    (currentCatPage - 1) * CATS_PER_PAGE,
    currentCatPage * CATS_PER_PAGE
  );

  return (
    <div className="min-h-screen py-8 sm:py-12 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-5">
      {/* ============================================================== */}
      {/* LOCATION & REAL-TIME DISCOVERY BAR (10km GPS + ADDRESS SEARCH) */}
      {/* ============================================================== */}
      <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#DCE9E3] shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${locationMode !== 'ALL'
              ? 'bg-[#176B65] text-white border-[#176B65]'
              : 'bg-[#DCE9E3]/70 text-[#176B65] border-[#176B65]/20'
              }`}>
              <MapPin className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  {locationMode === 'GPS' ? 'Live GPS Active' : locationMode === 'ADDRESS' ? 'Selected Area' : 'Location'}
                </span>
                {locationMode !== 'ALL' && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Within {radiusKm > 0 ? `${radiusKm} km` : 'All'}
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm font-black text-[#283B3D] truncate">
                {locationLabel}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleUseCurrentGps}
              disabled={detectingGps}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${locationMode === 'GPS'
                ? 'bg-[#176B65] text-white shadow-xs'
                : 'bg-[#DCE9E3]/70 hover:bg-[#DCE9E3] text-[#176B65] border border-[#176B65]/20'
                }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{detectingGps ? 'Detecting GPS...' : 'Use Current GPS (10 km)'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAddressPanelOpen(prev => !prev)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all border ${addressPanelOpen || locationMode === 'ADDRESS'
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-[#F8FAF9] hover:bg-[#DCE9E3]/40 border-[#DCE9E3] text-[#283B3D]'
                }`}
            >
              <Search className="w-3.5 h-3.5 text-[#176B65]" />
              <span>Search by Address</span>
            </button>

            {locationMode !== 'ALL' && (
              <>
                <select
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(Number(e.target.value))}
                  className="bg-[#F8FAF9] border border-[#DCE9E3] rounded-xl px-2.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65] cursor-pointer"
                  title="Distance Range"
                >
                  <option value={5}>5 km</option>
                  <option value={10}>10 km (Default)</option>
                  <option value={25}>25 km</option>
                  <option value={0}>All Distances</option>
                </select>
                <button
                  type="button"
                  onClick={handleResetLocation}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                  title="Clear Location Filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {locationError && (
          <p className="text-xs font-bold text-rose-600">{locationError}</p>
        )}

        {/* Real-Time Address Search Panel: Direct Search + Pincode + Mohalla/Gali + City + State */}
        {addressPanelOpen && (
          <div className="pt-3 border-t border-[#DCE9E3] space-y-3">
            {/* Direct Quick Search Bar */}
            {/* Header for Address Details + 1-Tap Clear All */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Enter Address Details
              </span>
              {(addrState || addrCity || addrPincode || addrMohalla || addrLocalityOrPincode) && (
                <button
                  type="button"
                  onClick={() => {
                    editSourceRef.current = null;
                    cityManualRef.current = false;
                    setAddrLocalityOrPincode('');
                    setAddrPincode('');
                    setAddrMohalla('');
                    setAddrCity('');
                    setAddrState('');
                    setCityLocalities([]);
                    setAddrSuggestions([]);
                    setAddrMismatchError('');
                    setResolvedPinInfo(null);
                  }}
                  className="text-[10px] font-black text-rose-600 hover:text-rose-700 cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>

            {/* Single-Column Address Box: Pincode, Mohalla / Gali No., City, State */}
            <div className="grid grid-cols-1 gap-2.5 bg-[#F8FAF9]/60 border border-[#DCE9E3] rounded-2xl p-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Pincode {pincodeLoading && <span className="text-[#176B65]">(Resolving...)</span>}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="e.g. 274001"
                  value={addrPincode}
                  onChange={(e) => {
                    editSourceRef.current = 'pincode';
                    setAddrLocalityOrPincode('');
                    setAddrMismatchError('');
                    const nextPin = e.target.value.replace(/\D/g, '').slice(0, 6);
                    if (!cityManualRef.current) {
                      setAddrCity('');
                      setAddrState('');
                      setAddrMohalla('');
                      setCityLocalities([]);
                      setAddrSuggestions([]);
                    }
                    setAddrPincode(nextPin);
                  }}
                  className="w-full bg-[#F8FAF9] border border-[#DCE9E3] rounded-xl px-2.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                />
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="e.g. 274001"
                    value={addrPincode}
                    onChange={(e) => {
                      editSourceRef.current = 'pincode';
                      setAddrLocalityOrPincode('');
                      setAddrMismatchError('');
                      const nextPin = e.target.value.replace(/\D/g, '').slice(0, 6);
                      if (!cityManualRef.current) {
                        setAddrCity('');
                        setAddrState('');
                        setAddrMohalla('');
                        cityLocalitiesRef.current = [];
                        setCityLocalities([]);
                        setAddrSuggestions([]);
                      }
                      setAddrPincode(nextPin);
                    }}
                    className="w-full bg-[#F8FAF9] border border-[#DCE9E3] rounded-xl pl-2.5 pr-7 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                  />
                  {addrPincode && (
                    <button
                      type="button"
                      onClick={() => {
                        editSourceRef.current = 'pincode';
                        resolvedPinRef.current = '';
                        setResolvedPinInfo(null);
                        setAddrMismatchError('');
                        setAddrPincode('');
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Clear pincode"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  Mohalla / Gali No.
                </label>
                <input
                  type="text"
                  placeholder="e.g. Raghav Nagar"
                  value={addrMohalla}
                  onChange={(e) => {
                    editSourceRef.current = 'mohalla';
                    setAddrLocalityOrPincode('');
                    setAddrMismatchError('');
                    setAddrMohalla(e.target.value);
                  }}
                  className="w-full bg-[#F8FAF9] border border-[#DCE9E3] rounded-xl px-2.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                />
                <div className="relative">
                  <input
                    type="text"
                    placeholder="e.g. Raghav Nagar"
                    value={addrMohalla}
                    onChange={(e) => {
                      editSourceRef.current = 'mohalla';
                      setAddrLocalityOrPincode('');
                      setAddrMismatchError('');
                      setAddrMohalla(e.target.value);
                    }}
                    className="w-full bg-[#F8FAF9] border border-[#DCE9E3] rounded-xl pl-2.5 pr-7 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                  />
                  {addrMohalla && (
                    <button
                      type="button"
                      onClick={() => {
                        editSourceRef.current = 'mohalla';
                        setAddrMismatchError('');
                        setAddrMohalla('');
                        setAddrSuggestions([]);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Clear mohalla"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">City</label>
                <input
                  type="text"
                  placeholder="e.g. Deoria"
                  value={addrCity}
                  onChange={(e) => {
                    editSourceRef.current = 'city';
                    cityManualRef.current = true;
                    setAddrLocalityOrPincode('');
                    setAddrPincode('');
                    setAddrMohalla('');
                    setAddrMismatchError('');
                    setResolvedPinInfo(null);
                    setAddrSuggestions([]);
                    setAddrCity(e.target.value);
                  }}
                  className="w-full bg-[#F8FAF9] border border-[#DCE9E3] rounded-xl px-2.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                />
                <div className="relative">
                  <input
                    type="text"
                    placeholder="e.g. Deoria"
                    value={addrCity}
                    onChange={(e) => {
                      editSourceRef.current = 'city';
                      cityManualRef.current = true;
                      resolvedPinRef.current = '';
                      setAddrLocalityOrPincode('');
                      setAddrPincode('');
                      setAddrMohalla('');
                      setAddrMismatchError('');
                      setResolvedPinInfo(null);
                      setAddrSuggestions([]);
                      setAddrCity(e.target.value);
                    }}
                    className="w-full bg-[#F8FAF9] border border-[#DCE9E3] rounded-xl pl-2.5 pr-7 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                  />
                  {addrCity && (
                    <button
                      type="button"
                      onClick={() => {
                        editSourceRef.current = 'city';
                        cityManualRef.current = false;
                        resolvedPinRef.current = '';
                        setAddrCity('');
                        setAddrPincode('');
                        setAddrMohalla('');
                        cityLocalitiesRef.current = [];
                        setCityLocalities([]);
                        setAddrSuggestions([]);
                        setAddrMismatchError('');
                        setResolvedPinInfo(null);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Clear city"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">State</label>
                <input
                  type="text"
                  list="skipq-customer-states"
                  placeholder="e.g. Delhi"
                  value={addrState}
                  onChange={(e) => {
                    editSourceRef.current = 'state';
                    cityManualRef.current = false;
                    setAddrLocalityOrPincode('');
                    setAddrPincode('');
                    setAddrCity('');
                    setAddrMohalla('');
                    setCityLocalities([]);
                    setAddrSuggestions([]);
                    setAddrMismatchError('');
                    setResolvedPinInfo(null);
                    setAddrState(e.target.value);
                  }}
                  className="w-full bg-[#F8FAF9] border border-[#DCE9E3] rounded-xl px-2.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                />
                <div className="relative">
                  <input
                    type="text"
                    list="skipq-customer-states"
                    placeholder="e.g. Delhi"
                    value={addrState}
                    onChange={(e) => {
                      editSourceRef.current = 'state';
                      cityManualRef.current = false;
                      resolvedPinRef.current = '';
                      setAddrLocalityOrPincode('');
                      setAddrPincode('');
                      setAddrCity('');
                      setAddrMohalla('');
                      cityLocalitiesRef.current = [];
                      setCityLocalities([]);
                      setAddrSuggestions([]);
                      setAddrMismatchError('');
                      setResolvedPinInfo(null);
                      setAddrState(e.target.value);
                    }}
                    className="w-full bg-[#F8FAF9] border border-[#DCE9E3] rounded-xl pl-2.5 pr-7 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                  />
                  {addrState && (
                    <button
                      type="button"
                      onClick={() => {
                        editSourceRef.current = 'state';
                        cityManualRef.current = false;
                        resolvedPinRef.current = '';
                        setAddrState('');
                        setAddrCity('');
                        setAddrPincode('');
                        setAddrMohalla('');
                        cityLocalitiesRef.current = [];
                        setCityLocalities([]);
                        setAddrSuggestions([]);
                        setAddrMismatchError('');
                        setResolvedPinInfo(null);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="Clear state"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <datalist id="skipq-customer-states">
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st} />
                  ))}
                </datalist>
              </div>
            </div>

            {/* Mohalla / Area Quick-Select Chips for the entered City or Pincode */}
            {!addrMismatchError && cityLocalities.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Popular Areas {addrCity ? `in ${addrCity}` : ''}:
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                  {cityLocalities
                    .filter((item) => !addrMohalla.trim() || item.locality.toLowerCase().includes(addrMohalla.trim().toLowerCase()))
                    .slice(0, 12)
                    .map((item, idx) => {
                      const isActive = addrMohalla.trim().toLowerCase() === item.locality.toLowerCase();
                      return (
                        <button
                          key={`${item.locality}-${item.pincode}-${idx}`}
                          type="button"
                          onClick={() => {
                            setAddrLocalityOrPincode('');
                            setAddrMismatchError('');
                            setAddrMohalla(item.locality);
                            if (item.pincode) setAddrPincode(item.pincode);
                            if (item.city) setAddrCity(item.city);
                            if (item.state) setAddrState(item.state);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${isActive
                              ? 'bg-[#176B65] text-white border-[#176B65]'
                              : 'bg-[#F8FAF9] hover:bg-[#DCE9E3]/60 text-[#283B3D] border-[#DCE9E3]'
                            }`}
                        >
                          {item.locality}{item.pincode ? ` (${item.pincode})` : ''}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Pincode / Mohalla Mismatch Error + 1-Tap Fix */}
            {addrMismatchError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-rose-700">⚠️ {addrMismatchError}</span>
                {resolvedPinInfo && (
                  <button
                    type="button"
                    onClick={() => {
                      setAddrCity(resolvedPinInfo.city);
                      setAddrState(resolvedPinInfo.state);
                      setAddrMismatchError('');
                    }}
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black cursor-pointer shrink-0"
                  >
                    Use {resolvedPinInfo.city}, {resolvedPinInfo.state}
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleApplyDirectAddress}
              disabled={searchingAddr || !!addrMismatchError || (!addrState.trim() && !addrCity.trim() && !addrPincode.trim() && !addrMohalla.trim())}
              className="w-full py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] disabled:opacity-40 text-white text-xs font-black cursor-pointer transition-all"
            >
              {searchingAddr ? 'Searching...' : 'Find Shops'}
            </button>

            {/* Matching Locations List for Structured Fields (when Quick Search is empty) */}
            {!addrLocalityOrPincode.trim() && (
              searchingAddr || pincodeLoading ? (
                <p className="text-[11px] font-bold text-[#176B65]">Searching matching areas...</p>
              ) : !addrMismatchError && addrSuggestions.length > 0 ? (
                <div className="space-y-1.5">
                  <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Tap to Confirm Area (10 km range):
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {addrSuggestions.map((loc) => (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() => handleSelectAddressLocation(loc)}
                        className="p-2.5 rounded-xl bg-[#F8FAF9] hover:bg-[#DCE9E3]/60 border border-[#DCE9E3] hover:border-[#176B65] text-left transition-all cursor-pointer flex items-center justify-between gap-2"
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <MapPin className="w-3.5 h-3.5 text-[#176B65] mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-[#283B3D] block truncate">
                              {[loc.locality, loc.city, loc.pincode].filter(Boolean).join(', ') || loc.displayName}
                            </span>
                            <span className="text-[10px] text-slate-500 block truncate">
                              {loc.displayName}
                            </span>
                          </div>
                        </div>
                        <span className="text-[10px] font-black text-[#176B65] shrink-0">Select</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null
            )}
          </div>
        )}
      </div>

      {/* ============================================================== */}
      {/* SCENARIO A: DEDICATED CATEGORY VIEW (NO OTHER CATEGORIES BELOW) */}
      {/* ============================================================== */}
      {currentCatObj ? (
        <div className="space-y-6">
          {/* Dedicated Category Header - Clean, No On-screen Back Button */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#DCE9E3] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-[#DCE9E3]/80 text-[#176B65] flex items-center justify-center shrink-0 border border-[#176B65]/20 shadow-2xs">
                {React.createElement(currentCatObj.icon, { className: "w-7 h-7" })}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl sm:text-3xl font-black text-[#283B3D]">{currentCatObj.name}</h1>
                  {currentCategoryShops.length > 0 && (
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  )}
                </div>
                <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1">
                  {currentCategoryShops.length} {currentCategoryShops.length === 1 ? 'place' : 'places'} available in this category
                </p>
              </div>
            </div>

            {/* Quick Search in this Category */}
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search in ${currentCatObj.name}...`}
                className="w-full bg-[#F8FAF9] border border-[#DCE9E3] rounded-2xl pl-10 pr-4 py-2 text-xs font-semibold focus:outline-none focus:border-[#176B65] shadow-2xs"
              />
            </div>
          </div>

          {/* Shops List (NO IMAGES AS REQUESTED - CLEAN LIGHTWEIGHT CARDS) */}
          {currentCategoryShops.length === 0 ? (
            <div className="bg-white rounded-3xl p-10 sm:p-14 text-center border border-[#DCE9E3] space-y-4 max-w-lg mx-auto shadow-sm">
              <div className="w-16 h-16 rounded-3xl bg-[#DCE9E3]/60 text-[#176B65] flex items-center justify-center mx-auto border border-[#176B65]/20">
                {React.createElement(currentCatObj.icon, { className: "w-8 h-8" })}
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-black text-[#283B3D]">No Shops Registered Yet</h3>
                <p className="text-xs text-slate-500 font-medium leading-relaxed">
                  Currently there are no registered shops in {currentCatObj.name}. New shops will appear here once registered by shopkeepers.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {currentCategoryShops.map(shop => {
                const isFav = favoriteSlugs.includes(shop.slug);
                return (
                  <Link
                    key={shop.id || shop.slug}
                    id={`shop-card-${shop.slug}`}
                    href={`/book/${shop.slug}`}
                    onClick={() => {
                      if (typeof window !== 'undefined') {
                        sessionStorage.setItem('ak_shops_last_cat', currentCatObj?.id || getShopCategoryId(shop));
                        sessionStorage.setItem('ak_shops_last_shop', shop.slug);
                      }
                    }}
                    className="bg-white rounded-3xl p-6 border border-[#DCE9E3] shadow-xs hover:shadow-lg hover:border-[#176B65]/40 transition-all flex flex-col justify-between group cursor-pointer"
                  >
                    <div className="space-y-4">
                      {/* Top Row: Category tag & Favorite Button */}
                      <div className="flex items-center justify-between">
                        <span className="px-3 py-1 rounded-xl bg-[#DCE9E3]/70 text-[#176B65] font-black text-[10px] uppercase tracking-wider">
                          {currentCatObj.name}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleToggleFav(shop.slug, e)}
                          className="p-2 rounded-xl hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                          title="Save to favorites"
                        >
                          <Heart className={`w-4 h-4 ${isFav ? 'text-rose-500 fill-rose-500' : ''}`} />
                        </button>
                      </div>

                      {/* Shop Name & Location (NO IMAGE) */}
                      <div>
                        <h3 className="text-xl font-black text-[#283B3D] group-hover:text-[#176B65] transition-colors truncate">
                          {shop.name}
                        </h3>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1 font-medium">
                          <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span className="truncate">{shop.address || 'Verified Location'}</span>
                        </div>
                      </div>

                      {/* Verification & Rating Badges */}
                      <div className="flex items-center gap-2 text-xs flex-wrap">
                        {locationMode !== 'ALL' && (shop.distanceDisplay || shop.distanceKm != null) && (
                          <div className="flex items-center gap-1 text-[11px] font-black text-[#176B65] bg-[#DCE9E3]/70 px-2 py-0.5 rounded-lg border border-[#176B65]/20">
                            <Navigation className="w-3 h-3" />
                            <span>{shop.distanceDisplay || formatDistance(shop.distanceKm)}</span>
                          </div>
                        )}
                        {(() => {
                          const r = Number(shop.averageRating ?? shop.rating ?? 0);
                          return (
                            <div className={`flex items-center gap-1 font-bold px-2 py-0.5 rounded-lg border ${r > 0 ? 'text-amber-700 bg-amber-50 border-amber-200' : 'text-slate-500 bg-slate-50 border-slate-200'}`}>
                              <Star className={`w-3.5 h-3.5 ${r > 0 ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} />
                              <span>{r > 0 ? r.toFixed(1) : 'New'}</span>
                              <span className="text-[10px] text-slate-400 font-normal">({shop.reviewCount || 0})</span>
                            </div>
                          );
                        })()}

                        <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Verified Store</span>
                        </div>
                      </div>

                      {/* Live Queue Radar Box */}
                      <div className="p-3.5 bg-[#F8FAF9] rounded-2xl border border-[#DCE9E3] flex items-center justify-between text-xs">
                        <div className="space-y-0.5">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Current Wait</span>
                          <div className="flex items-center gap-1 font-black text-[#176B65] text-sm">
                            <Clock className="w-3.5 h-3.5" />
                            <span>~{shop.avgWaitMin !== undefined ? shop.avgWaitMin : (shop.estimatedMinutesPerTurn || 0)} Mins</span>
                          </div>
                        </div>

                        <div className="text-right space-y-0.5">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">In Line Now</span>
                          <span className="font-token font-black text-sm text-[#283B3D]">
                            {shop.activeQueueCount !== undefined ? shop.activeQueueCount : (shop.queueLength || 0)} People
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Action Button */}
                    <div className="mt-5 pt-3 border-t border-[#DCE9E3]/70">
                      <div className="w-full py-2.5 rounded-xl bg-[#176B65] group-hover:bg-[#125550] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-all">
                        <Ticket className="w-4 h-4 text-amber-300" />
                        <span>View Shop & Get Token</span>
                        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ============================================================== */
        /* SCENARIO B: CATEGORIES LIST VIEW (NO SHOPS, PURE CATEGORIES)   */
        /* ============================================================== */
        <div className="space-y-6">
          {/* Header - Clean, No On-screen Back Button */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl sm:text-4xl font-black text-[#283B3D]">
                {showFavoritesOnly ? 'My Favorite Places' : 'Explore Places & Queues'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1">
                {showFavoritesOnly
                  ? 'Your saved places and stores for instant 1-tap queue booking.'
                  : 'Browse verified local business categories. Select a category to see its available shops.'}
              </p>
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={showFavoritesOnly ? "Search in favorites..." : "Search shops or services..."}
                className="w-full bg-white border border-[#DCE9E3] rounded-2xl pl-10 pr-4 py-2.5 text-xs font-semibold focus:outline-none focus:border-[#176B65] shadow-xs"
              />
            </div>
          </div>

          {/* Filter Pills: Exactly 3 Compact Buttons in 1 Line (No Scroll) */}
          <div className="grid grid-cols-3 gap-2 sm:gap-3 w-full py-1">
            <button
              type="button"
              onClick={() => {
                setShowFavoritesOnly(false);
                router.replace('/shops', { scroll: false });
              }}
              className={`w-full py-2.5 px-1 sm:px-3 rounded-2xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border flex items-center justify-center gap-1 sm:gap-1.5 text-center truncate ${!showFavoritesOnly
                ? 'bg-[#176B65] text-white border-[#176B65] shadow-sm'
                : 'bg-white hover:bg-[#DCE9E3]/40 border-[#DCE9E3] text-[#283B3D]'
                }`}
            >
              <Store className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">All Categories</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowFavoritesOnly(true);
                router.replace('/shops?category=favorites', { scroll: false });
              }}
              className={`w-full py-2.5 px-1 sm:px-3 rounded-2xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border flex items-center justify-center gap-1 sm:gap-1.5 text-center truncate ${showFavoritesOnly
                ? 'bg-[#176B65] text-white border-[#176B65] shadow-sm'
                : 'bg-white hover:bg-[#DCE9E3]/40 border-[#DCE9E3] text-[#283B3D]'
                }`}
            >
              <Heart className={`w-3.5 h-3.5 shrink-0 ${showFavoritesOnly ? 'text-rose-300 fill-rose-300' : 'text-rose-500 fill-rose-500'}`} />
              <span className="truncate">Favorites ({favoriteSlugs.length})</span>
            </button>

            <Link
              href="/history"
              className="w-full py-2.5 px-1 sm:px-3 rounded-2xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border bg-white hover:bg-[#DCE9E3]/40 border-[#DCE9E3] text-[#283B3D] shadow-2xs hover:border-[#176B65] flex items-center justify-center gap-1 sm:gap-1.5 text-center truncate"
            >
              <History className="w-3.5 h-3.5 text-[#176B65] shrink-0" />
              <span className="truncate">History</span>
            </Link>
          </div>

          {/* Conditional View: Favorites vs Category Cards */}
          {showFavoritesOnly ? (
            favoriteShops.length === 0 ? (
              <div className="bg-white rounded-3xl p-10 sm:p-14 text-center border border-[#DCE9E3] space-y-4 max-w-lg mx-auto shadow-sm">
                <div className="w-16 h-16 rounded-full bg-rose-50 text-rose-500 flex items-center justify-center mx-auto border border-rose-200 shadow-2xs">
                  <Heart className="w-8 h-8" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-xl font-black text-[#283B3D]">No Favorite Places Yet</h3>
                  <p className="text-xs text-slate-500 font-medium max-w-sm mx-auto leading-relaxed">
                    You haven&apos;t marked any shop or clinic as a favorite yet. Tap the heart (❤️) icon on any shop to save it here.
                  </p>
                </div>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowFavoritesOnly(false);
                      router.push('/shops');
                    }}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-bold transition-all shadow-md active:scale-98 cursor-pointer"
                  >
                    <Store className="w-4 h-4 text-[#F2A15A]" />
                    <span>Browse All Categories →</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {favoriteShops
                  .filter(s => !search || s.name?.toLowerCase().includes(search.toLowerCase()) || s.address?.toLowerCase().includes(search.toLowerCase()))
                  .map(shop => {
                    const isFav = favoriteSlugs.includes(shop.slug);
                    const catObj = findCategory(getShopCategoryId(shop));
                    return (
                      <Link
                        key={shop.id || shop.slug}
                        id={`fav-shop-card-${shop.slug}`}
                        href={`/book/${shop.slug}`}
                        onClick={() => {
                          if (typeof window !== 'undefined') {
                            sessionStorage.setItem('ak_shops_last_cat', 'favorites');
                            sessionStorage.setItem('ak_shops_last_shop', shop.slug);
                          }
                        }}
                        className="bg-white rounded-3xl p-6 border border-[#DCE9E3] shadow-xs hover:shadow-lg hover:border-[#176B65]/40 transition-all flex flex-col justify-between group cursor-pointer"
                      >
                        <div className="space-y-4">
                          <div className="flex items-center justify-between">
                            <span className="px-3 py-1 rounded-xl bg-[#DCE9E3]/70 text-[#176B65] font-black text-[10px] uppercase tracking-wider">
                              {catObj ? catObj.name : (shop.category || 'Local Place')}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleToggleFav(shop.slug, e)}
                              className="p-2 rounded-xl hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                              title="Remove from favorites"
                            >
                              <Heart className={`w-4 h-4 ${isFav ? 'text-rose-500 fill-rose-500' : ''}`} />
                            </button>
                          </div>

                          <div>
                            <h3 className="text-xl font-black text-[#283B3D] group-hover:text-[#176B65] transition-colors truncate">
                              {shop.name}
                            </h3>
                            <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1 font-medium">
                              <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span className="truncate">{shop.address || 'Verified Location'}</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 text-xs">
                            {(() => {
                              const r = Number(shop.averageRating ?? shop.rating ?? 0);
                              return (
                                <div className={`flex items-center gap-1 font-bold px-2 py-0.5 rounded-lg border ${r > 0 ? 'text-amber-700 bg-amber-50 border-amber-200' : 'text-slate-500 bg-slate-50 border-slate-200'}`}>
                                  <Star className={`w-3.5 h-3.5 ${r > 0 ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} />
                                  <span>{r > 0 ? r.toFixed(1) : 'New'}</span>
                                  <span className="text-[10px] text-slate-400 font-normal">({shop.reviewCount || 0})</span>
                                </div>
                              );
                            })()}

                            <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200">
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Verified Store</span>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                            <div>
                              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Est. Wait</span>
                              <span className="font-bold text-[#176B65]">
                                ~{shop.avgWaitMin ?? shop.avgWaitMinutes ?? shop.defaultServiceMin ?? 0} Mins
                              </span>
                            </div>

                            <div className="text-right space-y-0.5">
                              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">In Line Now</span>
                              <span className="font-token font-black text-sm text-[#283B3D]">
                                {shop.activeQueueCount !== undefined ? shop.activeQueueCount : (shop.queueLength || 0)} People
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-5 pt-3 border-t border-[#DCE9E3]/70">
                          <div className="w-full py-2.5 rounded-xl bg-[#176B65] group-hover:bg-[#125550] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-all">
                            <Ticket className="w-4 h-4 text-amber-300" />
                            <span>View Shop & Get Token</span>
                            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                          </div>
                        </div>
                      </Link>
                    );
                  })}
              </div>
            )
          ) : (
            /* Clean Single-Line Category Cards (5 Categories Per Page + Clean Pagination) */
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
                {paginatedCategories.map(cat => {
                  const Icon = cat.icon;
                  const count = (shopsByCategory[cat.id] || []).length;
                  const hasShops = count > 0;

                  return (
                    <button
                      key={cat.id}
                      id={`shops-cat-card-${cat.id}`}
                      type="button"
                      onClick={() => handleSelectCategory(cat.id)}
                      className="w-full bg-white rounded-2xl p-4 sm:p-5 border border-[#DCE9E3] shadow-xs hover:shadow-md hover:border-[#176B65] transition-all text-left flex items-center justify-between group cursor-pointer active:scale-98"
                    >
                      {/* Left: Small Logo & Name in One Single Line */}
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#DCE9E3]/80 group-hover:bg-[#176B65] text-[#176B65] group-hover:text-white flex items-center justify-center shrink-0 border border-[#176B65]/20 transition-colors shadow-2xs">
                          <Icon className="w-5 h-5" />
                        </div>
                        <span className="text-base sm:text-lg font-black text-[#283B3D] group-hover:text-[#176B65] transition-colors truncate">
                          {cat.name}
                        </span>
                      </div>

                      {/* Right: 0 Places Badge & Arrow */}
                      <div className="flex items-center gap-2 shrink-0">
                        {hasShops ? (
                          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 text-xs font-bold border border-emerald-200">
                            {count} {count === 1 ? 'Place' : 'Places'}
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 text-xs font-semibold">
                            0 Places
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#176B65] group-hover:translate-x-0.5 transition-all" />
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Clean SkipQ Centered Pagination Controls */}
              {totalCatPages > 1 && (
                <div className="flex flex-col items-center justify-center gap-3 pt-6 border-t border-[#DCE9E3]/70">
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={currentCatPage === 1}
                      onClick={() => setCatPage(p => Math.max(1, p - 1))}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold border border-[#DCE9E3] bg-white text-[#283B3D] hover:bg-[#DCE9E3]/30 disabled:opacity-40 disabled:pointer-events-none transition-all flex items-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Previous</span>
                    </button>

                    {Array.from({ length: totalCatPages }, (_, i) => i + 1).map(p => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setCatPage(p)}
                        className={`w-9 h-9 rounded-xl text-xs font-black transition-all cursor-pointer border ${currentCatPage === p
                          ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                          : 'bg-white text-[#283B3D] hover:bg-[#DCE9E3]/40 border-[#DCE9E3]'
                          }`}
                      >
                        {p}
                      </button>
                    ))}

                    <button
                      type="button"
                      disabled={currentCatPage >= totalCatPages}
                      onClick={() => setCatPage(p => Math.min(totalCatPages, p + 1))}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold border border-[#DCE9E3] bg-white text-[#283B3D] hover:bg-[#DCE9E3]/30 disabled:opacity-40 disabled:pointer-events-none transition-all flex items-center gap-1 cursor-pointer"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <p className="text-xs text-slate-500 font-medium text-center">
                    Showing <span className="font-bold text-[#283B3D]">{(currentCatPage - 1) * CATS_PER_PAGE + 1}–{Math.min(currentCatPage * CATS_PER_PAGE, filteredCategories.length)}</span> of <span className="font-bold text-[#283B3D]">{filteredCategories.length}</span> categories
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ShopsPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-sm font-semibold text-[#176B65]">Loading directory...</div>}>
      <ShopsDirectoryContent />
    </Suspense>
  );
}
