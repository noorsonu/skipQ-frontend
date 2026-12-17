/**
 * Location, GPS & Real-Time Address Geocoding Helpers (India-focused)
 * Uses browser Geolocation API + OpenStreetMap Nominatim (no API key required).
 */

export const INDIAN_STATES = [
  'Delhi',
  'Haryana',
  'Uttar Pradesh',
  'Maharashtra',
  'Karnataka',
  'Rajasthan',
  'Punjab',
  'Uttarakhand',
  'Bihar',
  'Madhya Pradesh',
  'Gujarat',
  'West Bengal',
  'Tamil Nadu',
  'Telangana',
  'Andhra Pradesh',
  'Kerala',
  'Jharkhand',
  'Odisha',
  'Chhattisgarh',
  'Assam',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Chandigarh',
  'Goa'
];

export function getCurrentGpsPosition() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('GPS is not supported on this device or browser.'));
      return;
    }

    const opts = { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 };
    const fallbackCoarse = (onSuccess, onFail) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          onSuccess({
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
            accuracy: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null
          });
        },
        onFail,
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 }
      );
    };

    const mapGeoError = (err) => {
      if (err?.code === 1) {
        return new Error('Location permission denied. Please allow GPS access or search by address.');
      }
      if (err?.code === 3) {
        return new Error('GPS request timed out. Please try again or enter your address.');
      }
      return new Error('Unable to detect live GPS location. Please search by address.');
    };

    // Use watchPosition briefly (up to 3.5s) so mobile GPS can refine past the first coarse Wi-Fi/cell fix,
    // with a hard 6.5s safety timer + coarse fallback so it NEVER hangs on "Detecting GPS..."
    if (typeof navigator.geolocation.watchPosition === 'function') {
      let bestPos = null;
      let settled = false;
      let watchId = null;

      const clearAll = (t1, t2) => {
        clearTimeout(t1);
        clearTimeout(t2);
        if (watchId !== null) {
          try { navigator.geolocation.clearWatch(watchId); } catch (e) { }
          watchId = null;
        }
      };

      const finishWithPos = (t1, t2) => {
        if (settled) return;
        settled = true;
        clearAll(t1, t2);
        resolve({
          lat: Number(bestPos.coords.latitude.toFixed(6)),
          lng: Number(bestPos.coords.longitude.toFixed(6)),
          accuracy: bestPos.coords.accuracy ? Math.round(bestPos.coords.accuracy) : null
        });
      };

      const settleTimer = setTimeout(() => {
        if (bestPos) {
          finishWithPos(settleTimer, hardTimer);
        }
      }, 3500);

      const hardTimer = setTimeout(() => {
        if (settled) return;
        if (bestPos) {
          finishWithPos(settleTimer, hardTimer);
          return;
        }
        clearAll(settleTimer, hardTimer);
        fallbackCoarse(
          (coords) => {
            if (!settled) { settled = true; resolve(coords); }
          },
          (err) => {
            if (!settled) { settled = true; reject(mapGeoError(err)); }
          }
        );
      }, 6500);

      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (!bestPos || (pos.coords.accuracy || 99999) < (bestPos.coords.accuracy || 99999)) {
            bestPos = pos;
          }
          if ((pos.coords.accuracy || 99999) <= 40) {
            finishWithPos(settleTimer, hardTimer);
          }
        },
        (err) => {
          if (bestPos) {
            finishWithPos(settleTimer, hardTimer);
            return;
          }
          clearAll(settleTimer, hardTimer);
          if (err?.code === 1) {
            if (!settled) { settled = true; reject(mapGeoError(err)); }
            return;
          }
          fallbackCoarse(
            (coords) => {
              if (!settled) { settled = true; resolve(coords); }
            },
            (err2) => {
              if (!settled) { settled = true; reject(mapGeoError(err2 || err)); }
            }
          );
        },
        opts
      );
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null
        });
      },
      (err) => {
        if (err?.code === 1) {
          reject(new Error('Location permission denied. Please allow GPS access or search by address.'));
        } else if (err?.code === 3) {
          reject(new Error('GPS request timed out. Please try again or enter your address.'));
        } else {
          reject(new Error('Unable to detect live GPS location. Please search by address.'));
        }
      },
      opts
    );
  });
}

export function getGoogleMapsDirectionsUrl({ lat, lng, address, name } = {}) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (Number.isFinite(numLat) && Number.isFinite(numLng) && (numLat !== 0 || numLng !== 0)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${numLat},${numLng}`)}`;
  }
  const dest = [address, name].filter(Boolean).join(' ').trim();
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
}

