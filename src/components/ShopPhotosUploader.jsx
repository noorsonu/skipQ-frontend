"use client";

import React, { useRef, useState } from 'react';
import { Camera, Image as ImageIcon, Store, Trash2, Loader2 } from 'lucide-react';

/**
 * Compresses an uploaded image file to a lightweight JPEG data URL.
 */
export const compressImageFile = (file) => new Promise((resolve) => {
  try {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onabort = () => resolve(null);
    reader.onload = (ev) => {
      const rawUrl = ev?.target?.result;
      if (!rawUrl || typeof rawUrl !== 'string') {
        resolve(null);
        return;
      }
      const img = new window.Image();
      img.onload = () => {
        try {
          const encodeAt = (maxDim, quality) => {
            const scale = img.width > maxDim ? maxDim / img.width : 1;
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) return null;
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL('image/jpeg', quality);
          };
          let compressed = encodeAt(720, 0.72);
          if (compressed && compressed.length > 350000) {
            compressed = encodeAt(540, 0.58);
          }
          resolve(compressed || rawUrl);
        } catch {
          resolve(rawUrl);
        }
      };
      img.onerror = () => resolve(rawUrl.startsWith('data:image/') ? rawUrl : null);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  } catch {
    resolve(null);
  }
});

/**
 * Shared Shop Photos Uploader used in both Merchant Registration (optional) and Dashboard.
 * Supports separate Shop Profile Photo (1) and Work Showcase Photos (up to 5),
 * each with dedicated Camera (capture="environment") and Gallery buttons.
 */
