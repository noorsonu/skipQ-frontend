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
 * - 1-Tap Live GPS auto-fill
 * - Real-time area / landmark / pincode autocomplete dropdown
 * - 6-digit Indian Pincode lookup -> auto-fills City, State & Locality chips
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
  compact = false
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [detectingGps, setDetectingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState('');
  const [resolvedPinInfo, setResolvedPinInfo] = useState(null);
  const [localityChips, setLocalityChips] = useState([]);
  const lastPinLookedUpRef = useRef('');

  const updateFields = (patch) => {
    if (typeof onChangeFields === 'function') {
      onChangeFields(patch);
    }
  };

  // Debounced Blinkit/Flipkart style live search
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) {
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
        const results = await searchLocations({ query: q, city: cityVal, state: stateVal, pincode: pincodeVal });
        setSuggestions((results || []).slice(0, 6));
      } catch (e) {
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery, cityVal, stateVal, pincodeVal]);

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
        const cleanChips = [...new Set(rawLocalities.filter(Boolean))].slice(0, 8);
        if (cleanChips.length > 0) {
          setLocalityChips(cleanChips);
        }

        const patch = {};
        if (!cityVal?.trim() && info.city) patch.city = info.city;
        if (!stateVal?.trim() && info.state) patch.state = info.state;
        if (!localityVal?.trim() && (cleanChips[0] || info.locality)) patch.locality = cleanChips[0] || info.locality;
        if (info.coords?.lat && info.coords?.lng && !latVal) {
          patch.lat = info.coords.lat;
          patch.lng = info.coords.lng;
        }

        if (cityVal?.trim() && info.city && !isLocationFieldMatch(cityVal, info.city)) {
          setPinError(`Pincode ${cleanPin} belongs to ${info.city}, ${info.state}`);
        } else {
          setPinError('');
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

  // Fetch locality chips when city changes without pincode
  useEffect(() => {
    const c = (cityVal || '').trim();
    if (c.length < 3 || String(pincodeVal || '').replace(/\D/g, '').length === 6) return;
    const timer = setTimeout(async () => {
      try {
        const locs = await fetchCityLocalities(c, stateVal);
        if (Array.isArray(locs) && locs.length > 0) {
          const cleanChips = [...new Set(locs.map(l => typeof l === 'string' ? l : l?.locality).filter(Boolean))].slice(0, 8);
          setLocalityChips(cleanChips);
        }
      } catch (e) { }
    }, 450);
    return () => clearTimeout(timer);
  }, [cityVal, stateVal, pincodeVal]);

  const handleUseGps = async () => {
    setDetectingGps(true);
    setGpsStatus('');
    try {
      const coords = await getCurrentGpsPosition();
      const rev = await reverseGeocode(coords.lat, coords.lng);
      const cleanFull = deduplicateAddress(rev.fullAddress || '');
      updateFields({
        lat: coords.lat,
        lng: coords.lng,
        state: rev.state || stateVal,
        city: rev.city || rev.locality || cityVal,
        pincode: rev.pincode || pincodeVal,
        locality: rev.locality || localityVal,
        fullAddress: cleanFull || addressVal
      });
      setPinError('');
      setSuggestions([]);
      setSearchQuery('');
      setGpsStatus('GPS location detected');
      setTimeout(() => setGpsStatus(''), 3500);
    } catch (err) {
      alert(err?.message || 'Unable to detect GPS location.');
    } finally {
      setDetectingGps(false);
    }
  };

  const handleSelectSuggestion = (loc) => {
    if (!loc) return;
    const cleanFull = deduplicateAddress(loc.fullAddress || loc.displayName || '');
    updateFields({
      state: loc.state || stateVal,
      city: loc.city || cityVal,
      pincode: loc.pincode || pincodeVal,
      locality: loc.locality || localityVal,
      fullAddress: cleanFull || addressVal,
      ...(loc.lat && loc.lng ? { lat: loc.lat, lng: loc.lng } : {})
    });
    setPinError('');
    setSuggestions([]);
    setSearchQuery('');
  };

  const mapsQuery = (latVal && lngVal && Number(latVal) !== 26.8861)
    ? `${latVal},${lngVal}`
    : deduplicateAddress(addressVal || [localityVal, cityVal, stateVal, pincodeVal].filter(Boolean).join(', '));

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

      {/* Autocomplete Suggestions Dropdown */}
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
            maxLength={6}
            value={pincodeVal}
            onChange={(e) => updateFields({ pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
            placeholder="6-digit Pincode"
            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
          />
        </div>

        {/* City */}
        <div className="space-y-1">
          <label className="block text-xs font-bold text-[#283B3D]">City</label>
          <input
            type="text"
            value={cityVal}
            onChange={(e) => updateFields({ city: e.target.value })}
            placeholder="City"
            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
          />
        </div>

        {/* State */}
        <div className="space-y-1">
          <label className="block text-xs font-bold text-[#283B3D]">State</label>
          <input
            type="text"
            list="skipq-smart-states"
            value={stateVal}
            onChange={(e) => updateFields({ state: e.target.value })}
            placeholder="State"
            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
          />
          <datalist id="skipq-smart-states">
            {INDIAN_STATES.map((st) => (
              <option key={st} value={st} />
            ))}
          </datalist>
        </div>

        {/* Locality / Area */}
        <div className="space-y-1">
          <label className="block text-xs font-bold text-[#283B3D]">Area / Locality / Mohalla</label>
          <input
            type="text"
            value={localityVal}
            onChange={(e) => updateFields({ locality: e.target.value })}
            placeholder="Area / Colony / Road"
            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
          />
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
                updateFields({
                  city: resolvedPinInfo.city || cityVal,
                  state: resolvedPinInfo.state || stateVal,
                  locality: resolvedPinInfo.locality || localityVal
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

      {/* Quick Locality Chips from Pincode / City */}
      {localityChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">Nearby Areas:</span>
          {localityChips.map((chip, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                const full = deduplicateAddress([chip, cityVal, stateVal, pincodeVal].filter(Boolean).join(', '));
                updateFields({ locality: chip, fullAddress: full });
              }}
              className={`px-2.5 py-1 rounded-xl text-[10px] font-bold border transition-all cursor-pointer ${
                localityVal?.toLowerCase() === chip.toLowerCase()
                  ? 'bg-[#176B65] text-white border-[#176B65]'
                  : 'bg-white hover:bg-[#DCE9E3]/50 text-[#283B3D] border-[#DCE9E3]'
              }`}
            >
              {chip}
            </button>
          ))}
        </div>
      )}

      {/* Complete Address & Google Maps Verify */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label className="block text-xs font-bold text-[#283B3D]">Shop / House No., Street &amp; Landmark</label>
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
          value={addressVal}
          onChange={(e) => updateFields({ fullAddress: e.target.value })}
          onBlur={() => updateFields({ fullAddress: deduplicateAddress(addressVal) })}
          placeholder="Shop No., Street / Road, Landmark"
          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
        />
      </div>
    </div>
  );
}