export function deduplicateAddress(rawAddress) {
  if (!rawAddress || typeof rawAddress !== 'string') return '';
  const parts = rawAddress
    .split(',')
    .map(p => p.trim())
    .filter(Boolean);
  const seen = new Set();
  const unique = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(part);
    }
  }
  return unique.join(', ');
}

const WEEKDAY_MAP = {
  sun: 'Sunday',
  sunday: 'Sunday',
  mon: 'Monday',
  monday: 'Monday',
  tue: 'Tuesday',
  tues: 'Tuesday',
  tuesday: 'Tuesday',
  wed: 'Wednesday',
  wednesday: 'Wednesday',
  thu: 'Thursday',
  thur: 'Thursday',
  thurs: 'Thursday',
  thursday: 'Thursday',
  fri: 'Friday',
  friday: 'Friday',
  sat: 'Saturday',
  saturday: 'Saturday'
};

export function parseWeeklyOffDays(weeklyOff) {
  if (!weeklyOff || typeof weeklyOff !== 'string') return [];
  const trimmed = weeklyOff.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'open 7 days') {
    return [];
  }
  const seen = new Set();
  const days = [];
  for (const raw of trimmed.split(',')) {
    const norm = WEEKDAY_MAP[raw.trim().toLowerCase()];
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      days.push(norm);
    }
  }
  return days;
}

export function isShopWeeklyOffToday(weeklyOff, date = new Date()) {
  const offDaysList = parseWeeklyOffDays(weeklyOff);
  const todayDayName = date.toLocaleDateString('en-US', { weekday: 'long' });
  const isOffToday = offDaysList.includes(todayDayName);
  return {
    isOffToday,
    todayDayName,
    offDaysList,
    formattedSummary: offDaysList.length > 0 ? `${offDaysList.map(d => d.slice(0, 3)).join(', ')} Off` : 'Open 7 Days'
  };
}

function hasDevanagari(str) {
  return /[\u0900-\u097F]/.test(String(str || ''));
}

function extractAddressParts(addr = {}, displayName = '', topName = '') {
  const state = addr.state || addr.state_district || '';
  const city =
    addr.city ||
    addr.town ||
    addr.municipality ||
    addr.county ||
    addr.district ||
    '';
  const pincode = addr.postcode || '';
  const locality =
    addr.suburb ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.village ||
    addr.residential ||
    addr.road ||
    '';

  const poiName =
    topName ||
    addr.leisure ||
    addr.park ||
    addr.amenity ||
    addr.tourism ||
    addr.attraction ||
    addr.shop ||
    addr.building ||
    addr.office ||
    addr.commercial ||
    addr.mall ||
    '';

  const road = addr.road && !hasDevanagari(addr.road) ? addr.road : '';
  const houseNo = addr.house_number || '';
  const streetParts = [
    houseNo,
    poiName && !hasDevanagari(poiName) ? poiName : '',
    road,
    locality && locality !== road && locality !== poiName && !hasDevanagari(locality) ? locality : ''
  ].filter(Boolean);

  const rawJoined =
    [...streetParts, city, state, pincode].filter((v) => v && !hasDevanagari(v)).join(', ') ||
    displayName;

  const fullAddress = deduplicateAddress(rawJoined);

  return { state, city, pincode, locality, road, houseNo, poiName, fullAddress };
}

