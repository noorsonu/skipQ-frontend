'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin } from 'lucide-react';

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
  const onPinChangeRef = useRef(onPinChange);
  onPinChangeRef.current = onPinChange;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const safeLat = Number(lat) || 26.8467;
  const safeLng = Number(lng) || 80.9462;

  useEffect(() => {
    let cancelled = false;

    loadLeafletFromCdn()
      .then((L) => {
        if (cancelled || !containerRef.current) return;
        setLoading(false);

        if (!mapRef.current) {
          const map = L.map(containerRef.current, {
            center: [safeLat, safeLng],
            zoom: 16,
            zoomControl: true
          });

          L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap',
            maxZoom: 19
          }).addTo(map);

          const pinIcon = L.divIcon({
            className: 'skipq-custom-pin',
            html: '<div style="width:28px;height:28px;border-radius:9999px;background:#176B65;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;border-radius:9999px;background:#F2A15A;"></div></div>',
            iconSize: [28, 28],
            iconAnchor: [14, 14]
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

  // Recenter map & marker whenever parent coordinates update
  useEffect(() => {
    if (mapRef.current && markerRef.current && lat && lng) {
      const nextLat = Number(lat);
      const nextLng = Number(lng);
      if (!Number.isNaN(nextLat) && !Number.isNaN(nextLng)) {
        markerRef.current.setLatLng([nextLat, nextLng]);
        mapRef.current.setView([nextLat, nextLng], mapRef.current.getZoom(), { animate: true });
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
    <div className="space-y-1.5">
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

      <div className="relative h-48 sm:h-56 w-full rounded-2xl overflow-hidden border border-[#DCE9E3] bg-[#F3F1E9]">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 text-xs font-bold text-[#176B65] bg-[#F3F1E9]/80">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading map...</span>
          </div>
        )}
        <div ref={containerRef} className="w-full h-full z-0" />
      </div>
    </div>
  );
}
