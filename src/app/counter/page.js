'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Store, Smartphone, Lock, ArrowRight, AlertCircle, Loader2 } from 'lucide-react';
import { shopApi } from '@/lib/api';

export default function StaffCounterLoginPage() {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleStaffLogin = async (e) => {
    e.preventDefault();
    setError('');
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    const cleanPin = pin.trim();

    if (cleanPhone.length !== 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (cleanPin.length !== 4) {
      setError('Please enter your 4-digit Chair PIN.');
      return;
    }

    setLoading(true);
    try {
      const res = await shopApi.staffLogin({ phone: cleanPhone, pin: cleanPin });
      const data = res?.data?.data;
      if (data?.shop?.slug && data?.chair?.id) {
        const slug = String(data.shop.slug).toLowerCase();
        if (typeof window !== 'undefined') {
          sessionStorage.setItem(`ak_counter_unlocked_${slug}`, data.chair.id);
          if (data.shop.stationsJson) {
            localStorage.setItem(`ak_shop_stations_${slug}`, data.shop.stationsJson);
          }
        }
        router.push(`/counter/${encodeURIComponent(slug)}?chair=${encodeURIComponent(data.chair.id)}`);
        return;
      }
      setError('Invalid mobile number or 4-digit PIN.');
    } catch (err) {
      // Fallback: check localStorage stations if testing locally on same browser
      if (typeof window !== 'undefined') {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith('ak_shop_stations_')) {
            try {
              const slug = key.replace('ak_shop_stations_', '');
              const list = JSON.parse(localStorage.getItem(key) || '[]');
              const matchIdx = Array.isArray(list)
                ? list.findIndex((s, idx) => {
                    const sp = String(s.staffPhone || '').replace(/\D/g, '').slice(-10);
                    const sPin = String(s.pin || (1001 + idx)).trim();
                    return s.active !== false && sp === cleanPhone && sPin === cleanPin;
                  })
                : -1;
              if (matchIdx >= 0) {
                const chair = list[matchIdx];
                sessionStorage.setItem(`ak_counter_unlocked_${slug}`, chair.id);
                router.push(`/counter/${encodeURIComponent(slug)}?chair=${encodeURIComponent(chair.id)}`);
                return;
              }
            } catch (e) { }
          }
        }
      }
      const msg = err?.response?.data?.message || 'Invalid staff mobile number or 4-digit PIN.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 border border-[#DCE9E3] shadow-sm space-y-5">
        <div className="text-center space-y-1.5">
          <div className="w-12 h-12 rounded-2xl bg-[#176B65]/10 text-[#176B65] flex items-center justify-center mx-auto">
            <Store className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-black text-[#283B3D]">Staff / Chair Login</h1>
          <p className="text-xs text-slate-500 font-medium">
            Sign in with the mobile number &amp; 4-digit PIN set by your shopkeeper
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleStaffLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#283B3D] mb-1.5">Staff Mobile Number</label>
            <div className="relative">
              <Smartphone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                maxLength={10}
                placeholder="10-digit mobile number"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl pl-10 pr-4 py-3 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#283B3D] mb-1.5">4-Digit Chair PIN</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                placeholder="e.g. 1001"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl pl-10 pr-4 py-3 text-sm font-black tracking-widest text-[#283B3D] focus:outline-none focus:border-[#176B65]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] disabled:opacity-60 text-white text-xs font-black flex items-center justify-center gap-2 cursor-pointer shadow-sm active:scale-98"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4 text-[#F2A15A]" />}
            <span>{loading ? 'Verifying...' : 'Open My Chair Counter'}</span>
          </button>
        </form>

        <div className="text-center pt-2 border-t border-slate-100">
          <Link
            href="/merchant/register?tab=login"
            className="text-xs font-bold text-[#176B65] hover:underline"
          >
            Are you the Shopkeeper / Owner? Sign In here →
          </Link>
        </div>
      </div>
    </div>
  );
}