export default function ShopPhotosUploader({
  photos = [],
  onChangePhotos,
  maxWorkPhotos = 5,
  optionalLabel = false,
  externalUploading = false,
  onFeedback
}) {
  const profileCameraRef = useRef(null);
  const profileGalleryRef = useRef(null);
  const workCameraRef = useRef(null);
  const workGalleryRef = useRef(null);

  const [internalUploading, setInternalUploading] = useState(false);
  const [localNotice, setLocalNotice] = useState('');

  const uploading = externalUploading || internalUploading;
  const profilePhoto = photos.find(p => p.type === 'PROFILE') || null;
  const workPhotos = photos.filter(p => p.type !== 'PROFILE');
  const remainingSlots = Math.max(0, maxWorkPhotos - workPhotos.length);

  const notify = (msg) => {
    setLocalNotice(msg);
    if (typeof onFeedback === 'function') onFeedback(msg);
    setTimeout(() => setLocalNotice(prev => (prev === msg ? '' : prev)), 4000);
  };

  const handleProfileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setInternalUploading(true);
    try {
      const dataUrl = await compressImageFile(file);
      if (!dataUrl) {
        notify('Could not read photo. Please choose a valid JPG/PNG image.');
        return;
      }
      const profileObj = {
        id: 'profile-' + Date.now(),
        type: 'PROFILE',
        url: dataUrl,
        dataUrl,
        caption: 'Shop Profile Photo',
        createdAt: new Date().toISOString()
      };
      const withoutOldProfile = photos.filter(p => p.type !== 'PROFILE');
      const next = [profileObj, ...withoutOldProfile];
      if (typeof onChangePhotos === 'function') {
        await onChangePhotos(next, { action: 'PROFILE_UPDATED' });
      }
    } finally {
      setInternalUploading(false);
    }
  };

  const handleWorkUpload = async (e) => {
    const rawFiles = Array.from(e.target.files || []);
    e.target.value = '';
    if (rawFiles.length === 0) return;

    if (remainingSlots <= 0) {
      notify(`Maximum ${maxWorkPhotos} showcase photos allowed. Remove one to add a new photo.`);
      return;
    }

    const files = rawFiles.slice(0, remainingSlots);
    const skippedForLimit = rawFiles.length - files.length;

    setInternalUploading(true);
    try {
      const results = await Promise.all(files.map(async (file, idx) => {
        const dataUrl = await compressImageFile(file);
        if (!dataUrl) return null;
        return {
          id: 'work-' + Date.now() + '-' + idx + '-' + Math.random().toString(36).slice(2, 6),
          type: 'WORK',
          url: dataUrl,
          dataUrl,
          caption: file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ') || 'Shop Showcase',
          createdAt: new Date().toISOString()
        };
      }));

      const uploadedObjs = results.filter(Boolean);
      if (uploadedObjs.length === 0) {
        notify('Could not load selected photo(s). Please choose valid JPG/PNG images.');
        return;
      }

      const next = [...uploadedObjs, ...photos];
      if (typeof onChangePhotos === 'function') {
        await onChangePhotos(next, {
          action: 'WORK_ADDED',
          addedCount: uploadedObjs.length,
          failedCount: files.length - uploadedObjs.length,
          skippedForLimit
        });
      }
      if (skippedForLimit > 0) {
        notify(`Added ${uploadedObjs.length} photo(s). Limit is ${maxWorkPhotos} showcase photos.`);
      }
    } finally {
      setInternalUploading(false);
    }
  };

  const handleRemovePhoto = async (id) => {
    const next = photos.filter(p => p.id !== id);
    if (typeof onChangePhotos === 'function') {
      await onChangePhotos(next, { action: 'REMOVED', removedId: id });
    }
  };

  return (
    <div className="space-y-4">
      {localNotice && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800">
          {localNotice}
        </div>
      )}

      {/* SECTION 1: SHOP PROFILE / COVER PHOTO */}
      <div className="p-4 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] flex flex-col sm:flex-row items-center gap-4">
        <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-white border-2 border-[#DCE9E3] shrink-0 flex items-center justify-center shadow-xs">
          {profilePhoto ? (
            <img
              src={profilePhoto.url || profilePhoto.dataUrl}
              alt="Shop Profile"
              className="w-full h-full object-cover"
            />
          ) : (
            <Store className="w-8 h-8 text-[#176B65]/50" />
          )}
        </div>

        <div className="flex-1 text-center sm:text-left space-y-2 min-w-0">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
            <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#DCE9E3] text-[#176B65]">
              Shop Profile Photo
            </span>
            {optionalLabel && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-[#DCE9E3] text-slate-500">
                Optional
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 font-medium">
            Shown on your shop card &amp; cover banner to customers.
          </p>

          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => profileCameraRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] disabled:opacity-60 text-white text-xs font-black shadow-xs cursor-pointer transition-all active:scale-95"
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              <span>Camera</span>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => profileGalleryRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#DCE9E3]/50 disabled:opacity-60 text-[#176B65] border border-[#176B65]/25 text-xs font-black cursor-pointer transition-all active:scale-95"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Gallery</span>
            </button>

            <input
              ref={profileCameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              onClick={(e) => { e.target.value = ''; }}
              onChange={handleProfileUpload}
              className="hidden"
            />
            <input
              ref={profileGalleryRef}
              type="file"
              accept="image/*"
              onClick={(e) => { e.target.value = ''; }}
              onChange={handleProfileUpload}
              className="hidden"
            />

            {profilePhoto && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => handleRemovePhoto(profilePhoto.id)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer transition-all"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 2: SHOP & WORK SHOWCASE PHOTOS (UP TO 5) */}
      <div className="p-4 rounded-2xl bg-[#F8FAF9] border border-dashed border-[#176B65]/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className="text-xs font-black uppercase tracking-wider text-[#176B65]">
                Shop &amp; Work Photos
              </h4>
              {optionalLabel && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-[#DCE9E3] text-slate-500">
                  Optional
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Add up to {maxWorkPhotos} photos of your shop interior, chairs, or work for customers.
            </p>
          </div>
          <span className="text-[11px] font-black px-2.5 py-1 rounded-full bg-[#DCE9E3]/70 text-[#176B65]">
            {workPhotos.length} / {maxWorkPhotos}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={uploading || remainingSlots <= 0}
            onClick={() => workCameraRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-black shadow-xs cursor-pointer transition-all active:scale-95"
          >
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
            <span>Take Photo (Camera)</span>
          </button>
          <button
            type="button"
            disabled={uploading || remainingSlots <= 0}
            onClick={() => workGalleryRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#DCE9E3]/50 disabled:opacity-50 disabled:cursor-not-allowed text-[#176B65] border border-[#176B65]/25 text-xs font-black cursor-pointer transition-all active:scale-95"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Choose from Gallery</span>
          </button>

          <input
            ref={workCameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            onClick={(e) => { e.target.value = ''; }}
            onChange={handleWorkUpload}
            className="hidden"
          />
          <input
            ref={workGalleryRef}
            type="file"
            multiple
            accept="image/*"
            onClick={(e) => { e.target.value = ''; }}
            onChange={handleWorkUpload}
            className="hidden"
          />
        </div>

        {workPhotos.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 pt-1">
            {workPhotos.map((photo, idx) => (
              <div
                key={photo.id || idx}
                className="group relative rounded-xl overflow-hidden border border-slate-200 bg-white shadow-2xs flex flex-col"
              >
                <div className="relative aspect-square w-full overflow-hidden bg-slate-100">
                  <img
                    src={photo.url || photo.dataUrl}
                    alt={photo.caption || `Work Photo ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => handleRemovePhoto(photo.id)}
                    className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-rose-600 text-white hover:bg-rose-700 shadow-md transition-all cursor-pointer"
                    title="Remove Photo"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <div className="px-2 py-1.5 bg-white">
                  <p className="text-[10px] font-bold text-[#283B3D] truncate" title={photo.caption}>
                    {photo.caption || `Photo #${idx + 1}`}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