export async function reverseGeocode(lat, lng) {
  const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&addressdetails=1&namedetails=1&accept-language=en`;
  const esriUrl = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?f=json&location=${encodeURIComponent(lng)},${encodeURIComponent(lat)}&langCode=en`;

  const [nomRes, esriRes] = await Promise.allSettled([
    fetchWithTimeout(nomUrl, { headers: { Accept: 'application/json', 'Accept-Language': 'en' } }, 4500)
      .then((r) => (r.ok ? r.json() : null)),
    fetchWithTimeout(esriUrl, { headers: { Accept: 'application/json' } }, 4500)
      .then((r) => (r.ok ? r.json() : null))
  ]);

  const nomData = nomRes.status === 'fulfilled' ? nomRes.value : null;
  const esriAddr = esriRes.status === 'fulfilled' ? esriRes.value?.address : null;

  if (!nomData && !esriAddr) {
    throw new Error('Could not resolve address from GPS coordinates.');
  }

  let parsed = { state: '', city: '', pincode: '', locality: '', road: '', houseNo: '', poiName: '', fullAddress: '' };
  if (nomData) {
    const enName = nomData?.namedetails?.['name:en'] || '';
    const rawTop = nomData?.name || '';
    const topName = enName && !hasDevanagari(enName)
      ? enName
      : (!hasDevanagari(rawTop) ? rawTop : '');
    parsed = extractAddressParts(nomData.address || {}, nomData.display_name || '', topName);
  }

  // Merge specific POI / street label from Esri if available (matches Satellite map)
  const esriLabel = esriAddr?.ShortLabel || esriAddr?.Address || '';
  const esriLocality = esriAddr?.Neighborhood || esriAddr?.District || '';
  const esriCity = esriAddr?.City || '';
  const esriState = esriAddr?.Region || '';
  const esriPin = esriAddr?.Postal || '';

  const finalState = parsed.state || esriState;
  const finalCity = parsed.city || esriCity;
  const finalPin = parsed.pincode || esriPin;
  const finalLocality = (!parsed.locality || hasDevanagari(parsed.locality))
    ? (esriLocality || esriCity || '')
    : parsed.locality;

  const extraEsriPrefix = (esriLabel && !hasDevanagari(esriLabel) &&
    !parsed.fullAddress.toLowerCase().includes(esriLabel.toLowerCase()))
    ? esriLabel
    : '';

  const mergedFull = deduplicateAddress(
    [extraEsriPrefix, parsed.fullAddress || [finalLocality, finalCity, finalState, finalPin].filter(Boolean).join(', ')]
      .filter((v) => v && !hasDevanagari(v))
      .join(', ')
  );

  return {
    state: finalState,
    city: finalCity,
    pincode: finalPin,
    locality: finalLocality,
    road: parsed.road || '',
    houseNo: parsed.houseNo,
    fullAddress: mergedFull
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 6500) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

export async function lookupIndianPincode(pincode) {
  const cleanPin = String(pincode || '').replace(/\D/g, '').slice(0, 6);
  if (cleanPin.length !== 6) return null;

  try {
    const res = await fetchWithTimeout(`https://api.postalpincode.in/pincode/${cleanPin}`, {}, 6500);
    if (res.ok) {
      const json = await res.json();
      const entry = Array.isArray(json) ? json[0] : null;
      if (entry?.Status === 'Success' && Array.isArray(entry.PostOffice) && entry.PostOffice.length > 0) {
        const first = entry.PostOffice[0];
        const state = first.State || '';
        const city = first.District || first.Division || '';
        const cityLower = city.toLowerCase();
        // Prioritize Head/Sub Post Office or main city name instead of alphabetical Branch Office (e.g. Babhani before Deoria)
        const sortedPOs = [...entry.PostOffice].sort((a, b) => {
          const score = (po) => {
            const name = String(po.Name || '').toLowerCase();
            const bt = String(po.BranchType || '').toLowerCase();
            let s = 0;
            if (name === cityLower || name.startsWith(cityLower)) s += 100;
            if (bt.includes('head post office')) s += 50;
            else if (bt.includes('sub post office')) s += 30;
            return s;
          };
          return score(b) - score(a);
        });
        const postOffices = sortedPOs.map((po) => ({
          locality: po.Name || '',
          city: po.District || po.Division || city,
          state: po.State || state,
          pincode: cleanPin
        })).filter((po) => po.locality);
        const localities = postOffices.map((po) => po.locality);
        // Resolve coordinates quickly in the background/with short timeout so Pincode doesn't hang
        let coords = null;
        try {
          const geo = await Promise.race([
            searchLocations({ pincode: cleanPin, city, state }),
            new Promise((resolve) => setTimeout(() => resolve([]), 2200))
          ]);
          if (geo.length > 0) coords = { lat: geo[0].lat, lng: geo[0].lng };
        } catch (e) { }
        return { pincode: cleanPin, state, city, localities, postOffices, coords };
      }
    }
  } catch (e) { }

  // Fallback to Nominatim if India Post API is unavailable
  const geo = await searchLocations({ pincode: cleanPin });
  if (geo.length > 0) {
    const postOffices = geo
      .filter((g) => g.locality && !/^\d{4,6}$/.test(String(g.locality).trim()))
      .map((g) => ({
        locality: g.locality,
        city: g.city || '',
        state: g.state || '',
        pincode: cleanPin
      }));
    return {
      pincode: cleanPin,
      state: geo[0].state || '',
      city: geo[0].city || '',
      localities: postOffices.map((p) => p.locality),
      postOffices,
      coords: { lat: geo[0].lat, lng: geo[0].lng }
    };
  }
  return null;
}

export async function fetchCityLocalities(city, state = '') {
  const cleanCity = String(city || '').trim();
  if (cleanCity.length < 3) return [];

  const seen = new Set();
  const list = [];
  const pushUnique = (item) => {
    const key = `${(item.locality || '').toLowerCase()}|${item.pincode || ''}`;
    if (!item.locality || seen.has(key)) return;
    seen.add(key);
    list.push(item);
  };

  try {
    const res = await fetch(`https://api.postalpincode.in/postoffice/${encodeURIComponent(cleanCity)}`);
    if (res.ok) {
      const json = await res.json();
      const entry = Array.isArray(json) ? json[0] : null;
      if (entry?.Status === 'Success' && Array.isArray(entry.PostOffice)) {
        for (const po of entry.PostOffice) {
          const poCity = po.District || po.Division || '';
          const poState = po.State || '';
          if (!isLocationFieldMatch(cleanCity, poCity) && !isLocationFieldMatch(cleanCity, po.Block || '')) {
            continue;
          }
          if (state.trim() && poState && !isLocationFieldMatch(state, poState)) {
            continue;
          }
          pushUnique({
            locality: po.Name || '',
            city: poCity || cleanCity,
            state: poState || state,
            pincode: po.Pincode || ''
          });
          if (list.length >= 24) break;
        }
      }
    }
  } catch (e) { }

  return list;
}

export function isLocationFieldMatch(entered, actual) {
  const a = String(entered || '').trim().toLowerCase();
  const b = String(actual || '').trim().toLowerCase();
  if (!a || !b) return true;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  // Common Delhi NCR / Gurgaon aliases
  if ((a.includes('delhi') && b.includes('delhi')) ||
      ((a.includes('gurgaon') || a.includes('gurugram')) && (b.includes('gurgaon') || b.includes('gurugram'))) ||
      ((a.includes('bengaluru') || a.includes('bangalore')) && (b.includes('bengaluru') || b.includes('bangalore')))) {
    return true;
  }
  return false;
}

export async function validatePincodeWithAddress({ pincode, city = '', state = '' }) {
  const cleanPin = String(pincode || '').replace(/\D/g, '').slice(0, 6);
  if (!cleanPin) return { valid: true, info: null };
  if (cleanPin.length !== 6) {
    return { valid: false, error: 'Please enter a valid 6-digit Pincode.', info: null };
  }
  const info = await lookupIndianPincode(cleanPin);
  if (!info) {
    return { valid: false, error: `Pincode ${cleanPin} was not found. Please check and enter a valid Indian pincode.`, info: null };
  }
  if (city.trim() && info.city && !isLocationFieldMatch(city, info.city)) {
    return {
      valid: false,
      error: `Pincode ${cleanPin} belongs to ${info.city}, ${info.state} — it does not match "${city.trim()}".`,
      info
    };
  }
  if (state.trim() && info.state && !isLocationFieldMatch(state, info.state)) {
    return {
      valid: false,
      error: `Pincode ${cleanPin} belongs to ${info.state} — it does not match "${state.trim()}".`,
      info
    };
  }
  return { valid: true, info };
}

export async function searchLocations({ query = '', state = '', city = '', pincode = '' } = {}) {
  const parts = [query, pincode, city, state, 'India']
    .map((p) => (p || '').trim())
    .filter(Boolean);

  if (parts.length <= 1) return [];

  const q = parts.join(', ');
  const photonParts = [query, city, state, pincode]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  const photonQ = photonParts.join(' ');

  const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&addressdetails=1&namedetails=1&accept-language=en&limit=6&q=${encodeURIComponent(q)}`;
  const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(photonQ)}&limit=6&lang=en&bbox=68.1,6.5,97.4,35.5`;

  const [nomRes, phoRes] = await Promise.allSettled([
    fetchWithTimeout(nominatimUrl, { headers: { Accept: 'application/json', 'Accept-Language': 'en' } }, 4500).then((r) => (r.ok ? r.json() : [])),
    fetchWithTimeout(photonUrl, { headers: { Accept: 'application/json', 'Accept-Language': 'en' } }, 4500).then((r) => (r.ok ? r.json() : null))
  ]);

  const combined = [];
  const seen = new Set();
  const pushUnique = (item) => {
    if (!item || !item.lat || !item.lng) return;
    if (hasDevanagari(item.locality) || hasDevanagari(item.city)) return;
    const key = `${item.lat.toFixed(3)}|${item.lng.toFixed(3)}|${(item.locality || item.city || '').toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    combined.push(item);
  };

  // 1. Photon prefix-autocomplete results (best for partial typing like "han", "ram", "gom")
  if (phoRes.status === 'fulfilled' && Array.isArray(phoRes.value?.features)) {
    for (const f of phoRes.value.features) {
      const coords = f?.geometry?.coordinates;
      const p = f?.properties || {};
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const lng = Number(Number(coords[0]).toFixed(6));
      const lat = Number(Number(coords[1]).toFixed(6));
      const locName = p.name || p.suburb || p.locality || p.district || p.street || '';
      const resolvedCity = p.city || p.county || p.state_district || '';
      const resolvedState = p.state || '';
      const resolvedPin = p.postcode || '';
      if (city.trim() && resolvedCity && !isLocationFieldMatch(city, resolvedCity)) {
        continue;
      }
      if (state.trim() && resolvedState && !isLocationFieldMatch(state, resolvedState)) {
        continue;
      }
      const dispParts = [locName, p.street && p.street !== locName ? p.street : '', resolvedCity, resolvedState, resolvedPin].filter(Boolean);
      const displayName = dispParts.join(', ');
      pushUnique({
        id: `pho-${p.osm_id || `${lat}-${lng}`}`,
        displayName,
        lat,
        lng,
        poiName: p.name && !hasDevanagari(p.name) ? p.name : '',
        areaName: [p.suburb, p.locality, p.street].find((v) => v && !hasDevanagari(v) && v !== p.name) || '',
        locality: locName,
        city: resolvedCity,
        state: resolvedState,
        pincode: resolvedPin,
        fullAddress: displayName
      });
    }
  }

  // 2. Nominatim exact/structured results
  if (nomRes.status === 'fulfilled' && Array.isArray(nomRes.value)) {
    const qLower = query.trim().toLowerCase();
    for (const item of nomRes.value) {
      const enName = item?.namedetails?.['name:en'] || '';
      const rawTop = item?.name || '';
      const topName = enName && !hasDevanagari(enName)
        ? enName
        : (!hasDevanagari(rawTop) ? rawTop : '');
      const parsed = extractAddressParts(item.address || {}, item.display_name || '', topName);
      if (hasDevanagari(parsed.locality) && enName && !hasDevanagari(enName)) {
        parsed.locality = enName;
      }
      // If the user searched for a POI/landmark (e.g. "hanuman mandir") and topName/poiName matches it,
      // show that POI name as the primary locality label instead of only the broader suburb ("Indra Nagar").
      const primaryPoi = parsed.poiName && !hasDevanagari(parsed.poiName) ? parsed.poiName : '';
      if (primaryPoi && (!qLower || primaryPoi.toLowerCase().includes(qLower) || !parsed.locality)) {
        parsed.locality = primaryPoi;
      }
      if (hasDevanagari(parsed.fullAddress)) {
        parsed.fullAddress = deduplicateAddress(
          [parsed.locality, parsed.city, parsed.state, parsed.pincode]
            .filter((v) => v && !hasDevanagari(v))
            .join(', ')
        );
      }
      const rawAreaCandidate = item.address?.suburb || item.address?.neighbourhood || item.address?.residential || item.address?.quarter || item.address?.road || '';
      const areaName = rawAreaCandidate && !hasDevanagari(rawAreaCandidate) ? rawAreaCandidate : '';
      pushUnique({
        id: String(item.place_id || `${item.lat}-${item.lon}`),
        displayName: hasDevanagari(item.display_name) ? parsed.fullAddress : (item.display_name || parsed.fullAddress),
        lat: Number(Number(item.lat).toFixed(6)),
        lng: Number(Number(item.lon).toFixed(6)),
        poiName: primaryPoi || topName || '',
        areaName,
        ...parsed
      });
    }
  }

  return combined.slice(0, 6);
}

export function calculateHaversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistance(km) {
  if (km == null || Number.isNaN(Number(km))) return '';
  const num = Number(km);
  if (num < 1) return `${Math.round(num * 1000)} m`;
  return `${num.toFixed(1)} km`;
}
