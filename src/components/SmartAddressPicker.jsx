"use client";

import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin, Search, Navigation, Loader2, AlertCircle, CheckCircle2, X
} from 'lucide-react';
import {
  INDIAN_STATES,
  getCurrentGpsPosition,
  reverseGeocode,
  searchLocations,
  lookupIndianPincode,
  fetchCityLocalities,
  isLocationFieldMatch,
  deduplicateAddress
} from '@/lib/location';
import LocationPinMap from '@/components/LocationPinMap';

/**
 * Blinkit / Flipkart style Real-Time Smart Address Picker.
 * Supports:
 * - 1-Tap Live GPS auto-fill (including Shop/House No. if available)
 * - Real-time area / landmark / pincode autocomplete dropdown
 * - Live Area / Locality / Mohalla autocomplete suggestions (no hardcoded chips)
 * - Dedicated Shop / House No. & Building field + Street / Landmark
 * - 6-digit Indian Pincode lookup -> auto-fills City & State
 * - Automatic address deduplication (no repeated city/state/pincode)
 */
export default function SmartAddressPicker({
  stateVal = '',
  cityVal = '',
  pincodeVal = '',
  localityVal = '',
  addressVal = '',
  latVal = null,
  lngVal = null,
  onChangeFields,
  onValidationChange,
  onGpsDetected,
  onSuggestionSelected,
  showStreetFields = true,
  compact = false
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [suggestions, setSuggestions] = useState([]);

  const [localitySuggestions, setLocalitySuggestions] = useState([]);
  const [localityPool, setLocalityPool] = useState([]);
  const [showLocalityDropdown, setShowLocalityDropdown] = useState(false);
  const [localitySearching, setLocalitySearching] = useState(false);

  const [citySuggestions, setCitySuggestions] = useState([]);
  const [showCityDropdown, setShowCityDropdown] = useState(false);
  const [citySearching, setCitySearching] = useState(false);

  const [showStateDropdown, setShowStateDropdown] = useState(false);

  const [houseNo, setHouseNo] = useState(addressVal || '');
  const [houseSuggestions, setHouseSuggestions] = useState([]);
  const [houseSearching, setHouseSearching] = useState(false);
  const [showHouseDropdown, setShowHouseDropdown] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState('');
  const [resolvedPinInfo, setResolvedPinInfo] = useState(null);
  const [showPinMap, setShowPinMap] = useState(false);
  const [pinResolving, setPinResolving] = useState(false);
  const [mapSearchQuery, setMapSearchQuery] = useState('');
  const [mapSearchResults, setMapSearchResults] = useState([]);
  const [mapSearching, setMapSearching] = useState(false);
  const isHouseNoFromMapRef = useRef(Boolean(addressVal));
  const hasUserEditedHouseNoRef = useRef(false);
  const lastPinLookedUpRef = useRef('');
  const localityRef = useRef(localityVal || '');
  const lastEmittedFullAddressRef = useRef('');

  // Pre-fill existing saved address when opening Edit mode (if user hasn't typed yet, and never from our own auto-composed fullAddress)
  useEffect(() => {
    if (
      !hasUserEditedHouseNoRef.current &&
      addressVal &&
      !houseNo &&
      addressVal !== lastEmittedFullAddressRef.current
    ) {
      setHouseNo(addressVal);
      isHouseNoFromMapRef.current = true;
    }
  }, [addressVal]);
  // Bidirectional Pincode <-> Area/Mohalla sync bookkeeping (fields always stay editable)
  const localityPinMapRef = useRef(new Map()); // normalized area -> { pincode, city, state }
  const manualLocalityRef = useRef(false); // user typed/selected/GPS-set the area himself
  const manualPinRef = useRef({ value: '', localityNorm: '' }); // pincode typed by user (value may be '' if cleared)
  const autoPairRef = useRef(null); // last auto-synced pair { localityNorm, pincode, source }
  const lastAreaSearchRef = useRef('');

  const normalizePlace = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const cleanDigits = (v) => String(v || '').replace(/\D/g, '').slice(0, 6);

  const rememberLocalityPin = (locality, pin, city = '', state = '') => {
    const key = normalizePlace(locality);
    const cleanPin = cleanDigits(pin);
    if (key && cleanPin.length === 6) {
      localityPinMapRef.current.set(key, {
        pincode: cleanPin,
        city: String(city || '').trim(),
        state: String(state || '').trim()
      });
    }
  };

  const clearPinSyncRefs = () => {
    manualLocalityRef.current = false;
    manualPinRef.current = { value: '', localityNorm: '' };
    autoPairRef.current = null;
    lastAreaSearchRef.current = '';
  };

  const updateFields = (patch) => {
    if (patch && patch.fullAddress !== undefined) {
      lastEmittedFullAddressRef.current = patch.fullAddress;
    }
    if (typeof onChangeFields === 'function') {
      onChangeFields(patch);
    }
  };

  const resetPinValidation = () => {
    setResolvedPinInfo(null);
    setPinError('');
    lastPinLookedUpRef.current = '';
    clearPinSyncRefs();
  };

  // Helper to compose full address cleanly with optional Shop/House No.
  const composeCleanAddress = (hNo, baseAddrOrLoc, city, state, pin) => {
    return deduplicateAddress(
      [hNo, baseAddrOrLoc, city, state, pin]
        .map(v => String(v || '').trim())
        .filter(Boolean)
        .join(', ')
    );
  };

  // Keep ref in sync so async lookups never overwrite a freshly typed area
  useEffect(() => {
    localityRef.current = localityVal || '';
  }, [localityVal]);

  // Debounced Blinkit/Flipkart style top search bar
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const cleanDigits = q.replace(/\D/g, '');
        if (cleanDigits.length === 6 && q === cleanDigits) {
          const info = await lookupIndianPincode(cleanDigits);
          if (info) {
            const rawNames = (Array.isArray(info.localities) && info.localities.length > 0)
              ? info.localities
              : (info.postOffices || []).map(po => typeof po === 'string' ? po : po?.locality);
            const list = rawNames.filter(Boolean).slice(0, 6).map((poName, i) => ({
              id: `pin-${cleanDigits}-${i}`,
              locality: poName,
              city: info.city,
              state: info.state,
              pincode: cleanDigits,
              lat: info.coords?.lat || null,
              lng: info.coords?.lng || null,
              fullAddress: deduplicateAddress([poName, info.city, info.state, cleanDigits].filter(Boolean).join(', ')),
              displayName: `${poName}, ${info.city}, ${info.state} - ${cleanDigits}`
            }));
            setSuggestions(list);
            setSearching(false);
            return;
          }
        }
        const results = await searchLocations({ query: q });
        setSuggestions((results || []).slice(0, 6));
      } catch (e) {
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 300);

    // Debounced live autocomplete for Shop & Building (specific shops, schools, landmarks in city)
  useEffect(() => {
    if (!hasUserEditedHouseNoRef.current) return;
    const q = String(houseNo || '').trim();
    if (q.length < 2) {
      setHouseSuggestions([]);
      setHouseSearching(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setHouseSearching(true);
      try {
        let hits = await searchLocations({
          query: q,
          state: stateVal,
          city: cityVal,
          pincode: ''
        });
        if ((!hits || hits.length === 0) && cityVal) {
          hits = await searchLocations({ query: `${q}, ${cityVal}`, state: '', city: '', pincode: '' });
        }
        if (!cancelled) {
          setHouseSuggestions(Array.isArray(hits) ? hits.slice(0, 6) : []);
        }
      } catch {
        if (!cancelled) setHouseSuggestions([]);
      } finally {
        if (!cancelled) setHouseSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [houseNo, cityVal, stateVal]);

  const handleSelectHouseSuggestion = async (loc) => {
    if (!loc) return;
    const chosenBuilding = String(loc.poiName || (loc.displayName ? loc.displayName.split(',')[0] : '') || loc.locality || '').trim();
    setHouseNo(chosenBuilding);
    hasUserEditedHouseNoRef.current = false;
    isHouseNoFromMapRef.current = true;
    setShowHouseDropdown(false);
    setHouseSuggestions([]);

    let resolvedArea = String(loc.areaName || '').trim();
    let resolvedPin = loc.pincode || pincodeVal;
    let resolvedCity = loc.city || cityVal;
    let resolvedState = loc.state || stateVal;

    // If areaName or pincode is missing from search hit, reverse-geocode the exact building coordinates so Area & Pincode auto-adjust accurately
    if ((!resolvedArea || !resolvedPin) && loc.lat && loc.lng) {
      try {
        const rev = await reverseGeocode(loc.lat, loc.lng);
        if (rev) {
          if (!resolvedArea && rev.locality && !/^\d{4,6}$/.test(String(rev.locality).trim())) {
            resolvedArea = String(rev.locality).trim();
          }
          if (rev.pincode) resolvedPin = rev.pincode;
          if (rev.city && !resolvedCity) resolvedCity = rev.city;
          if (rev.state && !resolvedState) resolvedState = rev.state;
        }
      } catch { }
    }

    if (!resolvedArea && loc.locality && loc.locality !== chosenBuilding && !/^\d{4,6}$/.test(String(loc.locality).trim())) {
      resolvedArea = String(loc.locality).trim();
    }
    const safeArea = resolvedArea && !/^\d{4,6}$/.test(resolvedArea) ? resolvedArea : (localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '');

    if (safeArea) manualLocalityRef.current = true;
    rememberLocalityPin(safeArea, resolvedPin, resolvedCity, resolvedState);
    if (safeArea && cleanDigits(resolvedPin).length === 6) {
      autoPairRef.current = { localityNorm: normalizePlace(safeArea), pincode: cleanDigits(resolvedPin), source: 'building' };
    }
    const cleanFull = composeCleanAddress(chosenBuilding, safeArea, resolvedCity, resolvedState, resolvedPin);
    updateFields({
      lat: loc.lat,
      lng: loc.lng,
      ...(resolvedCity ? { city: resolvedCity } : {}),
      ...(resolvedState ? { state: resolvedState } : {}),
      ...(resolvedPin ? { pincode: resolvedPin } : {}),
      ...(safeArea ? { locality: safeArea } : {}),
      ...(cleanFull ? { fullAddress: cleanFull } : {})
    });
  };

  return () => clearTimeout(timer);
  }, [searchQuery]);

  // 6-digit Indian Pincode auto-lookup
  useEffect(() => {
    const cleanPin = String(pincodeVal || '').replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) {
      setPinError('');
      setResolvedPinInfo(null);
      lastPinLookedUpRef.current = '';
      return;
    }
    if (lastPinLookedUpRef.current === cleanPin) return;

    let cancelled = false;
    const run = async () => {
      setPinLoading(true);
      try {
        const info = await lookupIndianPincode(cleanPin);
        if (cancelled) return;
        lastPinLookedUpRef.current = cleanPin;

        if (!info) {
          setPinError(`Pincode ${cleanPin} not found.`);
          setResolvedPinInfo(null);
          return;
        }

        setResolvedPinInfo(info);
        const rawLocalities = Array.isArray(info.localities) && info.localities.length > 0
          ? info.localities
          : (info.postOffices || []).map(po => typeof po === 'string' ? po : po?.locality);
        const cleanPool = [...new Set(rawLocalities.filter(Boolean))];
        if (cleanPool.length > 0) {
          setLocalityPool(cleanPool);
        }
        (info.postOffices || []).forEach((po) => {
          if (po && typeof po === 'object') {
            rememberLocalityPin(po.locality, cleanPin, po.city || info.city, po.state || info.state);
          }
        });

        const nextCity = info.city || cityVal;
        const nextState = info.state || stateVal;
        const currentLoc = (localityRef.current || localityVal || '').trim();
        const isCurrentLocInPool = currentLoc && cleanPool.some(
          (name) => name.toLowerCase() === currentLoc.toLowerCase()
        );
        // Preserve user-typed / selected / GPS / map locality (e.g. Raghav Nagar) even if it's a colony not in India Post's Post Office list;
        // only replace with cleanPool[0] when user manually entered a new pincode (which clears manualLocalityRef).
        const keepUserLocality = Boolean(currentLoc) && (manualLocalityRef.current || isCurrentLocInPool || cleanPool.length === 0);
        const rawCandidateLoc = keepUserLocality
          ? currentLoc
          : (cleanPool[0] || info.locality || '');
        const nextLocality = (rawCandidateLoc && !/^\d{4,6}$/.test(String(rawCandidateLoc).trim()))
          ? String(rawCandidateLoc).trim()
          : '';

        if (!keepUserLocality && nextLocality) {
          manualLocalityRef.current = false;
        }

        const patch = {};
        const effectiveHouseNo = isHouseNoFromMapRef.current ? '' : houseNo;
        if (isHouseNoFromMapRef.current) {
          isHouseNoFromMapRef.current = false;
          setHouseNo('');
        }
        if (info.city) patch.city = info.city;
        if (info.state) patch.state = info.state;
        if (nextLocality) patch.locality = nextLocality;
        const syncedFull = composeCleanAddress(effectiveHouseNo, nextLocality, nextCity, nextState, cleanPin);
        if (syncedFull) patch.fullAddress = syncedFull;
        if (info.coords?.lat && info.coords?.lng) {
          patch.lat = info.coords.lat;
          patch.lng = info.coords.lng;
        } else if (nextCity) {
          // Resolve approximate coordinates in background so the map moves to the new pincode
          searchLocations({ pincode: cleanPin, city: nextCity, state: nextState })
            .then((geo) => {
              if (!cancelled && Array.isArray(geo) && geo.length > 0 && geo[0].lat && geo[0].lng) {
                updateFields({ lat: geo[0].lat, lng: geo[0].lng });
              }
            })
            .catch(() => { });
        }

        if (nextLocality) {
          autoPairRef.current = { localityNorm: normalizePlace(nextLocality), pincode: cleanPin, source: 'pin' };
        }

        if (Object.keys(patch).length > 0) {
          updateFields(patch);
        }
      } catch (e) {
        if (!cancelled) setPinError('');
      } finally {
        if (!cancelled) setPinLoading(false);
      }
    };

    run();
    // Debounced live autocomplete for Shop & Building (specific shops, schools, landmarks in city)
  useEffect(() => {
    if (!hasUserEditedHouseNoRef.current) return;
    const q = String(houseNo || '').trim();
    if (q.length < 2) {
      setHouseSuggestions([]);
      setHouseSearching(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setHouseSearching(true);
      try {
        let hits = await searchLocations({
          query: q,
          state: stateVal,
          city: cityVal,
          pincode: ''
        });
        if ((!hits || hits.length === 0) && cityVal) {
          hits = await searchLocations({ query: `${q}, ${cityVal}`, state: '', city: '', pincode: '' });
        }
        if (!cancelled) {
          setHouseSuggestions(Array.isArray(hits) ? hits.slice(0, 6) : []);
        }
      } catch {
        if (!cancelled) setHouseSuggestions([]);
      } finally {
        if (!cancelled) setHouseSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [houseNo, cityVal, stateVal]);

  const handleSelectHouseSuggestion = async (loc) => {
    if (!loc) return;
    const chosenBuilding = String(loc.poiName || (loc.displayName ? loc.displayName.split(',')[0] : '') || loc.locality || '').trim();
    setHouseNo(chosenBuilding);
    hasUserEditedHouseNoRef.current = false;
    isHouseNoFromMapRef.current = true;
    setShowHouseDropdown(false);
    setHouseSuggestions([]);

    let resolvedArea = String(loc.areaName || '').trim();
    let resolvedPin = loc.pincode || pincodeVal;
    let resolvedCity = loc.city || cityVal;
    let resolvedState = loc.state || stateVal;

    // If areaName or pincode is missing from search hit, reverse-geocode the exact building coordinates so Area & Pincode auto-adjust accurately
    if ((!resolvedArea || !resolvedPin) && loc.lat && loc.lng) {
      try {
        const rev = await reverseGeocode(loc.lat, loc.lng);
        if (rev) {
          if (!resolvedArea && rev.locality && !/^\d{4,6}$/.test(String(rev.locality).trim())) {
            resolvedArea = String(rev.locality).trim();
          }
          if (rev.pincode) resolvedPin = rev.pincode;
          if (rev.city && !resolvedCity) resolvedCity = rev.city;
          if (rev.state && !resolvedState) resolvedState = rev.state;
        }
      } catch { }
    }

    if (!resolvedArea && loc.locality && loc.locality !== chosenBuilding && !/^\d{4,6}$/.test(String(loc.locality).trim())) {
      resolvedArea = String(loc.locality).trim();
    }
    const safeArea = resolvedArea && !/^\d{4,6}$/.test(resolvedArea) ? resolvedArea : (localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '');

    if (safeArea) manualLocalityRef.current = true;
    rememberLocalityPin(safeArea, resolvedPin, resolvedCity, resolvedState);
    if (safeArea && cleanDigits(resolvedPin).length === 6) {
      autoPairRef.current = { localityNorm: normalizePlace(safeArea), pincode: cleanDigits(resolvedPin), source: 'building' };
    }
    const cleanFull = composeCleanAddress(chosenBuilding, safeArea, resolvedCity, resolvedState, resolvedPin);
    updateFields({
      lat: loc.lat,
      lng: loc.lng,
      ...(resolvedCity ? { city: resolvedCity } : {}),
      ...(resolvedState ? { state: resolvedState } : {}),
      ...(resolvedPin ? { pincode: resolvedPin } : {}),
      ...(safeArea ? { locality: safeArea } : {}),
      ...(cleanFull ? { fullAddress: cleanFull } : {})
    });
  };

  return () => { cancelled = true; };
  }, [pincodeVal]);

  const cleanPin6 = String(pincodeVal || '').replace(/\D/g, '').slice(0, 6);
  const cityMismatch = Boolean(
    cleanPin6.length === 6 &&
    resolvedPinInfo?.city &&
    cityVal?.trim() &&
    !isLocationFieldMatch(cityVal, resolvedPinInfo.city)
  );
  const stateMismatch = Boolean(
    cleanPin6.length === 6 &&
    resolvedPinInfo?.state &&
    stateVal?.trim() &&
    !isLocationFieldMatch(stateVal, resolvedPinInfo.state)
  );

  // Real-time City + State mismatch verification whenever Pincode, City, or State changes
  useEffect(() => {
    if (cleanPin6.length !== 6) {
      setPinError('');
      return;
    }
    if (!resolvedPinInfo) return;

    if (cityMismatch && stateMismatch) {
      setPinError(`Pincode ${cleanPin6} belongs to ${resolvedPinInfo.city}, ${resolvedPinInfo.state} — City & State do not match.`);
    } else if (cityMismatch) {
      setPinError(`Pincode ${cleanPin6} belongs to ${resolvedPinInfo.city}, ${resolvedPinInfo.state} — City "${cityVal.trim()}" does not match.`);
    } else if (stateMismatch) {
      setPinError(`Pincode ${cleanPin6} belongs to ${resolvedPinInfo.city}, ${resolvedPinInfo.state} — State "${stateVal.trim()}" does not match.`);
    } else {
      setPinError('');
    }
  }, [cleanPin6, cityVal, stateVal, resolvedPinInfo, cityMismatch, stateMismatch]);

  // Notify parent form of address validity so submit/save can be guarded
  useEffect(() => {
    if (typeof onValidationChange === 'function') {
      onValidationChange({
        valid: !pinError && !pinLoading,
        error: pinError,
        loading: pinLoading
      });
    }
  }, [pinError, pinLoading, onValidationChange]);

  // Fetch locality pool when city changes without pincode
  useEffect(() => {
    const c = (cityVal || '').trim();
    if (c.length < 3 || String(pincodeVal || '').replace(/\D/g, '').length === 6) return;
    const timer = setTimeout(async () => {
      try {
        const locs = await fetchCityLocalities(c, stateVal);
        if (Array.isArray(locs) && locs.length > 0) {
          const cleanPool = [];
          const seenPool = new Set();
          for (const loc of locs) {
            const name = typeof loc === 'string' ? loc : loc?.locality;
            if (!name) continue;
            if (loc && typeof loc === 'object') {
              rememberLocalityPin(name, loc.pincode, loc.city, loc.state);
            }
            const key = name.toLowerCase();
            if (!seenPool.has(key)) {
              seenPool.add(key);
              cleanPool.push(name);
            }
          }
          if (cleanPool.length > 0) {
            setLocalityPool(cleanPool);
          }
        }
      } catch (e) { }
    }, 450);
    // Debounced live autocomplete for Shop & Building (specific shops, schools, landmarks in city)
  useEffect(() => {
    if (!hasUserEditedHouseNoRef.current) return;
    const q = String(houseNo || '').trim();
    if (q.length < 2) {
      setHouseSuggestions([]);
      setHouseSearching(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setHouseSearching(true);
      try {
        let hits = await searchLocations({
          query: q,
          state: stateVal,
          city: cityVal,
          pincode: ''
        });
        if ((!hits || hits.length === 0) && cityVal) {
          hits = await searchLocations({ query: `${q}, ${cityVal}`, state: '', city: '', pincode: '' });
        }
        if (!cancelled) {
          setHouseSuggestions(Array.isArray(hits) ? hits.slice(0, 6) : []);
        }
      } catch {
        if (!cancelled) setHouseSuggestions([]);
      } finally {
        if (!cancelled) setHouseSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [houseNo, cityVal, stateVal]);

  const handleSelectHouseSuggestion = async (loc) => {
    if (!loc) return;
    const chosenBuilding = String(loc.poiName || (loc.displayName ? loc.displayName.split(',')[0] : '') || loc.locality || '').trim();
    setHouseNo(chosenBuilding);
    hasUserEditedHouseNoRef.current = false;
    isHouseNoFromMapRef.current = true;
    setShowHouseDropdown(false);
    setHouseSuggestions([]);

    let resolvedArea = String(loc.areaName || '').trim();
    let resolvedPin = loc.pincode || pincodeVal;
    let resolvedCity = loc.city || cityVal;
    let resolvedState = loc.state || stateVal;

    // If areaName or pincode is missing from search hit, reverse-geocode the exact building coordinates so Area & Pincode auto-adjust accurately
    if ((!resolvedArea || !resolvedPin) && loc.lat && loc.lng) {
      try {
        const rev = await reverseGeocode(loc.lat, loc.lng);
        if (rev) {
          if (!resolvedArea && rev.locality && !/^\d{4,6}$/.test(String(rev.locality).trim())) {
            resolvedArea = String(rev.locality).trim();
          }
          if (rev.pincode) resolvedPin = rev.pincode;
          if (rev.city && !resolvedCity) resolvedCity = rev.city;
          if (rev.state && !resolvedState) resolvedState = rev.state;
        }
      } catch { }
    }

    if (!resolvedArea && loc.locality && loc.locality !== chosenBuilding && !/^\d{4,6}$/.test(String(loc.locality).trim())) {
      resolvedArea = String(loc.locality).trim();
    }
    const safeArea = resolvedArea && !/^\d{4,6}$/.test(resolvedArea) ? resolvedArea : (localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '');

    if (safeArea) manualLocalityRef.current = true;
    rememberLocalityPin(safeArea, resolvedPin, resolvedCity, resolvedState);
    if (safeArea && cleanDigits(resolvedPin).length === 6) {
      autoPairRef.current = { localityNorm: normalizePlace(safeArea), pincode: cleanDigits(resolvedPin), source: 'building' };
    }
    const cleanFull = composeCleanAddress(chosenBuilding, safeArea, resolvedCity, resolvedState, resolvedPin);
    updateFields({
      lat: loc.lat,
      lng: loc.lng,
      ...(resolvedCity ? { city: resolvedCity } : {}),
      ...(resolvedState ? { state: resolvedState } : {}),
      ...(resolvedPin ? { pincode: resolvedPin } : {}),
      ...(safeArea ? { locality: safeArea } : {}),
      ...(cleanFull ? { fullAddress: cleanFull } : {})
    });
  };

  return () => clearTimeout(timer);
  }, [cityVal, stateVal, pincodeVal]);

  // Real-time City autocomplete suggestions
  useEffect(() => {
    if (!showCityDropdown) return;
    const q = (cityVal || '').trim();
    if (!q) {
      setCitySuggestions([]);
      return;
    }
    if (q.length < 2) {
      setCitySuggestions(
        resolvedPinInfo?.city && resolvedPinInfo.city.toLowerCase().includes(q.toLowerCase())
          ? [{
              id: `pin-city-${resolvedPinInfo.city}`,
              city: resolvedPinInfo.city,
              state: resolvedPinInfo.state || stateVal,
              pincode: pincodeVal,
              lat: resolvedPinInfo.coords?.lat || null,
              lng: resolvedPinInfo.coords?.lng || null
            }]
          : []
      );
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setCitySearching(true);
      try {
        const results = await searchLocations({ query: q });
        if (cancelled) return;
        const seen = new Set();
        const list = [];
        const addItem = (cName, sName, pin, lat, lng) => {
          const cleanC = String(cName || '').trim();
          const cleanS = String(sName || '').trim();
          if (!cleanC) return;
          const key = `${cleanC.toLowerCase()}|${cleanS.toLowerCase()}`;
          if (seen.has(key)) return;
          seen.add(key);
          list.push({
            id: `city-${key}`,
            city: cleanC,
            state: cleanS,
            pincode: pin || '',
            lat: lat || null,
            lng: lng || null
          });
        };

        if (resolvedPinInfo?.city && resolvedPinInfo.city.toLowerCase().includes(q.toLowerCase())) {
          addItem(resolvedPinInfo.city, resolvedPinInfo.state, pincodeVal, resolvedPinInfo.coords?.lat, resolvedPinInfo.coords?.lng);
        }
        for (const item of results || []) {
          const candidateCity = item.city || item.locality || '';
          if (candidateCity.toLowerCase().includes(q.toLowerCase()) || q.length >= 3) {
            addItem(candidateCity, item.state, item.pincode, item.lat, item.lng);
          }
        }
        setCitySuggestions(list.slice(0, 6));
      } catch (e) {
        if (!cancelled) setCitySuggestions([]);
      } finally {
        if (!cancelled) setCitySearching(false);
      }
    }, 300);

    // Debounced live autocomplete for Shop & Building (specific shops, schools, landmarks in city)
  useEffect(() => {
    if (!hasUserEditedHouseNoRef.current) return;
    const q = String(houseNo || '').trim();
    if (q.length < 2) {
      setHouseSuggestions([]);
      setHouseSearching(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setHouseSearching(true);
      try {
        let hits = await searchLocations({
          query: q,
          state: stateVal,
          city: cityVal,
          pincode: ''
        });
        if ((!hits || hits.length === 0) && cityVal) {
          hits = await searchLocations({ query: `${q}, ${cityVal}`, state: '', city: '', pincode: '' });
        }
        if (!cancelled) {
          setHouseSuggestions(Array.isArray(hits) ? hits.slice(0, 6) : []);
        }
      } catch {
        if (!cancelled) setHouseSuggestions([]);
      } finally {
        if (!cancelled) setHouseSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [houseNo, cityVal, stateVal]);

  const handleSelectHouseSuggestion = async (loc) => {
    if (!loc) return;
    const chosenBuilding = String(loc.poiName || (loc.displayName ? loc.displayName.split(',')[0] : '') || loc.locality || '').trim();
    setHouseNo(chosenBuilding);
    hasUserEditedHouseNoRef.current = false;
    isHouseNoFromMapRef.current = true;
    setShowHouseDropdown(false);
    setHouseSuggestions([]);

    let resolvedArea = String(loc.areaName || '').trim();
    let resolvedPin = loc.pincode || pincodeVal;
    let resolvedCity = loc.city || cityVal;
    let resolvedState = loc.state || stateVal;

    // If areaName or pincode is missing from search hit, reverse-geocode the exact building coordinates so Area & Pincode auto-adjust accurately
    if ((!resolvedArea || !resolvedPin) && loc.lat && loc.lng) {
      try {
        const rev = await reverseGeocode(loc.lat, loc.lng);
        if (rev) {
          if (!resolvedArea && rev.locality && !/^\d{4,6}$/.test(String(rev.locality).trim())) {
            resolvedArea = String(rev.locality).trim();
          }
          if (rev.pincode) resolvedPin = rev.pincode;
          if (rev.city && !resolvedCity) resolvedCity = rev.city;
          if (rev.state && !resolvedState) resolvedState = rev.state;
        }
      } catch { }
    }

    if (!resolvedArea && loc.locality && loc.locality !== chosenBuilding && !/^\d{4,6}$/.test(String(loc.locality).trim())) {
      resolvedArea = String(loc.locality).trim();
    }
    const safeArea = resolvedArea && !/^\d{4,6}$/.test(resolvedArea) ? resolvedArea : (localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '');

    if (safeArea) manualLocalityRef.current = true;
    rememberLocalityPin(safeArea, resolvedPin, resolvedCity, resolvedState);
    if (safeArea && cleanDigits(resolvedPin).length === 6) {
      autoPairRef.current = { localityNorm: normalizePlace(safeArea), pincode: cleanDigits(resolvedPin), source: 'building' };
    }
    const cleanFull = composeCleanAddress(chosenBuilding, safeArea, resolvedCity, resolvedState, resolvedPin);
    updateFields({
      lat: loc.lat,
      lng: loc.lng,
      ...(resolvedCity ? { city: resolvedCity } : {}),
      ...(resolvedState ? { state: resolvedState } : {}),
      ...(resolvedPin ? { pincode: resolvedPin } : {}),
      ...(safeArea ? { locality: safeArea } : {}),
      ...(cleanFull ? { fullAddress: cleanFull } : {})
    });
  };

  return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cityVal, stateVal, pincodeVal, showCityDropdown, resolvedPinInfo]);

  const filteredStates = (() => {
    const q = (stateVal || '').trim().toLowerCase();
    if (!q) return [];
    return INDIAN_STATES.filter((st) => st.toLowerCase().includes(q)).slice(0, 8);
  })();

  const handleCityInputChange = (val) => {
    setShowCityDropdown(val.trim().length > 0);
    resetPinValidation();
    setLocalityPool([]);
    const nextFull = composeCleanAddress(houseNo, '', val, stateVal, '');
    updateFields({
      city: val,
      pincode: '',
      locality: '',
      fullAddress: nextFull
    });
  };

  const handleSelectCitySuggestion = (item) => {
    if (!item) return;
    const nextCity = item.city || cityVal;
    const nextState = item.state || stateVal;
    resetPinValidation();
    setLocalityPool([]);
    const syncedFull = composeCleanAddress(houseNo, '', nextCity, nextState, '');
    updateFields({
      city: nextCity,
      state: nextState,
      pincode: '',
      locality: '',
      fullAddress: syncedFull,
      ...(item.lat && item.lng ? { lat: item.lat, lng: item.lng } : {})
    });
    setShowCityDropdown(false);
  };

  const handleStateInputChange = (val) => {
    setShowStateDropdown(val.trim().length > 0);
    resetPinValidation();
    setLocalityPool([]);
    updateFields({
      state: val,
      city: '',
      pincode: '',
      locality: '',
      fullAddress: ''
    });
  };

  const handleSelectStateSuggestion = (st) => {
    resetPinValidation();
    setLocalityPool([]);
    updateFields({
      state: st,
      city: '',
      pincode: '',
      locality: '',
      fullAddress: ''
    });
    setShowStateDropdown(false);
  };

  // Live Area / Locality / Mohalla autocomplete suggestions
  useEffect(() => {
    if (!showLocalityDropdown) return;
    const q = (localityVal || '').trim();
    if (!q) {
      setLocalitySuggestions([]);
      return;
    }

    const poolMatches = localityPool
      .filter(name => name.toLowerCase().includes(q.toLowerCase()))
      .slice(0, 5)
      .map((name, i) => {
        const mapped = localityPinMapRef.current.get(normalizePlace(name));
        const pin = mapped?.pincode || pincodeVal;
        return {
          id: `pool-${i}-${name}`,
          locality: name,
          city: mapped?.city || cityVal,
          state: mapped?.state || stateVal,
          pincode: pin,
          fullAddress: composeCleanAddress(houseNo, name, mapped?.city || cityVal, mapped?.state || stateVal, pin),
          displayName: [name, mapped?.city || cityVal, pin].filter(Boolean).join(', ')
        };
      });

    if (q.length < 2) {
      setLocalitySuggestions(poolMatches);
      return;
    }

    const timer = setTimeout(async () => {
      setLocalitySearching(true);
      try {
        const geo = await searchLocations({ query: q, city: cityVal, state: stateVal, pincode: pincodeVal });
        (geo || []).forEach((item) => rememberLocalityPin(item.locality, item.pincode, item.city, item.state));
        const seen = new Set();
        const merged = [];
        const qTokens = q.toLowerCase().split(/\s+/).filter(Boolean);
        for (const item of [...(geo || []), ...poolMatches]) {
          const label = (item.locality || item.displayName || '').trim();
          const searchable = `${label} ${item.displayName || ''} ${item.fullAddress || ''}`.toLowerCase();
          if (qTokens.length > 0 && !qTokens.some((tok) => searchable.includes(tok))) {
            continue;
          }
          const key = label.toLowerCase();
          if (!label || seen.has(key)) continue;
          seen.add(key);
          merged.push(item);
        }
        setLocalitySuggestions(merged.slice(0, 6));
      } catch (e) {
        setLocalitySuggestions(poolMatches);
      } finally {
        setLocalitySearching(false);
      }
    }, 300);

    // Debounced live autocomplete for Shop & Building (specific shops, schools, landmarks in city)
  useEffect(() => {
    if (!hasUserEditedHouseNoRef.current) return;
    const q = String(houseNo || '').trim();
    if (q.length < 2) {
      setHouseSuggestions([]);
      setHouseSearching(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setHouseSearching(true);
      try {
        let hits = await searchLocations({
          query: q,
          state: stateVal,
          city: cityVal,
          pincode: ''
        });
        if ((!hits || hits.length === 0) && cityVal) {
          hits = await searchLocations({ query: `${q}, ${cityVal}`, state: '', city: '', pincode: '' });
        }
        if (!cancelled) {
          setHouseSuggestions(Array.isArray(hits) ? hits.slice(0, 6) : []);
        }
      } catch {
        if (!cancelled) setHouseSuggestions([]);
      } finally {
        if (!cancelled) setHouseSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [houseNo, cityVal, stateVal]);

  const handleSelectHouseSuggestion = async (loc) => {
    if (!loc) return;
    const chosenBuilding = String(loc.poiName || (loc.displayName ? loc.displayName.split(',')[0] : '') || loc.locality || '').trim();
    setHouseNo(chosenBuilding);
    hasUserEditedHouseNoRef.current = false;
    isHouseNoFromMapRef.current = true;
    setShowHouseDropdown(false);
    setHouseSuggestions([]);

    let resolvedArea = String(loc.areaName || '').trim();
    let resolvedPin = loc.pincode || pincodeVal;
    let resolvedCity = loc.city || cityVal;
    let resolvedState = loc.state || stateVal;

    // If areaName or pincode is missing from search hit, reverse-geocode the exact building coordinates so Area & Pincode auto-adjust accurately
    if ((!resolvedArea || !resolvedPin) && loc.lat && loc.lng) {
      try {
        const rev = await reverseGeocode(loc.lat, loc.lng);
        if (rev) {
          if (!resolvedArea && rev.locality && !/^\d{4,6}$/.test(String(rev.locality).trim())) {
            resolvedArea = String(rev.locality).trim();
          }
          if (rev.pincode) resolvedPin = rev.pincode;
          if (rev.city && !resolvedCity) resolvedCity = rev.city;
          if (rev.state && !resolvedState) resolvedState = rev.state;
        }
      } catch { }
    }

    if (!resolvedArea && loc.locality && loc.locality !== chosenBuilding && !/^\d{4,6}$/.test(String(loc.locality).trim())) {
      resolvedArea = String(loc.locality).trim();
    }
    const safeArea = resolvedArea && !/^\d{4,6}$/.test(resolvedArea) ? resolvedArea : (localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '');

    if (safeArea) manualLocalityRef.current = true;
    rememberLocalityPin(safeArea, resolvedPin, resolvedCity, resolvedState);
    if (safeArea && cleanDigits(resolvedPin).length === 6) {
      autoPairRef.current = { localityNorm: normalizePlace(safeArea), pincode: cleanDigits(resolvedPin), source: 'building' };
    }
    const cleanFull = composeCleanAddress(chosenBuilding, safeArea, resolvedCity, resolvedState, resolvedPin);
    updateFields({
      lat: loc.lat,
      lng: loc.lng,
      ...(resolvedCity ? { city: resolvedCity } : {}),
      ...(resolvedState ? { state: resolvedState } : {}),
      ...(resolvedPin ? { pincode: resolvedPin } : {}),
      ...(safeArea ? { locality: safeArea } : {}),
      ...(cleanFull ? { fullAddress: cleanFull } : {})
    });
  };

  return () => clearTimeout(timer);
  }, [localityVal, showLocalityDropdown, localityPool, cityVal, stateVal, pincodeVal, houseNo]);

  // Area / Mohalla -> Pincode auto-sync: typing a known area sets its pincode.
  // The pincode stays fully editable — a manually typed/cleared pincode for this
  // exact area is respected and never overwritten by this sync.
  useEffect(() => {
    const locNorm = normalizePlace(localityVal);
    if (locNorm.length < 3) return;
    if (manualPinRef.current.localityNorm === locNorm) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      let hit = localityPinMapRef.current.get(locNorm) || null;

      if (!hit) {
        const searchKey = `${locNorm}|${normalizePlace(cityVal)}`;
        if (lastAreaSearchRef.current === searchKey) return;
        lastAreaSearchRef.current = searchKey;
        try {
          const results = await searchLocations({ query: (localityVal || '').trim(), city: cityVal, state: stateVal });
          for (const item of results || []) {
            rememberLocalityPin(item.locality, item.pincode, item.city, item.state);
            if (!hit && normalizePlace(item.locality) === locNorm && cleanDigits(item.pincode).length === 6) {
              hit = { pincode: item.pincode, city: item.city || '', state: item.state || '' };
            }
          }
        } catch (e) { }
      }

      if (cancelled || !hit) return;
      if (manualPinRef.current.localityNorm === locNorm) return;
      if (normalizePlace(localityRef.current) !== locNorm) return;

      const hitPin = cleanDigits(hit.pincode);
      if (hitPin.length !== 6) return;
      if (cleanDigits(pincodeVal) === hitPin) {
        autoPairRef.current = { localityNorm: locNorm, pincode: hitPin, source: 'area' };
        return;
      }

      autoPairRef.current = { localityNorm: locNorm, pincode: hitPin, source: 'area' };
      const nextCity = (cityVal || '').trim() ? cityVal : (hit.city || cityVal);
      const nextState = (stateVal || '').trim() ? stateVal : (hit.state || stateVal);
      const syncedFull = composeCleanAddress(houseNo, localityVal, nextCity, nextState, hitPin);
      const patch = { pincode: hitPin };
      if (nextCity && nextCity !== cityVal) patch.city = nextCity;
      if (nextState && nextState !== stateVal) patch.state = nextState;
      if (syncedFull) patch.fullAddress = syncedFull;
      updateFields(patch);
    }, 350);

    // Debounced live autocomplete for Shop & Building (specific shops, schools, landmarks in city)
  useEffect(() => {
    if (!hasUserEditedHouseNoRef.current) return;
    const q = String(houseNo || '').trim();
    if (q.length < 2) {
      setHouseSuggestions([]);
      setHouseSearching(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setHouseSearching(true);
      try {
        let hits = await searchLocations({
          query: q,
          state: stateVal,
          city: cityVal,
          pincode: ''
        });
        if ((!hits || hits.length === 0) && cityVal) {
          hits = await searchLocations({ query: `${q}, ${cityVal}`, state: '', city: '', pincode: '' });
        }
        if (!cancelled) {
          setHouseSuggestions(Array.isArray(hits) ? hits.slice(0, 6) : []);
        }
      } catch {
        if (!cancelled) setHouseSuggestions([]);
      } finally {
        if (!cancelled) setHouseSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [houseNo, cityVal, stateVal]);

  const handleSelectHouseSuggestion = async (loc) => {
    if (!loc) return;
    const chosenBuilding = String(loc.poiName || (loc.displayName ? loc.displayName.split(',')[0] : '') || loc.locality || '').trim();
    setHouseNo(chosenBuilding);
    hasUserEditedHouseNoRef.current = false;
    isHouseNoFromMapRef.current = true;
    setShowHouseDropdown(false);
    setHouseSuggestions([]);

    let resolvedArea = String(loc.areaName || '').trim();
    let resolvedPin = loc.pincode || pincodeVal;
    let resolvedCity = loc.city || cityVal;
    let resolvedState = loc.state || stateVal;

    // If areaName or pincode is missing from search hit, reverse-geocode the exact building coordinates so Area & Pincode auto-adjust accurately
    if ((!resolvedArea || !resolvedPin) && loc.lat && loc.lng) {
      try {
        const rev = await reverseGeocode(loc.lat, loc.lng);
        if (rev) {
          if (!resolvedArea && rev.locality && !/^\d{4,6}$/.test(String(rev.locality).trim())) {
            resolvedArea = String(rev.locality).trim();
          }
          if (rev.pincode) resolvedPin = rev.pincode;
          if (rev.city && !resolvedCity) resolvedCity = rev.city;
          if (rev.state && !resolvedState) resolvedState = rev.state;
        }
      } catch { }
    }

    if (!resolvedArea && loc.locality && loc.locality !== chosenBuilding && !/^\d{4,6}$/.test(String(loc.locality).trim())) {
      resolvedArea = String(loc.locality).trim();
    }
    const safeArea = resolvedArea && !/^\d{4,6}$/.test(resolvedArea) ? resolvedArea : (localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '');

    if (safeArea) manualLocalityRef.current = true;
    rememberLocalityPin(safeArea, resolvedPin, resolvedCity, resolvedState);
    if (safeArea && cleanDigits(resolvedPin).length === 6) {
      autoPairRef.current = { localityNorm: normalizePlace(safeArea), pincode: cleanDigits(resolvedPin), source: 'building' };
    }
    const cleanFull = composeCleanAddress(chosenBuilding, safeArea, resolvedCity, resolvedState, resolvedPin);
    updateFields({
      lat: loc.lat,
      lng: loc.lng,
      ...(resolvedCity ? { city: resolvedCity } : {}),
      ...(resolvedState ? { state: resolvedState } : {}),
      ...(resolvedPin ? { pincode: resolvedPin } : {}),
      ...(safeArea ? { locality: safeArea } : {}),
      ...(cleanFull ? { fullAddress: cleanFull } : {})
    });
  };

  return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [localityVal, cityVal, stateVal, pincodeVal, houseNo]);

  const handleUseGps = async () => {
    setDetectingGps(true);
    setGpsStatus('');
    try {
      const coords = await getCurrentGpsPosition();
      setGpsAccuracy(coords.accuracy || null);
      let rev = {};
      try {
        rev = (await reverseGeocode(coords.lat, coords.lng)) || {};
      } catch (revErr) {
        console.warn('Reverse geocode fallback:', revErr?.message);
      }

      const detectedHouse = rev.houseNo || '';
      if (detectedHouse) setHouseNo(detectedHouse);
      const nextCity = rev.city || rev.locality || cityVal;
      const nextState = rev.state || stateVal;
      const nextPin = rev.pincode || pincodeVal;
      const safeLoc = (rev.locality && !/^\d{4,6}$/.test(String(rev.locality).trim())) ? String(rev.locality).trim() : '';
      const nextLocality = safeLoc || (localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '');
      const cleanFull = composeCleanAddress(
        detectedHouse || houseNo,
        rev.fullAddress || rev.locality || '',
        nextCity,
        nextState,
        nextPin
      );
      const gpsPatch = {
        lat: coords.lat,
        lng: coords.lng,
        state: nextState,
        city: nextCity,
        pincode: nextPin,
        locality: nextLocality,
        fullAddress: cleanFull || addressVal
      };
      // GPS-detected area/pincode is authoritative — pincode lookup must not overwrite it
      manualLocalityRef.current = Boolean(nextLocality);
      manualPinRef.current = { value: '', localityNorm: '' };
      rememberLocalityPin(nextLocality, nextPin, nextCity, nextState);
      if (nextLocality && cleanDigits(nextPin).length === 6) {
        autoPairRef.current = { localityNorm: normalizePlace(nextLocality), pincode: cleanDigits(nextPin), source: 'gps' };
      }
      updateFields(gpsPatch);
      if (typeof onGpsDetected === 'function') {
        onGpsDetected({ ...gpsPatch, rev });
      }
      setPinError('');
      setSuggestions([]);
      setShowLocalityDropdown(false);
      setShowCityDropdown(false);
      setShowStateDropdown(false);
      setSearchQuery('');
      setGpsStatus(
        rev.city || rev.locality
          ? `Live GPS detected${coords.accuracy ? ` (±${coords.accuracy}m)` : ''}: ${[rev.locality, rev.city, rev.pincode].filter(Boolean).join(', ')}`
          : `Live GPS coordinates captured (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})${coords.accuracy ? ` ±${coords.accuracy}m` : ''}`
      );
      setTimeout(() => setGpsStatus(''), 4000);
    } catch (err) {
      alert(err?.message || 'Unable to detect GPS location.');
    } finally {
      setDetectingGps(false);
    }
  };

  const handleSelectSuggestion = (loc) => {
    if (!loc) return;
    const rawLoc = String(loc.locality || '').trim();
    const safeLoc = rawLoc && !/^\d{4,6}$/.test(rawLoc) ? rawLoc : '';
    const safePrevLoc = localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '';
    const cleanFull = composeCleanAddress(
      houseNo,
      loc.fullAddress || safeLoc || loc.displayName || '',
      loc.city || cityVal,
      loc.state || stateVal,
      loc.pincode || pincodeVal
    );
    const patch = {
      state: loc.state || stateVal,
      city: loc.city || cityVal,
      pincode: loc.pincode || pincodeVal,
      locality: safeLoc || safePrevLoc,
      fullAddress: cleanFull || addressVal,
      ...(loc.lat && loc.lng ? { lat: loc.lat, lng: loc.lng } : {})
    };
    // User-selected area/pincode stays intact — later pincode lookup must not replace the chosen area
    if (patch.locality) manualLocalityRef.current = true;
    rememberLocalityPin(patch.locality, patch.pincode, patch.city, patch.state);
    if (patch.locality && cleanDigits(patch.pincode).length === 6) {
      autoPairRef.current = { localityNorm: normalizePlace(patch.locality), pincode: cleanDigits(patch.pincode), source: 'suggestion' };
    }
    updateFields(patch);
    if (typeof onSuggestionSelected === 'function') {
      onSuggestionSelected({ ...loc, ...patch });
    }
    setPinError('');
    setSuggestions([]);
    setShowLocalityDropdown(false);
    setShowCityDropdown(false);
    setShowStateDropdown(false);
    setSearchQuery('');
  };

  const handleHouseNoChange = (val) => {
    hasUserEditedHouseNoRef.current = true;
    isHouseNoFromMapRef.current = false;
    setHouseNo(val);
    setShowHouseDropdown(val.trim().length >= 2);
    const cleanFull = composeCleanAddress(
      val,
      localityVal || '',
      cityVal,
      stateVal,
      pincodeVal
    );
    if (cleanFull) {
      updateFields({ fullAddress: cleanFull });
    }
  };

  // Pincode is always editable. Remembering manual edits stops the area->pincode
  // sync from fighting the user for this exact area (including a deliberate clear).
  const handlePincodeChange = (val) => {
    const cleanPin = cleanDigits(val);
    manualPinRef.current = { value: cleanPin, localityNorm: normalizePlace(localityRef.current || localityVal) };
    updateFields({ pincode: cleanPin });
  };

  // Area is always editable. If the area is edited away from an auto-synced pair,
  // clear the now-stale auto pincode (a manually typed pincode is kept).
  const handleLocalityChange = (val) => {
    setShowLocalityDropdown(val.trim().length > 0);
    manualLocalityRef.current = val.trim().length > 0;
    localityRef.current = val;

    const patch = { locality: val };
    const curPin = cleanDigits(pincodeVal);
    const pinWasManual = Boolean(manualPinRef.current.value) && manualPinRef.current.value === curPin;
    const pair = autoPairRef.current;
    if (
      pair && curPin && pair.pincode === curPin && !pinWasManual &&
      normalizePlace(val) !== pair.localityNorm
    ) {
      patch.pincode = '';
      autoPairRef.current = null;
      lastPinLookedUpRef.current = '';
      setResolvedPinInfo(null);
      setPinError('');
    }
    if (
      manualPinRef.current.localityNorm &&
      normalizePlace(val) !== manualPinRef.current.localityNorm
    ) {
      manualPinRef.current = { value: '', localityNorm: '' };
    }

    const syncedFull = composeCleanAddress(
      houseNo,
      val,
      cityVal,
      stateVal,
      patch.pincode !== undefined ? '' : pincodeVal
    );
    if (syncedFull) patch.fullAddress = syncedFull;
    updateFields(patch);
  };

  // Debounced live autocomplete for Shop & Building (specific shops, schools, landmarks in city)
  useEffect(() => {
    if (!hasUserEditedHouseNoRef.current) return;
    const q = String(houseNo || '').trim();
    if (q.length < 2) {
      setHouseSuggestions([]);
      setHouseSearching(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setHouseSearching(true);
      try {
        let hits = await searchLocations({
          query: q,
          state: stateVal,
          city: cityVal,
          pincode: ''
        });
        if ((!hits || hits.length === 0) && cityVal) {
          hits = await searchLocations({ query: `${q}, ${cityVal}`, state: '', city: '', pincode: '' });
        }
        if (!cancelled) {
          setHouseSuggestions(Array.isArray(hits) ? hits.slice(0, 6) : []);
        }
      } catch {
        if (!cancelled) setHouseSuggestions([]);
      } finally {
        if (!cancelled) setHouseSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [houseNo, cityVal, stateVal]);

  const handleSelectHouseSuggestion = async (loc) => {
    if (!loc) return;
    const chosenBuilding = String(loc.poiName || (loc.displayName ? loc.displayName.split(',')[0] : '') || loc.locality || '').trim();
    setHouseNo(chosenBuilding);
    hasUserEditedHouseNoRef.current = false;
    isHouseNoFromMapRef.current = true;
    setShowHouseDropdown(false);
    setHouseSuggestions([]);

    let resolvedArea = String(loc.areaName || '').trim();
    let resolvedPin = loc.pincode || pincodeVal;
    let resolvedCity = loc.city || cityVal;
    let resolvedState = loc.state || stateVal;

    // If areaName or pincode is missing from search hit, reverse-geocode the exact building coordinates so Area & Pincode auto-adjust accurately
    if ((!resolvedArea || !resolvedPin) && loc.lat && loc.lng) {
      try {
        const rev = await reverseGeocode(loc.lat, loc.lng);
        if (rev) {
          if (!resolvedArea && rev.locality && !/^\d{4,6}$/.test(String(rev.locality).trim())) {
            resolvedArea = String(rev.locality).trim();
          }
          if (rev.pincode) resolvedPin = rev.pincode;
          if (rev.city && !resolvedCity) resolvedCity = rev.city;
          if (rev.state && !resolvedState) resolvedState = rev.state;
        }
      } catch { }
    }

    if (!resolvedArea && loc.locality && loc.locality !== chosenBuilding && !/^\d{4,6}$/.test(String(loc.locality).trim())) {
      resolvedArea = String(loc.locality).trim();
    }
    const safeArea = resolvedArea && !/^\d{4,6}$/.test(resolvedArea) ? resolvedArea : (localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '');

    if (safeArea) manualLocalityRef.current = true;
    rememberLocalityPin(safeArea, resolvedPin, resolvedCity, resolvedState);
    if (safeArea && cleanDigits(resolvedPin).length === 6) {
      autoPairRef.current = { localityNorm: normalizePlace(safeArea), pincode: cleanDigits(resolvedPin), source: 'building' };
    }
    const cleanFull = composeCleanAddress(chosenBuilding, safeArea, resolvedCity, resolvedState, resolvedPin);
    updateFields({
      lat: loc.lat,
      lng: loc.lng,
      ...(resolvedCity ? { city: resolvedCity } : {}),
      ...(resolvedState ? { state: resolvedState } : {}),
      ...(resolvedPin ? { pincode: resolvedPin } : {}),
      ...(safeArea ? { locality: safeArea } : {}),
      ...(cleanFull ? { fullAddress: cleanFull } : {})
    });
  };

  return (
    <div className="space-y-3 w-full min-w-0">
      {/* Top Action Bar: 1-Tap GPS + Instant Area Search */}
      <div className="flex flex-col sm:flex-row gap-2 w-full min-w-0">
        <button
          type="button"
          onClick={handleUseGps}
          disabled={detectingGps}
          className="w-full sm:w-auto px-3.5 py-2.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer shrink-0 disabled:opacity-60 active:scale-98"
        >
          {detectingGps ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
          <span>{detectingGps ? 'Detecting GPS...' : 'Use Current Location'}</span>
        </button>

        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            autoComplete="chrome-off"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search area, street, landmark or pincode..."
            className="w-full min-w-0 bg-[#F3F1E9]/80 border border-[#DCE9E3] rounded-2xl pl-9 pr-8 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => { setSearchQuery(''); setSuggestions([]); }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {gpsStatus && (
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span className="min-w-0 break-words">{gpsStatus}</span>
        </div>
      )}

      {/* Top Search Autocomplete Suggestions */}
      {(searching || suggestions.length > 0) && (
        <div className="w-full max-w-full bg-white border border-[#DCE9E3] rounded-2xl shadow-md divide-y divide-[#DCE9E3]/60 overflow-hidden">
          {searching ? (
            <div className="p-3 text-xs font-semibold text-slate-500 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#176B65]" />
              <span>Searching locations...</span>
            </div>
          ) : (
            suggestions.map((loc) => (
              <button
                key={loc.id}
                type="button"
                onClick={() => handleSelectSuggestion(loc)}
                className="w-full text-left p-2.5 sm:p-3 hover:bg-[#F3F1E9]/70 transition-colors flex items-start gap-2.5 cursor-pointer"
              >
                <MapPin className="w-4 h-4 text-[#176B65] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#283B3D] truncate">
                    {loc.locality || loc.city || loc.displayName}
                  </div>
                  <div className="text-[10px] text-slate-500 font-medium truncate">
                    {[loc.city, loc.state, loc.pincode].filter(Boolean).join(', ') || loc.displayName}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}

      {/* Structured Fields: Pincode & Area stay side-by-side (auto-synced pair), then City & State */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0">
        {/* Pincode */}
        <div className="space-y-1 min-w-0">
          <label className="block text-xs font-bold text-[#283B3D]">
            Pincode {pinLoading && <span className="text-[#176B65] font-semibold">(Fetching...)</span>}
          </label>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="chrome-off"
            maxLength={6}
            value={pincodeVal}
            onChange={(e) => handlePincodeChange(e.target.value)}
            placeholder="6-digit Pincode"
            className="w-full min-w-0 bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
          />
        </div>

        {/* Area / Locality / Mohalla with Live Dropdown Suggestions (auto-syncs with Pincode) */}
        <div className="space-y-1 relative min-w-0">
          <label className="block text-xs font-bold text-[#283B3D]">Area or Street</label>
          <input
            type="text"
            autoComplete="chrome-off"
            value={localityVal}
            onFocus={() => {
              if ((localityVal || '').trim().length > 0) setShowLocalityDropdown(true);
            }}
            onBlur={() => setTimeout(() => setShowLocalityDropdown(false), 180)}
            onChange={(e) => handleLocalityChange(e.target.value)}
            placeholder="e.g. Ram Nath Nagar, Main Road"
            className="w-full min-w-0 bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
          />

          {showLocalityDropdown && (localitySearching || localitySuggestions.length > 0) && (
            <div className="absolute left-0 right-0 top-full mt-1 z-30 max-w-full bg-white border border-[#DCE9E3] rounded-2xl shadow-lg divide-y divide-[#DCE9E3]/60 max-h-52 overflow-y-auto">
              {localitySearching && localitySuggestions.length === 0 ? (
                <div className="p-2.5 text-[11px] font-semibold text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#176B65]" />
                  <span>Finding nearby areas...</span>
                </div>
              ) : (
                localitySuggestions.map((loc) => (
                  <button
                    key={loc.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestion(loc);
                    }}
                    className="w-full text-left p-2.5 hover:bg-[#F3F1E9]/80 transition-colors flex items-start gap-2 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#176B65] shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#283B3D] truncate">
                        {loc.locality || loc.displayName}
                      </div>
                      <div className="text-[10px] text-slate-500 font-medium truncate">
                        {[loc.city, loc.state, loc.pincode].filter(Boolean).join(', ') || loc.displayName}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* City with Live Dropdown Suggestions */}
        <div className="space-y-1 relative min-w-0">
          <label className="block text-xs font-bold text-[#283B3D]">City</label>
          <input
            type="text"
            autoComplete="chrome-off"
            value={cityVal}
            onFocus={() => {
              if ((cityVal || '').trim().length > 0) setShowCityDropdown(true);
            }}
            onBlur={() => setTimeout(() => setShowCityDropdown(false), 180)}
            onChange={(e) => handleCityInputChange(e.target.value)}
            placeholder="e.g. Deoria, Lucknow"
            className={`w-full min-w-0 bg-[#F3F1E9]/70 border rounded-2xl px-3.5 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none ${cityMismatch ? 'border-rose-400 focus:border-rose-500 bg-rose-50/40' : 'border-[#DCE9E3] focus:border-[#176B65]'}`}
          />

          {showCityDropdown && (citySearching || citySuggestions.length > 0) && (
            <div className="absolute left-0 right-0 top-full mt-1 z-30 max-w-full bg-white border border-[#DCE9E3] rounded-2xl shadow-lg divide-y divide-[#DCE9E3]/60 max-h-52 overflow-y-auto">
              {citySearching && citySuggestions.length === 0 ? (
                <div className="p-2.5 text-[11px] font-semibold text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#176B65]" />
                  <span>Finding cities...</span>
                </div>
              ) : (
                citySuggestions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectCitySuggestion(item);
                    }}
                    className="w-full text-left p-2.5 hover:bg-[#F3F1E9]/80 transition-colors flex items-start gap-2 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#176B65] shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#283B3D] truncate">{item.city}</div>
                      {(item.state || item.pincode) && (
                        <div className="text-[10px] text-slate-500 font-medium truncate">
                          {[item.state, item.pincode].filter(Boolean).join(', ')}
                        </div>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* State with Live Dropdown Suggestions */}
        <div className="space-y-1 relative min-w-0">
          <label className="block text-xs font-bold text-[#283B3D]">State</label>
          <input
            type="text"
            autoComplete="chrome-off"
            value={stateVal}
            onFocus={() => {
              if ((stateVal || '').trim().length > 0) setShowStateDropdown(true);
            }}
            onBlur={() => setTimeout(() => setShowStateDropdown(false), 180)}
            onChange={(e) => handleStateInputChange(e.target.value)}
            placeholder="e.g. Uttar Pradesh"
            className={`w-full min-w-0 bg-[#F3F1E9]/70 border rounded-2xl px-3.5 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none ${stateMismatch ? 'border-rose-400 focus:border-rose-500 bg-rose-50/40' : 'border-[#DCE9E3] focus:border-[#176B65]'}`}
          />

          {showStateDropdown && filteredStates.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1 z-30 max-w-full bg-white border border-[#DCE9E3] rounded-2xl shadow-lg divide-y divide-[#DCE9E3]/60 max-h-52 overflow-y-auto">
              {filteredStates.map((st) => (
                <button
                  key={st}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectStateSuggestion(st);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[#F3F1E9]/80 transition-colors flex items-center gap-2 cursor-pointer text-xs font-bold text-[#283B3D]"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#176B65] shrink-0" />
                  <span className="truncate">{st}</span>
                </button>
              ))}
            </div>
          )}
        </div>

      </div>

      {/* Pincode Mismatch Alert */}
      {pinError && (
        <div className="p-2.5 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="font-bold text-rose-700 flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{pinError}</span>
          </span>
          {resolvedPinInfo && (
            <button
              type="button"
              onClick={() => {
                const nextCity = resolvedPinInfo.city || cityVal;
                const nextState = resolvedPinInfo.state || stateVal;
                const currentLoc = (localityVal || '').trim();
                const isLocValid = currentLoc && localityPool.some(
                  (name) => name.toLowerCase() === currentLoc.toLowerCase()
                );
                const nextLocality = isLocValid
                  ? currentLoc
                  : (resolvedPinInfo.locality || localityPool[0] || currentLoc);

                if (!isLocValid && nextLocality) {
                  manualLocalityRef.current = false;
                  autoPairRef.current = {
                    localityNorm: normalizePlace(nextLocality),
                    pincode: cleanDigits(pincodeVal),
                    source: 'pin'
                  };
                }
                rememberLocalityPin(nextLocality, pincodeVal, nextCity, nextState);
                const syncedFull = composeCleanAddress(houseNo, nextLocality, nextCity, nextState, pincodeVal);
                updateFields({
                  city: nextCity,
                  state: nextState,
                  locality: nextLocality,
                  ...(syncedFull ? { fullAddress: syncedFull } : {}),
                  ...(resolvedPinInfo.coords?.lat && resolvedPinInfo.coords?.lng
                    ? { lat: resolvedPinInfo.coords.lat, lng: resolvedPinInfo.coords.lng }
                    : {})
                });
                setPinError('');
              }}
              className="px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black cursor-pointer shrink-0 self-start sm:self-auto"
            >
              Use {resolvedPinInfo.city}, {resolvedPinInfo.state}
            </button>
          )}
        </div>
      )}

      {/* Dedicated Shop / House No., Building & Landmark Field.
          The complete address is auto-composed from the structured fields above. */}
      {showStreetFields && (
        <div className="space-y-2.5 min-w-0">
          <div className="space-y-1 relative min-w-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="block text-xs font-bold text-[#283B3D]">Shop &amp; Building</label>
              <div className="flex items-center gap-3 shrink-0">
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([houseNo, localityVal, cityVal, stateVal, pincodeVal].filter(Boolean).join(', ') || 'India')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-bold text-slate-500 hover:text-[#176B65] hover:underline flex items-center gap-0.5"
                >
                  <span>Google Maps ↗</span>
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    const nextOpen = !showPinMap;
                    setShowPinMap(nextOpen);
                    if (nextOpen && (!latVal || !lngVal)) {
                      const qParts = [houseNo, localityVal, cityVal, pincodeVal].filter(Boolean);
                      const fallbackParts = [localityVal, cityVal, pincodeVal].filter(Boolean);
                      const qStr = qParts.join(', ') || fallbackParts.join(', ');
                      if (qStr.length >= 3) {
                        setPinResolving(true);
                        try {
                          let hits = await searchLocations({ query: qStr, state: stateVal, city: cityVal, pincode: pincodeVal });
                          if ((!hits || hits.length === 0) && fallbackParts.length > 0) {
                            hits = await searchLocations({ query: fallbackParts.join(', '), state: stateVal, city: cityVal, pincode: pincodeVal });
                          }
                          if (hits && hits.length > 0 && hits[0].lat && hits[0].lng) {
                            updateFields({ lat: hits[0].lat, lng: hits[0].lng });
                          }
                        } catch (e) { }
                        finally {
                          setPinResolving(false);
                        }
                      }
                    }
                  }}
                  className="text-[11px] font-bold text-[#176B65] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <MapPin className="w-3 h-3" />
                  <span>{showPinMap ? 'Hide Pin Map' : 'Adjust Pin on Map'}</span>
                </button>
              </div>
            </div>
            <input
              type="text"
              autoComplete="chrome-off"
              value={houseNo}
              onFocus={() => {
                if (hasUserEditedHouseNoRef.current && String(houseNo || '').trim().length >= 2) {
                  setShowHouseDropdown(true);
                }
              }}
              onBlur={() => setTimeout(() => setShowHouseDropdown(false), 180)}
              onChange={(e) => handleHouseNoChange(e.target.value)}
              placeholder="Shop No. or Building name"
              className="w-full min-w-0 bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
            />

            {showHouseDropdown && (houseSearching || houseSuggestions.length > 0) && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 max-w-full bg-white border border-[#DCE9E3] rounded-2xl shadow-lg divide-y divide-[#DCE9E3]/60 max-h-56 overflow-y-auto">
                {houseSearching && houseSuggestions.length === 0 ? (
                  <div className="p-2.5 text-[11px] font-semibold text-slate-500 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#176B65]" />
                    <span>Searching shops &amp; buildings...</span>
                  </div>
                ) : (
                  houseSuggestions.map((loc) => (
                    <button
                      key={loc.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSelectHouseSuggestion(loc)}
                      className="w-full text-left p-2.5 hover:bg-[#F3F1E9]/70 transition-colors flex items-start gap-2 cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#176B65] shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#283B3D] truncate">
                          {loc.poiName || (loc.displayName ? loc.displayName.split(',')[0] : loc.locality)}
                        </div>
                        <div className="text-[10px] text-slate-500 font-medium truncate">
                          {[loc.areaName || loc.locality, loc.city, loc.state, loc.pincode].filter(Boolean).join(', ') || loc.displayName}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {showPinMap && (
            <div className="p-3 rounded-2xl bg-[#F3F1E9]/60 border border-[#DCE9E3] space-y-3">
              {/* In-Map Search for Specific Shop / House / Landmark + 1-Tap Accurate Live GPS */}
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      autoComplete="chrome-off"
                      value={mapSearchQuery}
                      onChange={async (e) => {
                        const val = e.target.value;
                        setMapSearchQuery(val);
                        const trimmed = val.trim();
                        if (trimmed.length < 2) {
                          setMapSearchResults([]);
                          return;
                        }
                        setMapSearching(true);
                        try {
                          const contextQuery = [trimmed, localityVal, cityVal].filter(Boolean).join(', ');
                          let hits = await searchLocations({
                            query: contextQuery,
                            state: stateVal,
                            city: cityVal,
                            pincode: pincodeVal
                          });
                          if (!hits || hits.length === 0) {
                            hits = await searchLocations({ query: trimmed, state: stateVal, city: cityVal, pincode: pincodeVal });
                          }
                          setMapSearchResults(Array.isArray(hits) ? hits.slice(0, 5) : []);
                        } catch (err) {
                          setMapSearchResults([]);
                        } finally {
                          setMapSearching(false);
                        }
                      }}
                      placeholder="Search shop, house, masjid, gali or landmark..."
                      className="w-full bg-white border border-[#DCE9E3] rounded-xl pl-8 pr-7 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                    />
                    {mapSearchQuery && (
                      <button
                        type="button"
                        onClick={() => { setMapSearchQuery(''); setMapSearchResults([]); }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleUseGps}
                    disabled={detectingGps}
                    className="px-3 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-[11px] font-black flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {detectingGps ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
                    <span>{detectingGps ? 'Detecting GPS...' : 'My Live GPS'}</span>
                  </button>
                </div>

                {gpsAccuracy && (
                  <p className="text-[10px] font-bold text-emerald-700">
                    GPS Accuracy: ±{gpsAccuracy}m {gpsAccuracy <= 30 ? '• High Precision' : '• Drag pin on satellite map for exact shop'}
                  </p>
                )}

                {(mapSearching || mapSearchResults.length > 0) && (
                  <div className="bg-white border border-[#DCE9E3] rounded-xl shadow-sm divide-y divide-[#DCE9E3]/60 max-h-44 overflow-y-auto">
                    {mapSearching ? (
                      <div className="p-2.5 text-[11px] font-semibold text-slate-500 flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#176B65]" />
                        <span>Searching nearby places...</span>
                      </div>
                    ) : (
                      mapSearchResults.map((loc) => (
                        <button
                          key={loc.id}
                          type="button"
                          onClick={() => {
                            const nextCity = loc.city || cityVal;
                            const nextState = loc.state || stateVal;
                            const nextPin = loc.pincode || pincodeVal;
                            const rawLoc = String(loc.locality || '').trim();
                            const safeLoc = rawLoc && !/^\d{4,6}$/.test(rawLoc) ? rawLoc : '';
                            const nextLocality = safeLoc || (localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '');
                            const spotName = String(loc.houseNo || (loc.displayName ? loc.displayName.split(',')[0] : '') || '').trim();
                            const isSpotMeaningful = spotName && !/^\d{4,6}$/.test(spotName) && spotName.toLowerCase() !== nextCity.toLowerCase() && spotName.toLowerCase() !== nextLocality.toLowerCase();
                            if (isSpotMeaningful) {
                              isHouseNoFromMapRef.current = true;
                              setHouseNo(spotName);
                            }
                            const cleanFull = composeCleanAddress(
                              isSpotMeaningful ? spotName : (isHouseNoFromMapRef.current ? '' : houseNo),
                              loc.fullAddress || loc.displayName || nextLocality || '',
                              nextCity,
                              nextState,
                              nextPin
                            );
                            if (nextLocality) manualLocalityRef.current = true;
                            rememberLocalityPin(nextLocality, nextPin, nextCity, nextState);
                            updateFields({
                              lat: loc.lat,
                              lng: loc.lng,
                              ...(nextCity ? { city: nextCity } : {}),
                              ...(nextState ? { state: nextState } : {}),
                              ...(nextPin ? { pincode: nextPin } : {}),
                              ...(nextLocality ? { locality: nextLocality } : {}),
                              ...(cleanFull ? { fullAddress: cleanFull } : {})
                            });
                            setMapSearchResults([]);
                            setMapSearchQuery(loc.locality || loc.displayName || '');
                          }}
                          className="w-full text-left p-2 hover:bg-[#F3F1E9]/70 flex items-start gap-2 cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5 text-[#176B65] shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-bold text-[#283B3D] truncate">{loc.displayName || loc.locality}</p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {[loc.locality, loc.city, loc.pincode].filter(Boolean).join(', ')}
                            </p>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <LocationPinMap
                lat={latVal}
                lng={lngVal}
                onPinChange={async ({ lat: pinLat, lng: pinLng }) => {
                  updateFields({ lat: pinLat, lng: pinLng });
                  setPinResolving(true);
                  try {
                    const rev = await reverseGeocode(pinLat, pinLng);
                    if (!rev) return;
                    const nextCity = rev.city || cityVal;
                    const nextState = rev.state || stateVal;
                    const nextPin = rev.pincode || pincodeVal;
                    const rawLoc = String(rev.locality || '').trim();
                    const safeLoc = rawLoc && !/^\d{4,6}$/.test(rawLoc) ? rawLoc : '';
                    const nextLocality = safeLoc || (localityVal && !/^\d{4,6}$/.test(String(localityVal).trim()) ? localityVal : '');
                    const mapBuilding = String(rev.houseNo || '').trim();
                    const hasMapBuilding = mapBuilding && !/^\d{4,6}$/.test(mapBuilding);
                    const effectiveHouseNo = hasMapBuilding
                      ? mapBuilding
                      : (isHouseNoFromMapRef.current ? '' : houseNo);
                    if (hasMapBuilding) {
                      isHouseNoFromMapRef.current = true;
                      setHouseNo(mapBuilding);
                    } else if (isHouseNoFromMapRef.current) {
                      isHouseNoFromMapRef.current = false;
                      setHouseNo('');
                    }
                    const cleanFull = composeCleanAddress(
                      effectiveHouseNo,
                      rev.fullAddress || nextLocality || '',
                      nextCity,
                      nextState,
                      nextPin
                    );
                    if (nextLocality) {
                      manualLocalityRef.current = true;
                    }
                    rememberLocalityPin(nextLocality, nextPin, nextCity, nextState);
                    updateFields({
                      lat: pinLat,
                      lng: pinLng,
                      ...(nextCity ? { city: nextCity } : {}),
                      ...(nextState ? { state: nextState } : {}),
                      ...(nextPin ? { pincode: nextPin } : {}),
                      ...(nextLocality ? { locality: nextLocality } : {}),
                      ...(cleanFull ? { fullAddress: cleanFull } : {})
                    });
                  } catch (e) { }
                  finally {
                    setPinResolving(false);
                  }
                }}
              />

              {/* Exact Fetched Location Preview + Editable Box */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-[#283B3D]">
                    Exact Selected Location (You can add Shop No. / Landmark)
                  </label>
                  {pinResolving && (
                    <span className="text-[10px] font-bold text-[#176B65] flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Fetching...</span>
                    </span>
                  )}
                </div>
                <textarea
                  rows={2}
                  autoComplete="chrome-off"
                  value={addressVal || composeCleanAddress(houseNo, localityVal, cityVal, stateVal, pincodeVal)}
                  onChange={(e) => updateFields({ fullAddress: e.target.value })}
                  placeholder="Tap on map or type exact shop address, street & landmark..."
                  className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  const effectiveHouseNo = isHouseNoFromMapRef.current ? houseNo : houseNo;
                  const confirmedAddress = deduplicateAddress(
                    (addressVal || composeCleanAddress(effectiveHouseNo, localityVal, cityVal, stateVal, pincodeVal)).trim()
                  );
                  if (confirmedAddress) {
                    updateFields({ fullAddress: confirmedAddress });
                  }
                  setShowPinMap(false);
                }}
                className="w-full py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-all active:scale-98"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                <span>Done — Use This Location</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
