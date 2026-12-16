'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Layers } from 'lucide-react';

let leafletLoadPromise = null;

function loadLeafletFromCdn() {
  if (typeof window === 'undefined') return Promise.reject(new Error('SSR'));
  if (window.L) return Promise.resolve(window.L);
  if (leafletLoadPromise) return leafletLoadPromise;

  leafletLoadPromise = new Promise((resolve, reject) => {
    if (!document.getElementById('skipq-leaflet-css')) {
      const link = document.createElement('link');
      link.id = 'skipq-leaflet-css';
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    const existingScript = document.getElementById('skipq-leaflet-js');
    if (existingScript) {
      existingScript.addEventListener('load', () => resolve(window.L));
      existingScript.addEventListener('error', reject);
      return;
    }

    const script = document.createElement('script');
    script.id = 'skipq-leaflet-js';
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.onload = () => {
      if (window.L) resolve(window.L);
      else reject(new Error('Leaflet failed to initialize'));
    };
    script.onerror = () => reject(new Error('Failed to load map library'));
    document.body.appendChild(script);
  });

  return leafletLoadPromise;
}

export default function LocationPinMap({ lat, lng, onPinChange }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const layerGroupRef = useRef(null);
  const onPinChangeRef = useRef(onPinChange);
  onPinChangeRef.current = onPinChange;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mapStyle, setMapStyle] = useState('satellite'); // 'satellite' | 'street'

  const safeLat = Number(lat) || 26.8467;
  const safeLng = Number(lng) || 80.9462;

  const applyTileLayer = (L, map, style) => {
    if (!L || !map) return;
    if (layerGroupRef.current) {
      map.removeLayer(layerGroupRef.current);
      layerGroupRef.current = null;
    }

    if (style === 'satellite') {
      const sat = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { attribution: 'Esri', maxZoom: 19 }
      );
      const labels = L.tileLayer(
        'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 19, opacity: 0.9 }
      );
      const group = L.layerGroup([sat, labels]).addTo(map);
      layerGroupRef.current = group;
    } else {
      const street = L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
        { attribution: '&copy; OpenStreetMap &copy; CARTO', maxZoom: 19 }
      );
      const group = L.layerGroup([street]).addTo(map);
      layerGroupRef.current = group;
    }
  };

  useEffect(() => {
    let cancelled = false;

    loadLeafletFromCdn()
      .then((L) => {
        if (cancelled || !containerRef.current) return;
        setLoading(false);

        if (!mapRef.current) {
          const map = L.map(containerRef.current, {
            center: [safeLat, safeLng],
            zoom: 17,
            zoomControl: true
          });

          applyTileLayer(L, map, mapStyle);

          const pinIcon = L.divIcon({
            className: 'skipq-custom-pin',
            html: '<div style="position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center;"><div style="width:30px;height:30px;border-radius:9999px;background:#176B65;border:3px solid #ffffff;box-shadow:0 6px 16px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;"><div style="width:10px;height:10px;border-radius:9999px;background:#F2A15A;"></div></div></div>',
            iconSize: [34, 34],
            iconAnchor: [17, 17]
          });

          const marker = L.marker([safeLat, safeLng], {
            draggable: true,
            icon: pinIcon
          }).addTo(map);

          marker.on('dragend', () => {
            const pos = marker.getLatLng();
            if (typeof onPinChangeRef.current === 'function') {
              onPinChangeRef.current({
                lat: Number(pos.lat.toFixed(6)),
                lng: Number(pos.lng.toFixed(6))
              });
            }
          });

          map.on('click', (e) => {
            const { lat: clickLat, lng: clickLng } = e.latlng;
            marker.setLatLng([clickLat, clickLng]);
            if (typeof onPinChangeRef.current === 'function') {
              onPinChangeRef.current({
                lat: Number(clickLat.toFixed(6)),
                lng: Number(clickLng.toFixed(6))
              });
            }
          });

          mapRef.current = map;
          markerRef.current = marker;
          setTimeout(() => map.invalidateSize(), 150);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoading(false);
          setError(err?.message || 'Map could not load');
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Switch between Satellite & Street layers
  useEffect(() => {
    if (typeof window !== 'undefined' && window.L && mapRef.current) {
      applyTileLayer(window.L, mapRef.current, mapStyle);
    }
  }, [mapStyle]);

  // Recenter map & marker whenever parent coordinates update
  useEffect(() => {
    if (mapRef.current && markerRef.current && lat && lng) {
      const nextLat = Number(lat);
      const nextLng = Number(lng);
      if (!Number.isNaN(nextLat) && !Number.isNaN(nextLng)) {
        markerRef.current.setLatLng([nextLat, nextLng]);
        const targetZoom = Math.max(mapRef.current.getZoom() || 17, 18);
        mapRef.current.setView([nextLat, nextLng], targetZoom, { animate: true });
      }
    }
  }, [lat, lng]);

  // Cleanup map on unmount
  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
        layerGroupRef.current = null;
      }
    };
  }, []);

  if (error) {
    return (
      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-500 text-center">
        Interactive map unavailable right now.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#176B65]">
        <span className="flex items-center gap-1">
          <MapPin className="w-3.5 h-3.5 shrink-0" />
          <span>Tap map or drag pin to set exact shop location</span>
        </span>
        {lat && lng && (
          <span className="font-mono text-[10px] text-slate-500 shrink-0">
            {Number(lat).toFixed(4)}, {Number(lng).toFixed(4)}
          </span>
        )}
      </div>

      <div className="relative h-56 sm:h-64 w-full rounded-2xl overflow-hidden border border-[#DCE9E3] bg-[#F3F1E9] shadow-xs">
        {loading && (
          <div className="absolute inset-0 z-20 flex items-center justify-center gap-2 text-xs font-bold text-[#176B65] bg-[#F3F1E9]/85">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading map...</span>
          </div>
        )}

        {/* Realistic Satellite / Street Toggle */}
        <div className="absolute top-2.5 right-2.5 z-[400] flex items-center bg-white/95 backdrop-blur-xs rounded-xl p-0.5 border border-[#DCE9E3] shadow-sm">
          <button
            type="button"
            onClick={() => setMapStyle('satellite')}
            className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all cursor-pointer flex items-center gap-1 ${
              mapStyle === 'satellite'
                ? 'bg-[#176B65] text-white'
                : 'text-[#283B3D] hover:bg-slate-100'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>Satellite</span>
          </button>
          <button
            type="button"
            onClick={() => setMapStyle('street')}
            className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition-all cursor-pointer ${
              mapStyle === 'street'
                ? 'bg-[#176B65] text-white'
                : 'text-[#283B3D] hover:bg-slate-100'
            }`}
          >
            Street
          </button>
        </div>

        <div ref={containerRef} className="w-full h-full z-0" />
      </div>
    </div>
  );
}
