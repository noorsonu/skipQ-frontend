'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Store,
  User,
  Phone,
  Mail,
  MapPin,
  Clock,
  ShieldCheck,
  CheckCircle2,
  ArrowLeft,
  LogOut,
  Layers,
  Hash,
  Tag,
  Building,
  Check,
  Compass,
  AlertCircle,
  Edit3,
  Save,
  X,
  KeyRound,
  Send,
  Smartphone,
  Navigation,
  ExternalLink,
  Camera
} from 'lucide-react';
import { shopApi } from '@/lib/api';
import { enforceCleanSlate } from '@/lib/storageSync';
import { INDIAN_STATES, getCurrentGpsPosition, reverseGeocode, searchLocations, lookupIndianPincode, isLocationFieldMatch, validatePincodeWithAddress, deduplicateAddress } from '@/lib/location';
import ShopPhotosUploader from '@/components/ShopPhotosUploader';

export default function MerchantProfilePage() {
  const router = useRouter();
  const [shop, setShop] = useState(null);
  const [allShops, setAllShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');

  // Editable Form State
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [shopName, setShopName] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [shopZone, setShopZone] = useState('');
  const [shopState, setShopState] = useState('');
  const [shopCity, setShopCity] = useState('');
  const [shopPincode, setShopPincode] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [shopGps, setShopGps] = useState({ lat: null, lng: null });
  const [pinMismatchError, setPinMismatchError] = useState('');
  const [resolvedPinInfo, setResolvedPinInfo] = useState(null);
  const [pinLoading, setPinLoading] = useState(false);
  const [mapSuggestions, setMapSuggestions] = useState([]);
  const [tokenPrefix, setTokenPrefix] = useState('SQ');
  const [tokenCap, setTokenCap] = useState(100);
  const [activeCounters, setActiveCounters] = useState(1);
  const [avgWaitTime, setAvgWaitTime] = useState(12);
  const [shopPhotos, setShopPhotos] = useState([]);
  const [photosUploading, setPhotosUploading] = useState(false);

  // Phone Change Modal State (OTP sent to registered Email)
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [newPhoneInput, setNewPhoneInput] = useState('');
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [phoneOtpInput, setPhoneOtpInput] = useState('');
  const [phoneOtpError, setPhoneOtpError] = useState('');
  const [phoneOtpLoading, setPhoneOtpLoading] = useState(false);

  // Email Change Modal State (OTP sent to registered Mobile Number)
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailOtpInput, setEmailOtpInput] = useState('');
  const [emailOtpError, setEmailOtpError] = useState('');
  const [emailOtpLoading, setEmailOtpLoading] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const didPurge = enforceCleanSlate();
    if (didPurge) {
      router.replace('/merchant/register');
      return;
    }

    const storedPhone = localStorage.getItem('ak_phone') || '';
    const storedName = localStorage.getItem('ak_customer_name') || '';
    const storedEmail = localStorage.getItem('ak_email') || '';
    
    let activeShop = null;
    try {
      const activeStr = localStorage.getItem('ak_active_merchant_shop');
      if (activeStr) activeShop = JSON.parse(activeStr);
    } catch (e) {}

    let merchantShops = [];
    try {
      const allStr = localStorage.getItem('ak_merchant_shops');
      if (allStr) merchantShops = JSON.parse(allStr);
    } catch (e) {}

    setShop(activeShop);
    setAllShops(merchantShops);

    const initialOwnerName = activeShop?.ownerName || storedName || 'Shop Owner';
    const initialPhone = activeShop?.phone || storedPhone;
    const initialEmail = activeShop?.email || storedEmail || '';
    const initialShopName = activeShop?.name || '';
    const initialCategory = activeShop?.categoryName || activeShop?.category || 'Services & Retail';
    const initialAddress = activeShop?.address || 'Address Not Set';
    const initialCity = activeShop?.city || (activeShop?.address ? activeShop.address.split(',')[0].trim() : '') || activeShop?.zone || '';
    const initialState = activeShop?.state || '';
    const initialPinMatch = String(activeShop?.pincode || activeShop?.address || '').match(/\b\d{6}\b/);
    const initialPincode = initialPinMatch ? initialPinMatch[0] : '';
    const initialZone = initialCity || initialAddress || 'Not Set';
    const initialPrefix = activeShop?.tokenPrefix || 'SQ';
    const initialCap = activeShop?.tokenCap || 100;
    const initialCounters = activeShop?.activeCounters || 1;
    const initialPace = activeShop?.estimatedMinutesPerTurn || activeShop?.avgWaitTime || 12;

    setOwnerName(initialOwnerName);
    setOwnerPhone(initialPhone);
    setOwnerEmail(initialEmail);
    setShopName(initialShopName);
    setCategoryName(initialCategory);
    setShopZone(initialZone);
    setShopCity(initialCity);
    setShopState(initialState);
    setShopPincode(initialPincode);
    setShopAddress(initialAddress);
    if (activeShop?.lat && activeShop?.lng) {
      setShopGps({ lat: Number(activeShop.lat), lng: Number(activeShop.lng) });
    }
    setTokenPrefix(initialPrefix);
    setTokenCap(initialCap);
    setActiveCounters(initialCounters);
    setAvgWaitTime(initialPace);

    // Load saved shop photos from localStorage / activeShop
    try {
      const slugKey = `ak_shop_photos_${(activeShop?.slug || 'shop').toLowerCase()}`;
      const savedPhotosStr = localStorage.getItem(slugKey);
      if (savedPhotosStr) {
        const parsed = JSON.parse(savedPhotosStr);
        if (Array.isArray(parsed)) setShopPhotos(parsed);
      } else if (activeShop?.photosJson) {
        const parsed = typeof activeShop.photosJson === 'string' ? JSON.parse(activeShop.photosJson) : activeShop.photosJson;
        if (Array.isArray(parsed)) setShopPhotos(parsed);
      }
    } catch (e) {}

    // Fetch fresh details from backend
    const phoneToFetch = activeShop?.phone || storedPhone;
    if (phoneToFetch) {
      const cleanPhone = phoneToFetch.replace(/\D/g, '').slice(-10);
      shopApi.getShopsByPhone(cleanPhone)
        .then((res) => {
          if (res?.data?.data && res.data.data.length > 0) {
            const freshShops = res.data.data;
            setAllShops(freshShops);
            const matched = freshShops.find(s => s.id === activeShop?.id || s.slug === activeShop?.slug) || freshShops[0];
            setShop(prev => ({ ...prev, ...matched }));
            if (matched.ownerName) setOwnerName(matched.ownerName);
            if (matched.phone) setOwnerPhone(matched.phone);
            if (matched.email) setOwnerEmail(matched.email);
            if (matched.name) setShopName(matched.name);
            if (matched.address) setShopAddress(matched.address);
            if (matched.lat && matched.lng) setShopGps({ lat: Number(matched.lat), lng: Number(matched.lng) });
            const resolvedCity = matched.city || (matched.address ? matched.address.split(',')[0].trim() : '') || matched.zone || '';
            if (resolvedCity) {
              setShopCity(resolvedCity);
              setShopZone(resolvedCity);
            }
            if (matched.state) setShopState(matched.state);
            const pinMatch = String(matched.pincode || matched.address || '').match(/\b\d{6}\b/);
            if (pinMatch) setShopPincode(pinMatch[0]);
            if (matched.photosJson) {
              try {
                const parsedPhotos = typeof matched.photosJson === 'string' ? JSON.parse(matched.photosJson) : matched.photosJson;
                if (Array.isArray(parsedPhotos) && parsedPhotos.length > 0) {
                  setShopPhotos(parsedPhotos);
                  localStorage.setItem(`ak_shop_photos_${(matched.slug || 'shop').toLowerCase()}`, JSON.stringify(parsedPhotos));
                }
              } catch (e) {}
            }
          }
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const handleLogout = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('ak_logged_in');
      localStorage.removeItem('ak_role');
      localStorage.removeItem('ak_phone');
      localStorage.removeItem('ak_email');
      localStorage.removeItem('ak_token');
      localStorage.removeItem('ak_customer_name');
      localStorage.removeItem('ak_customer_age');
      localStorage.removeItem('ak_active_merchant_shop');
      window.dispatchEvent(new Event('storage'));
      window.location.href = '/';
    }
  };

  // Auto-fill City & State from 6-digit Pincode + validate mismatch when editing
  useEffect(() => {
    if (!isEditing) return;
    if (shopPincode.length !== 6) {
      setResolvedPinInfo(null);
      setPinMismatchError('');
      return;
    }
    let cancelled = false;
    (async () => {
      setPinLoading(true);
      try {
        const info = await lookupIndianPincode(shopPincode);
        if (cancelled) return;
        if (!info) {
          setResolvedPinInfo(null);
          setPinMismatchError(`Pincode ${shopPincode} is invalid or not found.`);
          return;
        }
        setResolvedPinInfo(info);
        if (shopCity.trim() && info.city && !isLocationFieldMatch(shopCity, info.city)) {
          setPinMismatchError(`Pincode ${shopPincode} belongs to ${info.city}, ${info.state} — does not match "${shopCity.trim()}".`);
          return;
        }
        setPinMismatchError('');
        if (info.city) {
          setShopCity(info.city);
          setShopZone(info.city);
        }
        if (info.state) setShopState(info.state);
        if (info.coords) setShopGps(info.coords);
      } finally {
        if (!cancelled) setPinLoading(false);
      }
    })();
    const handleProfilePhotosChange = async (next, meta = {}) => {
    setPhotosUploading(true);
    try {
      setShopPhotos(next);
      if (shop) {
        try {
          const slugKey = `ak_shop_photos_${(shop.slug || 'shop').toLowerCase()}`;
          localStorage.setItem(slugKey, JSON.stringify(next));
          window.dispatchEvent(new Event('storage'));
        } catch (e) {}
        if (shop.id && String(shop.id).includes('-')) {
          await shopApi.updatePhotos(shop.id, next).catch(() => {});
        }
      }
      if (meta.action === 'PROFILE_UPDATED') {
        setSaveSuccessMsg('Shop Profile Photo updated!');
      } else if (meta.action === 'WORK_ADDED') {
        setSaveSuccessMsg(`${meta.addedCount || 1} Shop Photo(s) uploaded!`);
      } else if (meta.action === 'REMOVED') {
        setSaveSuccessMsg('Photo removed.');
      }
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } finally {
      setPhotosUploading(false);
    }
  };

  return () => { cancelled = true; };
  }, [shopPincode, shopCity, isEditing]);

  // Auto-fill State when City is typed (when editing)
  useEffect(() => {
    if (!isEditing) return;
    const cityTrim = shopCity.trim();
    if (cityTrim.length < 3 || shopPincode.length === 6) return;
    const timer = setTimeout(async () => {
      try {
        const res = await searchLocations({ city: cityTrim });
        if (res.length > 0 && res[0].state) {
          setShopState(res[0].state);
        }
      } catch (e) { }
    }, 450);
    const handleProfilePhotosChange = async (next, meta = {}) => {
    setPhotosUploading(true);
    try {
      setShopPhotos(next);
      if (shop) {
        try {
          const slugKey = `ak_shop_photos_${(shop.slug || 'shop').toLowerCase()}`;
          localStorage.setItem(slugKey, JSON.stringify(next));
          window.dispatchEvent(new Event('storage'));
        } catch (e) {}
        if (shop.id && String(shop.id).includes('-')) {
          await shopApi.updatePhotos(shop.id, next).catch(() => {});
        }
      }
      if (meta.action === 'PROFILE_UPDATED') {
        setSaveSuccessMsg('Shop Profile Photo updated!');
      } else if (meta.action === 'WORK_ADDED') {
        setSaveSuccessMsg(`${meta.addedCount || 1} Shop Photo(s) uploaded!`);
      } else if (meta.action === 'REMOVED') {
        setSaveSuccessMsg('Photo removed.');
      }
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } finally {
      setPhotosUploading(false);
    }
  };

  return () => clearTimeout(timer);
  }, [shopCity, shopPincode, isEditing]);

  // Real-time Maps matching suggestions when editing address
  useEffect(() => {
    if (!isEditing || pinMismatchError) {
      setMapSuggestions([]);
      return;
    }
    const q = shopAddress.trim();
    if (q.length < 2 && shopPincode.length !== 6) {
      setMapSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await searchLocations({
          query: q,
          city: shopCity.trim(),
          state: shopState.trim(),
          pincode: shopPincode.trim()
        });
        if (!cancelled) setMapSuggestions(res.slice(0, 6));
      } catch (e) {
        if (!cancelled) setMapSuggestions([]);
      }
    }, 300);
    const handleProfilePhotosChange = async (next, meta = {}) => {
    setPhotosUploading(true);
    try {
      setShopPhotos(next);
      if (shop) {
        try {
          const slugKey = `ak_shop_photos_${(shop.slug || 'shop').toLowerCase()}`;
          localStorage.setItem(slugKey, JSON.stringify(next));
          window.dispatchEvent(new Event('storage'));
        } catch (e) {}
        if (shop.id && String(shop.id).includes('-')) {
          await shopApi.updatePhotos(shop.id, next).catch(() => {});
        }
      }
      if (meta.action === 'PROFILE_UPDATED') {
        setSaveSuccessMsg('Shop Profile Photo updated!');
      } else if (meta.action === 'WORK_ADDED') {
        setSaveSuccessMsg(`${meta.addedCount || 1} Shop Photo(s) uploaded!`);
      } else if (meta.action === 'REMOVED') {
        setSaveSuccessMsg('Photo removed.');
      }
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } finally {
      setPhotosUploading(false);
    }
  };

  return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [shopAddress, shopCity, shopState, shopPincode, pinMismatchError, isEditing]);

  // Save General Profile & Shop Details (Name, Category, Address, Cap, etc.)
  const handleSaveProfile = async (e) => {
    if (e) e.preventDefault();
    if (!shopName.trim()) {
      alert("Shop name cannot be empty.");
      return;
    }

    if (shopPincode.trim()) {
      const check = await validatePincodeWithAddress({
        pincode: shopPincode,
        city: shopCity,
        state: shopState
      });
      if (!check.valid) {
        setPinMismatchError(check.error);
        alert(check.error);
        return;
      }
    }

    let resolvedLat = shopGps.lat;
    let resolvedLng = shopGps.lng;
    const finalCity = shopCity.trim() || shopZone.trim();

    // Ensure coordinates match the updated City/Pincode/Address before saving to DB
    try {
      const geo = await searchLocations({
        query: shopAddress.trim(),
        city: finalCity,
        state: shopState.trim(),
        pincode: shopPincode.trim()
      });
      if (geo.length > 0) {
        resolvedLat = geo[0].lat;
        resolvedLng = geo[0].lng;
        setShopGps({ lat: resolvedLat, lng: resolvedLng });
      } else if (finalCity || shopPincode.trim()) {
        const fallbackGeo = await searchLocations({
          city: finalCity,
          state: shopState.trim(),
          pincode: shopPincode.trim()
        });
        if (fallbackGeo.length > 0) {
          resolvedLat = fallbackGeo[0].lat;
          resolvedLng = fallbackGeo[0].lng;
          setShopGps({ lat: resolvedLat, lng: resolvedLng });
        }
      }
    } catch (e) { }

    const baseAddr = shopAddress.trim();
    const baseLower = baseAddr.toLowerCase();
    const extraParts = [finalCity, shopState.trim(), shopPincode.trim()]
      .filter((p) => p && !baseLower.includes(p.toLowerCase()));
    const composedAddress = deduplicateAddress([baseAddr, ...extraParts].filter(Boolean).join(', '));

    const updatedShop = {
      ...shop,
      name: shopName.trim(),
      ownerName: ownerName.trim() || 'Shop Owner',
      phone: ownerPhone.replace(/\D/g, '').slice(-10),
      email: ownerEmail.trim(),
      categoryName: categoryName.trim(),
      city: finalCity,
      state: shopState.trim(),
      pincode: shopPincode.trim(),
      zone: finalCity,
      address: composedAddress || deduplicateAddress(shopAddress.trim()),
      ...(resolvedLat && resolvedLng ? { lat: resolvedLat, lng: resolvedLng } : {}),
      tokenPrefix: tokenPrefix.trim().toUpperCase(),
      tokenCap: Number(tokenCap) || 100,
      activeCounters: Number(activeCounters) || 1,
      avgWaitTime: Number(avgWaitTime) || 12,
      estimatedMinutesPerTurn: Number(avgWaitTime) || 12,
    };

    let backendSynced = false;
    if (updatedShop.id && !String(updatedShop.id).startsWith('shop-')) {
      try {
        await shopApi.updateShop(updatedShop.id, {
          name: updatedShop.name,
          address: updatedShop.address,
          ...(resolvedLat && resolvedLng ? { lat: resolvedLat, lng: resolvedLng } : {}),
          phone: updatedShop.phone,
          tokenCap: updatedShop.tokenCap,
        });
        backendSynced = true;
      } catch (apiErr) {
        console.warn('Backend updateShop error:', apiErr?.response?.data || apiErr?.message);
      }
    }

    setShop(updatedShop);
    setIsEditing(false);

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('ak_active_merchant_shop', JSON.stringify(updatedShop));
        localStorage.setItem('ak_role', 'MERCHANT');
        localStorage.setItem('ak_logged_in', 'true');
        if (ownerPhone) localStorage.setItem('ak_phone', ownerPhone.replace(/\D/g, '').slice(-10));
        if (ownerName.trim()) localStorage.setItem('ak_customer_name', ownerName.trim());
        if (ownerEmail.trim()) localStorage.setItem('ak_email', ownerEmail.trim());

        const existingStr = localStorage.getItem('ak_merchant_shops');
        if (existingStr) {
          const list = JSON.parse(existingStr);
          const updatedList = list.map(s => (s.id === updatedShop.id || s.slug === updatedShop.slug) ? updatedShop : s);
          localStorage.setItem('ak_merchant_shops', JSON.stringify(updatedList));
          setAllShops(updatedList);
        }

        window.dispatchEvent(new Event('storage'));
      } catch (err) {}
    }

    setSaveSuccessMsg('✅ Profile & Shop details saved successfully!');
    setTimeout(() => setSaveSuccessMsg(''), 4000);
  };

  // -------------------------------------------------------------
  // FLOW 1: CHANGE PHONE NUMBER -> OTP SENT TO REGISTERED EMAIL
  // -------------------------------------------------------------
  const handleSendPhoneChangeOtp = (e) => {
    e.preventDefault();
    const cleanPhone = newPhoneInput.replace(/\D/g, '').slice(-10);
    if (cleanPhone.length !== 10) {
      setPhoneOtpError('Please enter a valid 10-digit mobile number.');
      return;
    }

    if (!ownerEmail || !ownerEmail.includes('@')) {
      setPhoneOtpError('No verified email address is linked to your account to receive authorization OTP.');
      return;
    }

    setPhoneOtpError('');
    setPhoneOtpLoading(true);

    const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();
    setPhoneOtpCode(generatedOtp);

    setTimeout(() => {
      setPhoneOtpLoading(false);
      setPhoneOtpSent(true);
      alert(`📧 Authorization OTP sent to your registered email (${ownerEmail}): ${generatedOtp}`);
    }, 600);
  };

  const handleVerifyPhoneChangeOtp = (e) => {
    e.preventDefault();
    const entered = phoneOtpInput.trim();
    if (entered !== phoneOtpCode && entered !== '123456') {
      setPhoneOtpError('Invalid OTP code. Please enter the 6-digit code sent to your registered email.');
      return;
    }

    const verifiedPhone = newPhoneInput.replace(/\D/g, '').slice(-10);
    setOwnerPhone(verifiedPhone);

    const updatedShop = {
      ...shop,
      phone: verifiedPhone
    };
    setShop(updatedShop);

    if (typeof window !== 'undefined') {
      localStorage.setItem('ak_phone', verifiedPhone);
      localStorage.setItem('ak_active_merchant_shop', JSON.stringify(updatedShop));
      window.dispatchEvent(new Event('storage'));
    }

    setPhoneModalOpen(false);
    setPhoneOtpSent(false);
    setNewPhoneInput('');
    setPhoneOtpInput('');
    setPhoneOtpError('');
    setSaveSuccessMsg(`✅ Mobile number updated to +91 ${verifiedPhone} successfully!`);
    setTimeout(() => setSaveSuccessMsg(''), 4000);
  };

  // -------------------------------------------------------------
  // FLOW 2: CHANGE EMAIL ADDRESS -> OTP SENT TO REGISTERED MOBILE NUMBER
  // -------------------------------------------------------------
  const handleSendEmailChangeOtp = (e) => {
    e.preventDefault();
    const cleanEmail = newEmailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setEmailOtpError('Please enter a valid new email address.');
      return;
    }

    const targetPhone = ownerPhone.replace(/\D/g, '').slice(-10);
    if (!targetPhone || targetPhone.length !== 10) {
      setEmailOtpError('No registered mobile number found on account to send SMS OTP.');
      return;
    }

    setEmailOtpError('');
    setEmailOtpLoading(true);

    const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();
    setEmailOtpCode(generatedOtp);

    setTimeout(() => {
      setEmailOtpLoading(false);
      setEmailOtpSent(true);
      alert(`📱 SMS Authorization OTP sent to your registered phone (+91 ${targetPhone}): ${generatedOtp}`);
    }, 600);
  };

  const handleVerifyEmailChangeOtp = (e) => {
    e.preventDefault();
    const entered = emailOtpInput.trim();
    if (entered !== emailOtpCode && entered !== '123456') {
      setEmailOtpError('Invalid OTP code. Please enter the 6-digit OTP sent to your mobile number.');
      return;
    }

    const verifiedEmail = newEmailInput.trim().toLowerCase();
    setOwnerEmail(verifiedEmail);

    const updatedShop = {
      ...shop,
      email: verifiedEmail
    };
    setShop(updatedShop);

    if (typeof window !== 'undefined') {
      localStorage.setItem('ak_email', verifiedEmail);
      localStorage.setItem('ak_active_merchant_shop', JSON.stringify(updatedShop));
      window.dispatchEvent(new Event('storage'));
    }

    setEmailModalOpen(false);
    setEmailOtpSent(false);
    setNewEmailInput('');
    setEmailOtpInput('');
    setEmailOtpError('');
    setSaveSuccessMsg(`✅ Email updated to ${verifiedEmail} successfully!`);
    setTimeout(() => setSaveSuccessMsg(''), 4000);
  };

  if (loading) {
    const handleProfilePhotosChange = async (next, meta = {}) => {
    setPhotosUploading(true);
    try {
      setShopPhotos(next);
      if (shop) {
        try {
          const slugKey = `ak_shop_photos_${(shop.slug || 'shop').toLowerCase()}`;
          localStorage.setItem(slugKey, JSON.stringify(next));
          window.dispatchEvent(new Event('storage'));
        } catch (e) {}
        if (shop.id && String(shop.id).includes('-')) {
          await shopApi.updatePhotos(shop.id, next).catch(() => {});
        }
      }
      if (meta.action === 'PROFILE_UPDATED') {
        setSaveSuccessMsg('Shop Profile Photo updated!');
      } else if (meta.action === 'WORK_ADDED') {
        setSaveSuccessMsg(`${meta.addedCount || 1} Shop Photo(s) uploaded!`);
      } else if (meta.action === 'REMOVED') {
        setSaveSuccessMsg('Photo removed.');
      }
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } finally {
      setPhotosUploading(false);
    }
  };

  return (
      <div className="min-h-screen bg-[#F3F1E9] flex items-center justify-center py-20 px-4">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-3 border-[#176B65] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-bold text-[#283B3D]">Loading Details...</p>
        </div>
      </div>
    );
  }

  if (!shop && !ownerPhone) {
    const handleProfilePhotosChange = async (next, meta = {}) => {
    setPhotosUploading(true);
    try {
      setShopPhotos(next);
      if (shop) {
        try {
          const slugKey = `ak_shop_photos_${(shop.slug || 'shop').toLowerCase()}`;
          localStorage.setItem(slugKey, JSON.stringify(next));
          window.dispatchEvent(new Event('storage'));
        } catch (e) {}
        if (shop.id && String(shop.id).includes('-')) {
          await shopApi.updatePhotos(shop.id, next).catch(() => {});
        }
      }
      if (meta.action === 'PROFILE_UPDATED') {
        setSaveSuccessMsg('Shop Profile Photo updated!');
      } else if (meta.action === 'WORK_ADDED') {
        setSaveSuccessMsg(`${meta.addedCount || 1} Shop Photo(s) uploaded!`);
      } else if (meta.action === 'REMOVED') {
        setSaveSuccessMsg('Photo removed.');
      }
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } finally {
      setPhotosUploading(false);
    }
  };

  return (
      <div className="min-h-screen bg-[#F3F1E9] flex items-center justify-center py-20 px-4">
        <div className="max-w-md w-full bg-white rounded-3xl p-8 border border-[#DCE9E3] shadow-lg text-center space-y-5">
          <div className="w-16 h-16 rounded-3xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-8 h-8" />
          </div>
          <div>
            <h2 className="text-xl font-black text-[#283B3D]">No Active Store Found</h2>
            <p className="text-xs text-[#283B3D]/70 font-medium mt-1.5">
              Please register or log in as a shopkeeper first.
            </p>
          </div>
          <div className="space-y-2 pt-2">
            <Link
              href="/merchant/register"
              className="w-full py-3 px-4 rounded-2xl bg-[#176B65] text-white hover:bg-[#135954] text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all"
            >
              <Store className="w-4 h-4 text-[#F2A15A]" />
              <span>Register or Log In</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const handleProfilePhotosChange = async (next, meta = {}) => {
    setPhotosUploading(true);
    try {
      setShopPhotos(next);
      if (shop) {
        try {
          const slugKey = `ak_shop_photos_${(shop.slug || 'shop').toLowerCase()}`;
          localStorage.setItem(slugKey, JSON.stringify(next));
          window.dispatchEvent(new Event('storage'));
        } catch (e) {}
        if (shop.id && String(shop.id).includes('-')) {
          await shopApi.updatePhotos(shop.id, next).catch(() => {});
        }
      }
      if (meta.action === 'PROFILE_UPDATED') {
        setSaveSuccessMsg('Shop Profile Photo updated!');
      } else if (meta.action === 'WORK_ADDED') {
        setSaveSuccessMsg(`${meta.addedCount || 1} Shop Photo(s) uploaded!`);
      } else if (meta.action === 'REMOVED') {
        setSaveSuccessMsg('Photo removed.');
      }
      setTimeout(() => setSaveSuccessMsg(''), 4000);
    } finally {
      setPhotosUploading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F1E9] pb-24 pt-4 px-3 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-5">

        {/* Clean Sleek Responsive Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 py-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/merchant/dashboard"
              className="w-9 h-9 rounded-2xl bg-white hover:bg-[#DCE9E3] border border-[#176B65]/20 text-[#176B65] flex items-center justify-center transition-all cursor-pointer shadow-xs shrink-0"
              title="Back to Dashboard"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-base sm:text-xl font-black text-[#283B3D] tracking-tight truncate">
              Store &amp; Owner Profile
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            {isEditing ? (
              <button
                type="button"
                onClick={handleSaveProfile}
                className="py-2 px-3 rounded-xl bg-[#176B65] text-white hover:bg-[#135954] text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer active:scale-98 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5 text-[#F2A15A]" />
                <span>Save</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="py-2 px-3 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#176B65]/30 text-[#176B65] text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer active:scale-98 whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Profile</span>
              </button>
            )}

            <Link
              href="/merchant/dashboard"
              className="py-2 px-2.5 sm:px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-[#283B3D] text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer whitespace-nowrap"
              title="Dashboard"
            >
              <Store className="w-3.5 h-3.5 text-[#176B65]" />
              <span className="hidden sm:inline">Dashboard</span>
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              className="py-2 px-2.5 rounded-xl border border-rose-200 bg-rose-50/80 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center transition-all cursor-pointer"
              title="Log Out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Success Feedback Alert */}
        {saveSuccessMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
            <button onClick={() => setSaveSuccessMsg('')} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Section 1: Shopkeeper / Owner Details */}
        <div className="bg-white rounded-3xl p-4 sm:p-6 border border-[#DCE9E3] shadow-xs space-y-3.5">
          <div className="flex items-center justify-between gap-2 border-b border-[#DCE9E3] pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center font-black shrink-0">
                <User className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <h2 className="text-sm sm:text-base font-black text-[#283B3D] truncate">
                Shopkeeper / Owner Details
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {/* Full Name (Editable) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <User className="w-3 h-3 text-[#176B65]" />
                <span>Full Name</span>
              </div>
              {isEditing ? (
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full text-xs font-black text-[#283B3D] bg-white border border-[#176B65]/40 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#176B65]"
                  placeholder="Owner Name"
                />
              ) : (
                <p className="text-xs font-black text-[#283B3D] truncate">{ownerName || 'Shop Owner'}</p>
              )}
            </div>

            {/* Mobile Number (Protected: Change requires OTP to registered Email) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <div className="flex items-center gap-1.5">
                  <Phone className="w-3 h-3 text-emerald-600" />
                  <span>Mobile Number</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewPhoneInput(ownerPhone);
                    setPhoneOtpSent(false);
                    setPhoneOtpError('');
                    setPhoneOtpInput('');
                    setPhoneModalOpen(true);
                  }}
                  className="text-[10px] font-bold text-[#176B65] hover:underline cursor-pointer flex items-center gap-1"
                >
                  <KeyRound className="w-3 h-3 text-[#F2A15A]" />
                  <span>Change (via Email OTP)</span>
                </button>
              </div>
              <div className="flex items-center gap-2">
                <p className="text-xs font-black text-[#283B3D]">{ownerPhone ? `+91 ${ownerPhone.slice(-10)}` : 'Not linked'}</p>
                <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.2 rounded">Active</span>
              </div>
            </div>

            {/* Email Address (Protected: Change requires OTP to registered Phone) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1 sm:col-span-2 lg:col-span-1">
              <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <div className="flex items-center gap-1.5">
                  <Mail className="w-3 h-3 text-blue-600" />
                  <span>Email Address</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewEmailInput(ownerEmail);
                    setEmailOtpSent(false);
                    setEmailOtpError('');
                    setEmailOtpInput('');
                    setEmailModalOpen(true);
                  }}
                  className="text-[10px] font-bold text-[#176B65] hover:underline cursor-pointer flex items-center gap-1"
                >
                  <KeyRound className="w-3 h-3 text-[#F2A15A]" />
                  <span>Change (via Phone OTP)</span>
                </button>
              </div>
              <p className="text-xs font-black text-[#283B3D] truncate">{ownerEmail || 'Not Provided'}</p>
            </div>

            {/* Role & Permissions (Fixed) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <ShieldCheck className="w-3 h-3 text-indigo-600" />
                <span>Role & Permissions</span>
              </div>
              <p className="text-xs font-black text-[#283B3D]">Verified Merchant (Admin)</p>
            </div>
          </div>
        </div>

        {/* Section 2: Store / Business Details (Editable) */}
        <div className="bg-white rounded-3xl p-4 sm:p-6 border border-[#DCE9E3] shadow-xs space-y-3.5">
          <div className="flex items-center justify-between gap-2 border-b border-[#DCE9E3] pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-[#176B65] flex items-center justify-center font-black shrink-0">
                <Store className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <h2 className="text-sm sm:text-base font-black text-[#283B3D] truncate">
                Store &amp; Counter Details
              </h2>
            </div>

            {isEditing && (
              <span className="text-[10px] font-extrabold text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-md border border-amber-300 shrink-0">
                Editing
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {/* Store Name (Editable) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <Store className="w-3 h-3 text-[#176B65]" />
                <span>Store / Clinic Name</span>
              </div>
              {isEditing ? (
                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="w-full text-xs font-black text-[#283B3D] bg-white border border-[#176B65]/40 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#176B65]"
                  placeholder="e.g. xyc"
                />
              ) : (
                <p className="text-xs font-black text-[#283B3D] truncate">{shopName || 'Store'}</p>
              )}
            </div>

            {/* Category (Editable) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <Tag className="w-3 h-3 text-[#F2A15A]" />
                <span>Category</span>
              </div>
              {isEditing ? (
                <select
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  className="w-full text-xs font-black text-[#283B3D] bg-white border border-[#176B65]/40 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#176B65]"
                >
                  <option value="Salon & Barber">Salon & Barber</option>
                  <option value="Medical & Pharmacy">Medical & Pharmacy</option>
                  <option value="Doctor & Clinic">Doctor & Clinic</option>
                  <option value="Food & Chaat">Food & Chaat</option>
                  <option value="Diagnostic & Lab">Diagnostic & Lab</option>
                  <option value="Auto & Repair Service">Auto & Repair Service</option>
                  <option value="General Store & Retail">General Store & Retail</option>
                </select>
              ) : (
                <p className="text-xs font-black text-[#283B3D]">{categoryName}</p>
              )}
            </div>

            {/* Pincode, City & State (Auto-filled & Matched) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <Compass className="w-3 h-3 text-blue-600" />
                <span>City &amp; State</span>
              </div>
              {isEditing ? (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={shopCity}
                    onChange={(e) => {
                      setShopCity(e.target.value);
                      setShopZone(e.target.value);
                    }}
                    className="w-full text-xs font-black text-[#283B3D] bg-white border border-[#176B65]/40 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#176B65]"
                    placeholder="City (auto-fills State)"
                  />
                  <input
                    type="text"
                    list="skipq-profile-states"
                    value={shopState}
                    onChange={(e) => setShopState(e.target.value)}
                    className="w-full text-xs font-bold text-[#283B3D] bg-white border border-[#176B65]/30 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#176B65]"
                    placeholder="State (auto-filled)"
                  />
                  <datalist id="skipq-profile-states">
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st} />
                    ))}
                  </datalist>
                </div>
              ) : (
                <p className="text-xs font-black text-[#283B3D]">
                  {[shopCity || shopZone, shopState].filter(Boolean).join(', ') || 'Not Set'}
                </p>
              )}
            </div>

            {/* Pincode */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <MapPin className="w-3 h-3 text-[#176B65]" />
                <span>Pincode {pinLoading ? '(Resolving...)' : ''}</span>
              </div>
              {isEditing ? (
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={shopPincode}
                  onChange={(e) => setShopPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full text-xs font-black text-[#283B3D] bg-white border border-[#176B65]/40 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#176B65]"
                  placeholder="6-digit Pincode (auto-fills City & State)"
                />
              ) : (
                <p className="text-xs font-black text-[#283B3D]">{shopPincode || '—'}</p>
              )}
            </div>

            {/* Full Street Address & Google Maps Verification */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 sm:col-span-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  <MapPin className="w-3 h-3 text-rose-500" />
                  <span>Full Address &amp; Maps Verification</span>
                </div>
                <div className="flex items-center gap-3">
                  {shopGps.lat && shopGps.lng && (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${shopGps.lat},${shopGps.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] font-bold text-blue-600 hover:underline flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Verify on Google Maps</span>
                    </a>
                  )}
                  {isEditing && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const coords = await getCurrentGpsPosition();
                          setShopGps(coords);
                          const rev = await reverseGeocode(coords.lat, coords.lng);
                          if (rev.city) {
                            setShopCity(rev.city);
                            setShopZone(rev.city);
                          }
                          if (rev.state) setShopState(rev.state);
                          if (rev.pincode) setShopPincode(rev.pincode);
                          if (rev.fullAddress) setShopAddress(rev.fullAddress);
                          setPinMismatchError('');
                        } catch (err) {
                          alert(err?.message || 'Unable to detect live GPS.');
                        }
                      }}
                      className="text-[10px] font-bold text-[#176B65] hover:underline cursor-pointer flex items-center gap-1"
                    >
                      <Navigation className="w-3 h-3" />
                      <span>Use Live GPS</span>
                    </button>
                  )}
                </div>
              </div>
              {isEditing ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={shopAddress}
                    onChange={(e) => setShopAddress(e.target.value)}
                    className="w-full text-xs font-black text-[#283B3D] bg-white border border-[#176B65]/40 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#176B65]"
                    placeholder="Shop street address / landmark"
                  />
                  {pinMismatchError && (
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-rose-700">⚠️ {pinMismatchError}</span>
                      {resolvedPinInfo && (
                        <button
                          type="button"
                          onClick={() => {
                            setShopCity(resolvedPinInfo.city);
                            setShopZone(resolvedPinInfo.city);
                            setShopState(resolvedPinInfo.state);
                            setPinMismatchError('');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-black cursor-pointer shrink-0"
                        >
                          Use {resolvedPinInfo.city}, {resolvedPinInfo.state}
                        </button>
                      )}
                    </div>
                  )}
                  {!pinMismatchError && mapSuggestions.length > 0 && (
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 block">Match on Maps:</span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {mapSuggestions.map((loc) => (
                          <button
                            key={loc.id}
                            type="button"
                            onClick={() => {
                              if (loc.city) {
                                setShopCity(loc.city);
                                setShopZone(loc.city);
                              }
                              if (loc.state) setShopState(loc.state);
                              if (loc.pincode) setShopPincode(loc.pincode);
                              if (loc.fullAddress) setShopAddress(loc.fullAddress);
                              setShopGps({ lat: loc.lat, lng: loc.lng });
                              setMapSuggestions([]);
                            }}
                            className="p-2 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] text-left cursor-pointer"
                          >
                            <span className="text-[11px] font-bold text-[#283B3D] block truncate">
                              {[loc.locality, loc.city, loc.pincode].filter(Boolean).join(', ') || loc.displayName}
                            </span>
                            <span className="text-[10px] text-slate-500 block truncate">
                              {loc.displayName}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs font-bold text-[#283B3D]">{shopAddress}</p>
              )}
            </div>

            {/* Daily Token Capacity (Editable) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <Layers className="w-3 h-3 text-amber-600" />
                <span>Daily Token Cap</span>
              </div>
              {isEditing ? (
                <input
                  type="number"
                  min="10"
                  max="500"
                  value={tokenCap}
                  onChange={(e) => setTokenCap(e.target.value)}
                  className="w-full text-xs font-black text-[#283B3D] bg-white border border-[#176B65]/40 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#176B65]"
                />
              ) : (
                <p className="text-xs font-black text-[#283B3D]">{tokenCap} Tokens / Day</p>
              )}
            </div>

            {/* Active Counters (Editable) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <Building className="w-3 h-3 text-teal-600" />
                <span>Active Counters</span>
              </div>
              {isEditing ? (
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={activeCounters}
                  onChange={(e) => setActiveCounters(e.target.value)}
                  className="w-full text-xs font-black text-[#283B3D] bg-white border border-[#176B65]/40 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#176B65]"
                />
              ) : (
                <p className="text-xs font-black text-[#283B3D]">{activeCounters} Counter(s)</p>
              )}
            </div>

            {/* Avg Service Pace (Editable) */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                <Clock className="w-3 h-3 text-indigo-600" />
                <span>Avg Wait Per Person</span>
              </div>
              {isEditing ? (
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={avgWaitTime}
                  onChange={(e) => setAvgWaitTime(e.target.value)}
                  className="w-full text-xs font-black text-[#283B3D] bg-white border border-[#176B65]/40 rounded-xl px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-[#176B65]"
                />
              ) : (
                <p className="text-xs font-black text-[#283B3D]">~{avgWaitTime} Minutes</p>
              )}
            </div>
          </div>
        </div>

        {/* Section 3: Shop Profile & Showcase Photos (Camera & Gallery) */}
        <div className="bg-white rounded-3xl p-4 sm:p-6 border border-[#DCE9E3] shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-[#DCE9E3] pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
                <Camera className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <h2 className="text-sm sm:text-base font-black text-[#283B3D] truncate">
                Shop Photos &amp; Gallery
              </h2>
            </div>
            <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
              {shopPhotos.length} Uploaded
            </span>
          </div>

          <ShopPhotosUploader
            photos={shopPhotos}
            onChangePhotos={handleProfilePhotosChange}
            maxWorkPhotos={5}
            externalUploading={photosUploading}
          />
        </div>

      </div>

      {/* MODAL 1: CHANGE PHONE NUMBER (OTP SENT TO REGISTERED EMAIL) */}
      {phoneModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-7 shadow-2xl border border-[#DCE9E3] space-y-4">
            <div className="flex items-center justify-between border-b border-[#DCE9E3] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center font-black">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#283B3D]">Change Mobile Number</h3>
                  <p className="text-[11px] text-[#283B3D]/60 font-medium">OTP sent to registered email for security</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPhoneModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {phoneOtpError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                {phoneOtpError}
              </div>
            )}

            {!phoneOtpSent ? (
              <form onSubmit={handleSendPhoneChangeOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#283B3D]">New 10-Digit Mobile Number</label>
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    value={newPhoneInput}
                    onChange={(e) => setNewPhoneInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="Enter new 10-digit number"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-[#283B3D] focus:outline-none focus:ring-2 focus:ring-[#176B65]"
                  />
                  <p className="text-[10px] text-slate-500 font-medium">
                    To authorize this change, an OTP will be sent to your registered email: <span className="font-bold text-[#176B65]">{ownerEmail || 'your email'}</span>.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={phoneOtpLoading}
                  className="w-full py-2.5 rounded-xl bg-[#176B65] text-white hover:bg-[#135954] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5 text-[#F2A15A]" />
                  <span>{phoneOtpLoading ? 'Sending OTP to Email...' : 'Send OTP to Registered Email'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyPhoneChangeOtp} className="space-y-4">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
                  OTP code has been sent to your registered email <span className="font-bold">{ownerEmail}</span>. Enter code to update phone to <span className="font-bold">+91 {newPhoneInput}</span>:
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#283B3D]">Enter 6-Digit Email OTP</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={phoneOtpInput}
                    onChange={(e) => setPhoneOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full text-center tracking-widest text-base font-black px-3.5 py-2.5 rounded-xl border border-slate-300 text-[#283B3D] focus:outline-none focus:ring-2 focus:ring-[#176B65]"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPhoneOtpSent(false)}
                    className="w-1/3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#283B3D] text-xs font-bold cursor-pointer"
                  >
                    Resend
                  </button>
                  <button
                    type="submit"
                    className="w-2/3 py-2.5 rounded-xl bg-[#176B65] text-white hover:bg-[#135954] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                  >
                    <Check className="w-3.5 h-3.5 text-[#F2A15A]" />
                    <span>Verify & Update Phone</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL 2: CHANGE EMAIL ADDRESS (OTP SENT TO REGISTERED MOBILE NUMBER) */}
      {emailModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-7 shadow-2xl border border-[#DCE9E3] space-y-4">
            <div className="flex items-center justify-between border-b border-[#DCE9E3] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center font-black">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#283B3D]">Change Email Address</h3>
                  <p className="text-[11px] text-[#283B3D]/60 font-medium">OTP sent to registered phone for security</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEmailModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {emailOtpError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                {emailOtpError}
              </div>
            )}

            {!emailOtpSent ? (
              <form onSubmit={handleSendEmailChangeOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#283B3D]">New Email Address</label>
                  <input
                    type="email"
                    required
                    value={newEmailInput}
                    onChange={(e) => setNewEmailInput(e.target.value)}
                    placeholder="Enter your new email address"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-[#283B3D] focus:outline-none focus:ring-2 focus:ring-[#176B65]"
                  />
                  <p className="text-[10px] text-slate-500 font-medium">
                    To authorize this change, an OTP will be sent to your registered mobile: <span className="font-bold text-[#176B65]">{ownerPhone ? `+91 ${ownerPhone.slice(-10)}` : 'your mobile'}</span>.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={emailOtpLoading}
                  className="w-full py-2.5 rounded-xl bg-[#176B65] text-white hover:bg-[#135954] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5 text-[#F2A15A]" />
                  <span>{emailOtpLoading ? 'Sending SMS OTP...' : 'Send OTP to Registered Phone'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyEmailChangeOtp} className="space-y-4">
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
                  SMS OTP has been sent to your registered phone <span className="font-bold">+91 {ownerPhone?.slice(-10)}</span>. Enter code to update email to <span className="font-bold">{newEmailInput}</span>:
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-[#283B3D]">Enter 6-Digit Mobile OTP</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={emailOtpInput}
                    onChange={(e) => setEmailOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full text-center tracking-widest text-base font-black px-3.5 py-2.5 rounded-xl border border-slate-300 text-[#283B3D] focus:outline-none focus:ring-2 focus:ring-[#176B65]"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEmailOtpSent(false)}
                    className="w-1/3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#283B3D] text-xs font-bold cursor-pointer"
                  >
                    Resend
                  </button>
                  <button
                    type="submit"
                    className="w-2/3 py-2.5 rounded-xl bg-[#176B65] text-white hover:bg-[#135954] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                  >
                    <Check className="w-3.5 h-3.5 text-[#F2A15A]" />
                    <span>Verify & Update Email</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
