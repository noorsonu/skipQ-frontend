"use client";

import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin, Search, Navigation, Loader2, AlertCircle, ExternalLink, CheckCircle2, X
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

  const [houseNo, setHouseNo] = useState('');
  const [detectingGps, setDetectingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState('');
  const [resolvedPinInfo, setResolvedPinInfo] = useState(null);
  const lastPinLookedUpRef = useRef('');
  const manualAddressEditedRef = useRef(false);

  const updateFields = (patch) => {
    if (typeof onChangeFields === 'function') {
      onChangeFields(patch);
    }
  };

  const resetPinValidation = () => {
    setResolvedPinInfo(null);
    setPinError('');
    lastPinLookedUpRef.current = '';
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

        // Auto-update City, State, Locality & Full Address whenever a new 6-digit pincode is entered
        const nextCity = info.city || cityVal;
        const nextState = info.state || stateVal;
        const currentLoc = (localityVal || '').trim();
        const isCurrentLocInPool = currentLoc && cleanPool.some(
          (name) => name.toLowerCase() === currentLoc.toLowerCase()
        );
        const nextLocality = isCurrentLocInPool
          ? currentLoc
          : (cleanPool[0] || info.locality || '');

        manualAddressEditedRef.current = false;
        const patch = {};
        if (info.city) patch.city = info.city;
        if (info.state) patch.state = info.state;
        if (nextLocality) patch.locality = nextLocality;
        const syncedFull = composeCleanAddress(houseNo, nextLocality, nextCity, nextState, cleanPin);
        if (syncedFull) patch.fullAddress = syncedFull;
        if (info.coords?.lat && info.coords?.lng) {
          patch.lat = info.coords.lat;
          patch.lng = info.coords.lng;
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
          const cleanPool = [...new Set(locs.map(l => typeof l === 'string' ? l : l?.locality).filter(Boolean))];
          setLocalityPool(cleanPool);
        }
      } catch (e) { }
    }, 450);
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
    manualAddressEditedRef.current = false;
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
    manualAddressEditedRef.current = false;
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
    manualAddressEditedRef.current = false;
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
    manualAddressEditedRef.current = false;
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
      .map((name, i) => ({
        id: `pool-${i}-${name}`,
        locality: name,
        city: cityVal,
        state: stateVal,
        pincode: pincodeVal,
        fullAddress: composeCleanAddress(houseNo, name, cityVal, stateVal, pincodeVal),
        displayName: [name, cityVal, pincodeVal].filter(Boolean).join(', ')
      }));

    if (q.length < 2) {
      setLocalitySuggestions(poolMatches);
      return;
    }

    const timer = setTimeout(async () => {
      setLocalitySearching(true);
      try {
        const geo = await searchLocations({ query: q, city: cityVal, state: stateVal, pincode: pincodeVal });
        const seen = new Set();
        const merged = [];
        for (const item of [...(geo || []), ...poolMatches]) {
          const label = (item.locality || item.displayName || '').trim();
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

    return () => clearTimeout(timer);
  }, [localityVal, showLocalityDropdown, localityPool, cityVal, stateVal, pincodeVal, houseNo]);

  const handleUseGps = async () => {
    setDetectingGps(true);
    setGpsStatus('');
    try {
      const coords = await getCurrentGpsPosition();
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
      const nextLocality = rev.locality || localityVal;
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
      manualAddressEditedRef.current = false;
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
          ? `Live GPS detected: ${[rev.locality, rev.city, rev.pincode].filter(Boolean).join(', ')}`
          : `Live GPS coordinates captured (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`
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
    const cleanFull = composeCleanAddress(
      houseNo,
      loc.fullAddress || loc.locality || loc.displayName || '',
      loc.city || cityVal,
      loc.state || stateVal,
      loc.pincode || pincodeVal
    );
    const patch = {
      state: loc.state || stateVal,
      city: loc.city || cityVal,
      pincode: loc.pincode || pincodeVal,
      locality: loc.locality || localityVal,
      fullAddress: cleanFull || addressVal,
      ...(loc.lat && loc.lng ? { lat: loc.lat, lng: loc.lng } : {})
    };
    manualAddressEditedRef.current = false;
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
    setHouseNo(val);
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

  const mapsQuery = (latVal && lngVal && Number(latVal) !== 26.8861)
    ? `${latVal},${lngVal}`
    : deduplicateAddress(addressVal || [houseNo, localityVal, cityVal, stateVal, pincodeVal].filter(Boolean).join(', '));

  return (
    <div className="space-y-3">
      {/* Top Action Bar: 1-Tap GPS + Instant Area Search */}
      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          onClick={handleUseGps}
          disabled={detectingGps}
          className="px-3.5 py-2.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer shrink-0 disabled:opacity-60 active:scale-98"
        >
          {detectingGps ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
          <span>{detectingGps ? 'Detecting GPS...' : 'Use Current Location'}</span>
        </button>

        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            autoComplete="chrome-off"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search area, street, landmark or pincode..."
            className="w-full bg-[#F3F1E9]/80 border border-[#DCE9E3] rounded-2xl pl-9 pr-8 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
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
          <span>{gpsStatus}</span>
        </div>
      )}

      {/* Top Search Autocomplete Suggestions */}
      {(searching || suggestions.length > 0) && (
        <div className="bg-white border border-[#DCE9E3] rounded-2xl shadow-md divide-y divide-[#DCE9E3]/60 overflow-hidden">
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

      {/* Structured Blinkit/Flipkart Fields */}
      <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2'} gap-3`}>
        {/* Pincode */}
        <div className="space-y-1">
          <label className="block text-xs font-bold text-[#283B3D]">
            Pincode {pinLoading && <span className="text-[#176B65] font-semibold">(Fetching...)</span>}
          </label>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="chrome-off"
            maxLength={6}
            value={pincodeVal}
            onChange={(e) => updateFields({ pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
            placeholder="6-digit Pincode"
            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
          />
        </div>

        {/* City with Live Dropdown Suggestions */}
        <div className="space-y-1 relative">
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
            placeholder="Type city for suggestions..."
            className={`w-full bg-[#F3F1E9]/70 border rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none ${cityMismatch ? 'border-rose-400 focus:border-rose-500 bg-rose-50/40' : 'border-[#DCE9E3] focus:border-[#176B65]'}`}
          />

          {showCityDropdown && (citySearching || citySuggestions.length > 0) && (
            <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#DCE9E3] rounded-2xl shadow-lg divide-y divide-[#DCE9E3]/60 max-h-52 overflow-y-auto">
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
        <div className="space-y-1 relative">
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
            placeholder="Type state for suggestions..."
            className={`w-full bg-[#F3F1E9]/70 border rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none ${stateMismatch ? 'border-rose-400 focus:border-rose-500 bg-rose-50/40' : 'border-[#DCE9E3] focus:border-[#176B65]'}`}
          />

          {showStateDropdown && filteredStates.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#DCE9E3] rounded-2xl shadow-lg divide-y divide-[#DCE9E3]/60 max-h-52 overflow-y-auto">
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

        {/* Area / Locality / Mohalla with Live Dropdown Suggestions */}
        <div className="space-y-1 relative">
          <label className="block text-xs font-bold text-[#283B3D]">Area / Locality / Mohalla</label>
          <input
            type="text"
            autoComplete="chrome-off"
            value={localityVal}
            onFocus={() => {
              if ((localityVal || '').trim().length > 0) setShowLocalityDropdown(true);
            }}
            onBlur={() => setTimeout(() => setShowLocalityDropdown(false), 180)}
            onChange={(e) => {
              const val = e.target.value;
              setShowLocalityDropdown(val.trim().length > 0);
              updateFields({ locality: val });
            }}
            placeholder="Type area or mohalla for suggestions..."
            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
          />

          {showLocalityDropdown && (localitySearching || localitySuggestions.length > 0) && (
            <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#DCE9E3] rounded-2xl shadow-lg divide-y divide-[#DCE9E3]/60 max-h-52 overflow-y-auto">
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

                manualAddressEditedRef.current = false;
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

      {/* Dedicated Shop / House No. & Floor Field */}
      {showStreetFields && (
        <>
          <div className="space-y-1">
            <label className="block text-xs font-bold text-[#283B3D]">Shop / House No. &amp; Building (Optional)</label>
            <input
              type="text"
              autoComplete="chrome-off"
              value={houseNo}
              onChange={(e) => handleHouseNoChange(e.target.value)}
              placeholder="Shop No. / House No. / Floor / Building Name"
              className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
            />
          </div>

          {/* Complete Street Address & Google Maps Verify */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-bold text-[#283B3D]">Complete Address &amp; Landmark</label>
              {mapsQuery && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-bold text-[#176B65] hover:underline flex items-center gap-1 shrink-0"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>View on Maps</span>
                </a>
              )}
            </div>
            <textarea
              rows={2}
              autoComplete="chrome-off"
              value={addressVal}
              onChange={(e) => {
                manualAddressEditedRef.current = true;
                updateFields({ fullAddress: e.target.value });
              }}
              onBlur={() => updateFields({ fullAddress: deduplicateAddress(addressVal) })}
              placeholder="Street / Road, Area, City, State, Pincode"
              className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
            />
          </div>
        </>
      )}
    </div>
  );
}
