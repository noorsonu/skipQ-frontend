'use client';

import React, { useState, useEffect, useRef, use } from 'react';
import Link from 'next/link';
import {
  Store, Lock, CheckCircle2, Coffee, UserX, UserCheck,
  Volume2, Receipt, Clock, Users, LogOut, RefreshCw, AlertCircle,
  Plus, PhoneCall, MessageCircle, SkipForward, ArrowLeft,
  History, Search, IndianRupee, Calendar
} from 'lucide-react';
import { shopApi, queueApi } from '@/lib/api';

function getLocalDateKey(d = new Date()) {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dy = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
}

function getDateKeyDaysAgo(daysAgo = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return getLocalDateKey(d);
}

function formatDurationHuman(totalSec = 0) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${sec}s`;
}

function formatTimeOnly(isoStr) {
  if (!isoStr) return '';
  try {
    return new Date(isoStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return '';
  }
}

function formatDateShort(isoStr) {
  if (!isoStr) return '';
  try {
    return new Date(isoStr).toLocaleDateString([], { day: '2-digit', month: 'short' });
  } catch (e) {
    return '';
  }
}

function getDefaultChairPin(idx) {
  return String(1001 + idx);
}

function formatTimer(totalSec = 0) {
  const mins = Math.floor((Number(totalSec) || 0) / 60);
  const secs = Math.floor((Number(totalSec) || 0) % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatTokenNum(num) {
  const s = String(num || '01').replace(/\D/g, '');
  if (!s) return '01';
  return s.length === 1 ? `0${s}` : s;
}

function parseServiceSummary(rawService) {
  const raw = String(rawService || '').trim();
  if (!raw || raw === 'General Service') {
    return { cleanText: 'General Service', items: [], totalAmount: 0 };
  }
  const withoutMeta = raw
    .replace(/\s*•\s*Total:\s*₹\s*\d+(?:,\d+)*/gi, '')
    .replace(/\s*•\s*~\d+\s*m\b/gi, '')
    .trim();
  const items = withoutMeta.split(',').map((s) => s.trim()).filter(Boolean);
  let totalAmount = 0;
  items.forEach((item) => {
    const m = item.match(/₹\s*(\d+(?:,\d+)*)/);
    if (m) totalAmount += Number(m[1].replace(/,/g, '')) || 0;
  });
  return {
    cleanText: items.join(', ') || 'General Service',
    items,
    totalAmount
  };
}

export default function CounterStaffPage({ params }) {
  const resolvedParams = use(params);
  const slug = decodeURIComponent(resolvedParams?.slug || '').toLowerCase();

  const [shop, setShop] = useState(null);
  const [stations, setStations] = useState([]);
  const [selectedChairId, setSelectedChairId] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [unlockedChairId, setUnlockedChairId] = useState('');
  const [waitingQueue, setWaitingQueue] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState('');
  const [showAddSvc, setShowAddSvc] = useState(false);
  const [showSvcDropdown, setShowSvcDropdown] = useState(false);
  const [extraSvcName, setExtraSvcName] = useState('');
  const [extraSvcPrice, setExtraSvcPrice] = useState('');
  const [extraSvcDuration, setExtraSvcDuration] = useState('');
  const [activeTab, setActiveTab] = useState('COUNTER'); // COUNTER | HISTORY
  const [historyRange, setHistoryRange] = useState('TODAY'); // TODAY | YESTERDAY | 7D | 30D
  const [historySearch, setHistorySearch] = useState('');
  const [localHistory, setLocalHistory] = useState([]);
  const lastLocalMutationRef = useRef(0);
  const recentlyClearedIdsRef = useRef(new Set());
  const stationsRef = useRef([]);
  const tickCountRef = useRef(0);

  const stationsKey = `ak_shop_stations_${slug}`;
  const billingKey = `ak_ready_for_billing_${slug}`;
  const historyKey = `ak_chair_history_${slug}`;

  const loadLocalShopAndStations = () => {
    if (typeof window === 'undefined' || !slug) return;
    try {
      const hStr = localStorage.getItem(historyKey);
      if (hStr) {
        const parsedH = JSON.parse(hStr);
        if (Array.isArray(parsedH)) setLocalHistory(parsedH);
      }
    } catch (e) { }
    try {
      const activeStr = localStorage.getItem('ak_active_merchant_shop');
      if (activeStr) {
        const parsed = JSON.parse(activeStr);
        if ((parsed.slug || '').toLowerCase() === slug) {
          setShop(parsed);
        }
      }
    } catch (e) { }

    try {
      const stStr = localStorage.getItem(stationsKey);
      if (stStr) {
        const parsed = JSON.parse(stStr);
        if (Array.isArray(parsed)) {
          setStations(parsed);
        }
      }
    } catch (e) { }
  };

  const loadWaitingForShop = async (currentShop) => {
    const combined = [];
    const seen = new Set();

    if (currentShop?.id && String(currentShop.id).includes('-')) {
      try {
        const res = await queueApi.getShopTokens(currentShop.id);
        const list = res?.data?.data || [];
        list
          .filter((t) => {
            const st = String(t.status || '').toUpperCase();
            const key = String(t.id || t.tokenNumber);
            return st === 'WAITING' && !recentlyClearedIdsRef.current.has(key);
          })
          .forEach((t) => {
            const key = String(t.id || t.tokenNumber);
            if (!seen.has(key)) {
              seen.add(key);
              combined.push({
                ...t,
                service: t.selectedServices || t.customerPurpose || t.service || 'General Service'
              });
            }
          });
      } catch (e) { }
    }

    if (typeof window !== 'undefined') {
      try {
        const localStr = localStorage.getItem('ak_customer_tokens');
        const localList = localStr ? JSON.parse(localStr) : [];
        if (Array.isArray(localList)) {
          localList
            .filter((t) => {
              const tSlug = String(t.shopSlug || t.slug || '').toLowerCase();
              const matchesShop = tSlug === slug || (currentShop?.id && String(t.shopId) === String(currentShop.id));
              const key = String(t.id || t.tokenNumber);
              return matchesShop && String(t.status || '').toUpperCase() === 'WAITING' && !recentlyClearedIdsRef.current.has(key);
            })
            .forEach((t) => {
              const key = String(t.id || t.tokenNumber);
              if (!seen.has(key)) {
                seen.add(key);
                combined.push(t);
              }
            });
        }
      } catch (e) { }
    }

    combined.sort((a, b) => Number(a.tokenNumber || 0) - Number(b.tokenNumber || 0));
    setWaitingQueue(combined);
  };

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;

    const init = async () => {
      loadLocalShopAndStations();
      let resolvedShop = null;
      try {
        const res = await shopApi.getShopBySlug(slug);
        if (!cancelled && res?.data?.data) {
          resolvedShop = res.data.data;
          setShop(resolvedShop);
          if (resolvedShop.stationsJson) {
            try {
              const cloudStations = JSON.parse(resolvedShop.stationsJson);
              if (Array.isArray(cloudStations) && cloudStations.length > 0) {
                setStations(cloudStations);
                localStorage.setItem(stationsKey, JSON.stringify(cloudStations));
              }
            } catch (e) { }
          }
        }
      } catch (e) { }

      if (!cancelled) {
        await loadWaitingForShop(resolvedShop);
        setLoading(false);
      }

      if (typeof window !== 'undefined') {
        const sp = new URLSearchParams(window.location.search);
        const urlChair = sp.get('chair');
        const urlPin = sp.get('pin');
        if (urlChair) setSelectedChairId(urlChair);
        if (urlPin) setPinInput(urlPin);

        const savedUnlock = sessionStorage.getItem(`ak_counter_unlocked_${slug}`);
        if (savedUnlock) {
          setUnlockedChairId(savedUnlock);
          setSelectedChairId(savedUnlock);
        }
      }
    };

    init();
    return () => { cancelled = true; };
  }, [slug]);

  // Default selected chair when stations load
  useEffect(() => {
    if (!selectedChairId && stations.length > 0) {
      const firstActive = stations.find((s) => s.active) || stations[0];
      if (firstActive) setSelectedChairId(firstActive.id);
    }
  }, [stations, selectedChairId]);

  // Live timer tick + cross-tab storage sync
  useEffect(() => {
    const onStorage = () => {
      loadLocalShopAndStations();
      loadWaitingForShop(shop);
    };
    window.addEventListener('storage', onStorage);

    const tick = setInterval(() => {
      const todayKey = getLocalDateKey();
      tickCountRef.current += 1;
      setStations((prev) => {
        const next = prev.map((s) => {
          const isUnlocked = unlockedChairId && s.id === unlockedChairId;
          const att = s.attendanceStatus || (s.paused ? 'BREAK' : 'PRESENT');
          let updated = s.currentToken ? { ...s, timerSeconds: (s.timerSeconds || 0) + 1 } : s;
          if (isUnlocked && (att === 'PRESENT' || att === 'BREAK')) {
            const prevMetrics = s.dailyMetrics || {};
            const dayMetric = prevMetrics[todayKey] || { workSeconds: 0, breakSeconds: 0, earned: 0, served: 0 };
            updated = {
              ...updated,
              dailyMetrics: {
                ...prevMetrics,
                [todayKey]: {
                  ...dayMetric,
                  workSeconds: att === 'PRESENT' ? (dayMetric.workSeconds || 0) + 1 : (dayMetric.workSeconds || 0),
                  breakSeconds: att === 'BREAK' ? (dayMetric.breakSeconds || 0) + 1 : (dayMetric.breakSeconds || 0)
                }
              }
            };
          }
          return updated;
        });
        stationsRef.current = next;
        return next;
      });

      if (tickCountRef.current % 20 === 0 && stationsRef.current.length > 0) {
        try {
          localStorage.setItem(stationsKey, JSON.stringify(stationsRef.current));
        } catch (e) { }
        if (shop?.id && String(shop.id).includes('-')) {
          shopApi.updateStations(shop.id, stationsRef.current).catch(() => { });
        }
      }
    }, 1000);

    const poll = setInterval(async () => {
      const recentlyMutated = Date.now() - lastLocalMutationRef.current < 6000;
      if (!recentlyMutated) {
        loadLocalShopAndStations();
        if (slug) {
          try {
            const res = await shopApi.getShopBySlug(slug);
            const sData = res?.data?.data;
            if (sData?.stationsJson && Date.now() - lastLocalMutationRef.current >= 6000) {
              const cloudStations = JSON.parse(sData.stationsJson);
              if (Array.isArray(cloudStations) && cloudStations.length > 0) {
                setStations((prev) =>
                  cloudStations.map((cs) => {
                    const localMatch = prev.find((p) => p.id === cs.id);
                    if (localMatch?.currentToken && cs.currentToken && String(localMatch.currentToken.id || localMatch.currentToken.tokenNumber) === String(cs.currentToken.id || cs.currentToken.tokenNumber)) {
                      return {
                        ...cs,
                        timerSeconds: localMatch.timerSeconds ?? cs.timerSeconds,
                        dailyMetrics: localMatch.dailyMetrics || cs.dailyMetrics,
                        recentHistory: localMatch.recentHistory || cs.recentHistory
                      };
                    }
                    if (localMatch && unlockedChairId && cs.id === unlockedChairId && localMatch.dailyMetrics) {
                      return {
                        ...cs,
                        dailyMetrics: localMatch.dailyMetrics,
                        recentHistory: (localMatch.recentHistory?.length || 0) >= (cs.recentHistory?.length || 0)
                          ? localMatch.recentHistory
                          : cs.recentHistory
                      };
                    }
                    return cs;
                  })
                );
                localStorage.setItem(stationsKey, JSON.stringify(cloudStations));
              }
            }
          } catch (e) { }
        }
      }
      loadWaitingForShop(shop);
    }, 3000);

    return () => {
      window.removeEventListener('storage', onStorage);
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [shop, slug, unlockedChairId]);

  const saveStations = async (nextStations) => {
    lastLocalMutationRef.current = Date.now();
    setStations(nextStations);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(stationsKey, JSON.stringify(nextStations));
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }
    }
    if (shop?.id && String(shop.id).includes('-')) {
      try {
        await shopApi.updateStations(shop.id, nextStations);
      } catch (e) { }
      lastLocalMutationRef.current = Date.now();
    }
  };

  const activeChairIndex = stations.findIndex((s) => s.id === (unlockedChairId || selectedChairId));
  const currentChair = stations.find((s) => s.id === (unlockedChairId || selectedChairId)) || null;

  const handleUnlock = (e) => {
    e.preventDefault();
    setPinError('');
    if (!selectedChairId) {
      setPinError('Please select your chair or counter.');
      return;
    }
    const idx = stations.findIndex((s) => s.id === selectedChairId);
    const target = stations[idx];
    const expectedPin = String(target?.pin || getDefaultChairPin(Math.max(0, idx)));
    if (pinInput.trim() !== expectedPin) {
      setPinError('Incorrect 4-digit PIN. Ask the shopkeeper for your Chair PIN.');
      return;
    }
    setUnlockedChairId(selectedChairId);
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(`ak_counter_unlocked_${slug}`, selectedChairId);
    }
  };

  const handleSetAttendance = (nextStatus) => {
    if (!currentChair) return;
    const nextStations = stations.map((s) =>
      s.id === currentChair.id
        ? {
            ...s,
            attendanceStatus: nextStatus,
            paused: nextStatus === 'BREAK',
            attendanceUpdatedAt: new Date().toISOString()
          }
        : s
    );
    saveStations(nextStations);
    const label = nextStatus === 'PRESENT' ? 'Present (Active)' : nextStatus === 'BREAK' ? 'On Break (Paused)' : 'Marked Absent';
    setActionMsg(label);
    setTimeout(() => setActionMsg(''), 2000);
  };

  const handleCallNextToChair = async () => {
    if (!currentChair || currentChair.currentToken) return;
    if ((currentChair.attendanceStatus || 'PRESENT') !== 'PRESENT') return;
    if (waitingQueue.length === 0) return;

    const nextCustomer = waitingQueue[0];
    if (shop?.id && String(shop.id).includes('-') && nextCustomer.id && String(nextCustomer.id).includes('-')) {
      try {
        await queueApi.callNext(shop.id);
      } catch (e) { }
    }

    // Update ak_customer_tokens status to SERVING
    if (typeof window !== 'undefined') {
      try {
        const localStr = localStorage.getItem('ak_customer_tokens');
        const localList = localStr ? JSON.parse(localStr) : [];
        if (Array.isArray(localList)) {
          const updated = localList.map((t) =>
            (String(t.id) === String(nextCustomer.id) || String(t.tokenNumber) === String(nextCustomer.tokenNumber)) &&
            (String(t.shopSlug || t.slug || '').toLowerCase() === slug || String(t.shopId) === String(shop?.id))
              ? { ...t, status: 'SERVING', assignedStation: currentChair.name }
              : t
          );
          localStorage.setItem('ak_customer_tokens', JSON.stringify(updated));
        }
      } catch (e) { }
    }

    const nextStations = stations.map((s) =>
      s.id === currentChair.id
        ? {
            ...s,
            currentToken: { ...nextCustomer, status: 'SERVING', assignedStation: currentChair.name },
            timerSeconds: 0
          }
        : s
    );
    saveStations(nextStations);
    setWaitingQueue((prev) => prev.slice(1));
    setActionMsg(`Called Token ${formatTokenNum(nextCustomer.tokenNumber)} to ${currentChair.name}`);
    setTimeout(() => setActionMsg(''), 2500);
  };

  const handleSendToBilling = async () => {
    if (!currentChair || !currentChair.currentToken) return;
    const tok = currentChair.currentToken;
    lastLocalMutationRef.current = Date.now();
    if (tok.id) recentlyClearedIdsRef.current.add(String(tok.id));
    if (tok.tokenNumber) recentlyClearedIdsRef.current.add(String(tok.tokenNumber));

    const summary = parseServiceSummary(tok.service);
    const todayKey = getLocalDateKey();
    const earnedAmount = Number(summary.totalAmount) || 0;
    const historyEntry = {
      id: tok.id || `hist-${Date.now()}`,
      tokenNumber: tok.tokenNumber,
      customerName: tok.customerName || 'Walk-in Guest',
      customerPhone: tok.customerPhone || '',
      services: summary.items.length > 0 ? summary.items : ['General Service'],
      serviceText: summary.cleanText,
      amount: earnedAmount,
      durationSec: currentChair.timerSeconds || 0,
      completedAt: new Date().toISOString(),
      dateKey: todayKey,
      chairId: currentChair.id,
      chairName: currentChair.name
    };

    const nextStations = stations.map((s) => {
      if (s.id !== currentChair.id) return s;
      const prevMetrics = s.dailyMetrics || {};
      const dayMetric = prevMetrics[todayKey] || { workSeconds: 0, breakSeconds: 0, earned: 0, served: 0 };
      const prevHist = Array.isArray(s.recentHistory) ? s.recentHistory : [];
      const nextHist = [historyEntry, ...prevHist].slice(0, 120);
      return {
        ...s,
        currentToken: null,
        timerSeconds: 0,
        totalServedToday: (Number(s.totalServedToday) || 0) + 1,
        dailyMetrics: {
          ...prevMetrics,
          [todayKey]: {
            ...dayMetric,
            earned: (Number(dayMetric.earned) || 0) + earnedAmount,
            served: (Number(dayMetric.served) || 0) + 1
          }
        },
        recentHistory: nextHist
      };
    });
    setShowAddSvc(false);
    setShowSvcDropdown(false);
    setActionMsg(`Sent Token ${formatTokenNum(tok.tokenNumber)} to Cashier Billing`);
    setTimeout(() => setActionMsg(''), 2500);

    if (typeof window !== 'undefined') {
      try {
        const hStr = localStorage.getItem(historyKey);
        const hList = hStr ? JSON.parse(hStr) : [];
        const nextHistory = [historyEntry, ...(Array.isArray(hList) ? hList : [])].slice(0, 300);
        localStorage.setItem(historyKey, JSON.stringify(nextHistory));
        setLocalHistory(nextHistory);
      } catch (e) { }
      try {
        const localStr = localStorage.getItem('ak_customer_tokens');
        const localList = localStr ? JSON.parse(localStr) : [];
        if (Array.isArray(localList)) {
          const updated = localList.map((t) =>
            (String(t.id) === String(tok.id) || String(t.tokenNumber) === String(tok.tokenNumber)) &&
            (String(t.shopSlug || t.slug || '').toLowerCase() === slug || String(t.shopId) === String(shop?.id))
              ? { ...t, status: 'COMPLETED' }
              : t
          );
          localStorage.setItem('ak_customer_tokens', JSON.stringify(updated));
        }
      } catch (e) { }

      try {
        const bStr = localStorage.getItem(billingKey);
        const bList = bStr ? JSON.parse(bStr) : [];
        const nextBilling = Array.isArray(bList) ? [...bList] : [];
        const already = nextBilling.some((b) => String(b.id || b.tokenNumber) === String(tok.id || tok.tokenNumber));
        if (!already) {
          nextBilling.push({
            ...tok,
            status: 'READY_FOR_BILLING',
            stationCompletedFrom: currentChair.name,
            assignedStation: currentChair.name,
            serviceDurationMins: Math.max(1, Math.round((currentChair.timerSeconds || 0) / 60)),
            completedAt: new Date().toISOString()
          });
        }
        localStorage.setItem(billingKey, JSON.stringify(nextBilling));
      } catch (e) { }
    }

    await saveStations(nextStations);
    if (shop?.id && String(shop.id).includes('-') && tok.id && String(tok.id).includes('-')) {
      try {
        await queueApi.completeToken(shop.id, tok.id);
      } catch (e) { }
    }
  };

  const handleSkipCurrentCustomer = async () => {
    if (!currentChair || !currentChair.currentToken) return;
    const tok = currentChair.currentToken;
    lastLocalMutationRef.current = Date.now();
    if (tok.id) recentlyClearedIdsRef.current.add(String(tok.id));
    if (tok.tokenNumber) recentlyClearedIdsRef.current.add(String(tok.tokenNumber));

    const nextStations = stations.map((s) =>
      s.id === currentChair.id ? { ...s, currentToken: null, timerSeconds: 0 } : s
    );
    setShowAddSvc(false);
    setShowSvcDropdown(false);
    setActionMsg(`Skipped Token ${formatTokenNum(tok.tokenNumber)} (No-Show)`);
    setTimeout(() => setActionMsg(''), 2500);

    if (typeof window !== 'undefined') {
      try {
        const localStr = localStorage.getItem('ak_customer_tokens');
        const localList = localStr ? JSON.parse(localStr) : [];
        if (Array.isArray(localList)) {
          const updated = localList.map((t) =>
            (String(t.id) === String(tok.id) || String(t.tokenNumber) === String(tok.tokenNumber)) &&
            (String(t.shopSlug || t.slug || '').toLowerCase() === slug || String(t.shopId) === String(shop?.id))
              ? { ...t, status: 'NO_SHOW' }
              : t
          );
          localStorage.setItem('ak_customer_tokens', JSON.stringify(updated));
        }
      } catch (e) { }
    }

    await saveStations(nextStations);
    if (shop?.id && String(shop.id).includes('-') && tok.id && String(tok.id).includes('-')) {
      try {
        await queueApi.markNoShow(shop.id, tok.id);
      } catch (e) { }
    }
  };

  const handleAddExtraService = (svcName, svcPrice = 0, svcDuration = 15) => {
    if (!currentChair || !currentChair.currentToken || !svcName?.trim()) return;
    const priceNum = Math.max(0, Number(svcPrice) || 0);
    const durNum = Math.max(1, Number(svcDuration) || 15);
    const label = priceNum > 0 ? `${svcName.trim()} (₹${priceNum})` : svcName.trim();
    const { items } = parseServiceSummary(currentChair.currentToken.service);
    const nextItems = [...items, label];
    const nextTotal = nextItems.reduce((sum, item) => {
      const m = item.match(/₹\s*(\d+(?:,\d+)*)/);
      return sum + (m ? Number(m[1].replace(/,/g, '')) || 0 : 0);
    }, 0);
    const nextServiceStr = nextTotal > 0
      ? `${nextItems.join(', ')} • Total: ₹${nextTotal}`
      : nextItems.join(', ');
    const prevDur = Number(currentChair.currentToken.serviceDurationMin) || 15;

    const nextStations = stations.map((s) =>
      s.id === currentChair.id
        ? {
            ...s,
            currentToken: {
              ...s.currentToken,
              service: nextServiceStr,
              serviceDurationMin: prevDur + durNum
            }
          }
        : s
    );
    saveStations(nextStations);
    setExtraSvcName('');
    setExtraSvcPrice('');
    setExtraSvcDuration('');
    setShowAddSvc(false);
    setActionMsg(`Added ${label} (~${durNum}m)`);
    setTimeout(() => setActionMsg(''), 1500);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4">
        <div className="flex items-center gap-2 text-sm font-bold text-[#176B65]">
          <RefreshCw className="w-4 h-4 animate-spin" />
          <span>Loading Counter Desk...</span>
        </div>
      </div>
    );
  }

  // PIN Lock Screen
  if (!unlockedChairId || !currentChair) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-3xl p-6 border border-[#DCE9E3] shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <Link
              href="/counter"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-xs font-bold text-[#283B3D] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </Link>
            <Link
              href="/merchant/register?tab=login"
              className="text-[11px] font-bold text-[#176B65] hover:underline"
            >
              Owner Login →
            </Link>
          </div>

          <div className="text-center space-y-1.5">
            <div className="w-12 h-12 rounded-2xl bg-[#176B65]/10 text-[#176B65] flex items-center justify-center mx-auto">
              <Store className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-black text-[#283B3D]">{shop?.name || slug}</h1>
            <p className="text-xs text-slate-500 font-semibold">Staff Chair / Counter Sign In</p>
          </div>

          {stations.length === 0 ? (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 text-center space-y-1">
              <AlertCircle className="w-5 h-5 text-amber-600 mx-auto" />
              <p>No active chairs found on this browser. Open from the Shopkeeper Dashboard link or ask the owner to set up chairs.</p>
            </div>
          ) : (
            <form onSubmit={handleUnlock} className="space-y-4">
              {pinError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                  {pinError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#283B3D] mb-1.5">Select Chair / Counter</label>
                <select
                  value={selectedChairId}
                  onChange={(e) => setSelectedChairId(e.target.value)}
                  className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                >
                  {stations.filter((s) => s.active !== false).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}{s.staffName ? ` (${s.staffName})` : ''}
                    </option>
                  ))}
                </select>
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
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl pl-10 pr-4 py-2.5 text-sm font-black tracking-widest text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black cursor-pointer shadow-sm active:scale-98"
              >
                Open My Counter
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const attendanceStatus = currentChair.attendanceStatus || (currentChair.paused ? 'BREAK' : 'PRESENT');
  const currentTok = currentChair.currentToken;
  const todayKey = getLocalDateKey();
  const yesterdayKey = getDateKeyDaysAgo(1);
  const dailyMetricsMap = currentChair.dailyMetrics || {};
  const todayMetric = dailyMetricsMap[todayKey] || { workSeconds: 0, breakSeconds: 0, earned: 0, served: 0 };

  // Merge chair's cloud recentHistory + localHistory (filtered to this chair or legacy entries)
  const mergedHistoryMap = new Map();
  [...(Array.isArray(currentChair.recentHistory) ? currentChair.recentHistory : []), ...(Array.isArray(localHistory) ? localHistory : [])]
    .filter((item) => !item.chairId || item.chairId === currentChair.id)
    .forEach((item) => {
      const k = `${item.id || ''}_${item.completedAt || ''}`;
      if (!mergedHistoryMap.has(k)) mergedHistoryMap.set(k, item);
    });
  const allChairHistory = Array.from(mergedHistoryMap.values()).sort(
    (a, b) => new Date(b.completedAt || 0).getTime() - new Date(a.completedAt || 0).getTime()
  );

  // Build allowed dateKeys set based on selected range
  const isDateInRange = (dKey) => {
    if (!dKey) return false;
    if (historyRange === 'TODAY') return dKey === todayKey;
    if (historyRange === 'YESTERDAY') return dKey === yesterdayKey;
    const daysLimit = historyRange === '7D' ? 7 : 30;
    const cutoff = getDateKeyDaysAgo(daysLimit - 1);
    return dKey >= cutoff && dKey <= todayKey;
  };

  const rangeHistory = allChairHistory.filter((item) => {
    const dk = item.dateKey || (item.completedAt ? getLocalDateKey(new Date(item.completedAt)) : '');
    return isDateInRange(dk);
  });

  const q = historySearch.trim().toLowerCase();
  const filteredHistory = q
    ? rangeHistory.filter((item) =>
        String(item.customerName || '').toLowerCase().includes(q) ||
        String(item.serviceText || '').toLowerCase().includes(q) ||
        String(item.tokenNumber || '').toLowerCase().includes(q)
      )
    : rangeHistory;

  // Aggregate workSeconds, breakSeconds, earned, served across dailyMetricsMap + rangeHistory
  let rangeWorkSec = 0;
  let rangeBreakSec = 0;
  Object.entries(dailyMetricsMap).forEach(([dk, m]) => {
    if (isDateInRange(dk)) {
      rangeWorkSec += Number(m?.workSeconds) || 0;
      rangeBreakSec += Number(m?.breakSeconds) || 0;
    }
  });
  const rangeEarned = rangeHistory.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) ||
    Object.entries(dailyMetricsMap).reduce((sum, [dk, m]) => (isDateInRange(dk) ? sum + (Number(m?.earned) || 0) : sum), 0);
  const rangeServed = rangeHistory.length ||
    Object.entries(dailyMetricsMap).reduce((sum, [dk, m]) => (isDateInRange(dk) ? sum + (Number(m?.served) || 0) : sum), 0);
  const todayEarnedDisplay = allChairHistory
    .filter((i) => (i.dateKey || '') === todayKey)
    .reduce((sum, i) => sum + (Number(i.amount) || 0), 0) || (Number(todayMetric.earned) || 0);

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#283B3D] pb-10">
      {/* Minimal Staff Header */}
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-sm font-black text-[#283B3D] truncate">
              {currentChair.name}{currentChair.staffName ? ` • ${currentChair.staffName}` : ''}
            </h1>
            <p className="text-[11px] text-slate-500 font-semibold truncate">{shop?.name || slug}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className={`text-[10px] font-black px-2.5 py-1 rounded-full ${
              attendanceStatus === 'ABSENT'
                ? 'bg-rose-100 text-rose-700'
                : attendanceStatus === 'BREAK'
                  ? 'bg-amber-100 text-amber-800'
                  : currentTok
                    ? 'bg-emerald-100 text-[#176B65]'
                    : 'bg-emerald-50 text-emerald-700'
            }`}>
              {attendanceStatus === 'ABSENT'
                ? 'Absent'
                : attendanceStatus === 'BREAK'
                  ? 'On Break'
                  : currentTok
                    ? 'Serving'
                    : 'Free'}
            </span>
            <button
              type="button"
              onClick={() => {
                setUnlockedChairId('');
                setPinInput('');
                if (typeof window !== 'undefined') {
                  sessionStorage.removeItem(`ak_counter_unlocked_${slug}`);
                }
              }}
              className="p-2 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-600 cursor-pointer"
              title="Lock / Switch Chair"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 pt-4 md:pt-5 space-y-4">
        {actionMsg && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[90] max-w-sm w-[calc(100%-2rem)] px-4 py-2.5 rounded-full bg-[#176B65] text-white text-xs font-black text-center shadow-xl border border-white/15 pointer-events-none">
            {actionMsg}
          </div>
        )}

        {/* Clean 2-Tab Switcher: Counter vs History & Stats */}
        <div className="bg-white rounded-2xl p-1 border border-[#DCE9E3] grid grid-cols-2 gap-1 max-w-sm shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab('COUNTER')}
            className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              activeTab === 'COUNTER'
                ? 'bg-[#176B65] text-white shadow-xs'
                : 'text-slate-600 hover:bg-[#F3F1E9]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Counter</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('HISTORY')}
            className={`py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              activeTab === 'HISTORY'
                ? 'bg-[#176B65] text-white shadow-xs'
                : 'text-slate-600 hover:bg-[#F3F1E9]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>History & Stats</span>
          </button>
        </div>

        {activeTab === 'HISTORY' ? (
          <div className="space-y-4">
            {/* Range Filter Pills */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="bg-white rounded-2xl p-1 border border-[#DCE9E3] inline-flex flex-wrap gap-1 shadow-2xs">
                {[
                  { id: 'TODAY', label: 'Today' },
                  { id: 'YESTERDAY', label: 'Yesterday' },
                  { id: '7D', label: '7 Days' },
                  { id: '30D', label: '1 Month' }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHistoryRange(tab.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer transition-all ${
                      historyRange === tab.id
                        ? 'bg-[#176B65] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-[#F3F1E9]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search customer or service..."
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  className="w-full bg-white border border-[#DCE9E3] rounded-2xl pl-8 pr-3 py-2 text-xs font-semibold text-[#283B3D] placeholder:text-slate-400 focus:outline-none focus:border-[#176B65]"
                />
              </div>
            </div>

            {/* 4 Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <div className="bg-white rounded-2xl p-3.5 border border-[#DCE9E3] shadow-2xs">
                <p className="text-[11px] font-bold text-slate-500">Total Earned</p>
                <p className="text-lg font-black text-[#176B65] mt-0.5">₹{rangeEarned}</p>
              </div>
              <div className="bg-white rounded-2xl p-3.5 border border-[#DCE9E3] shadow-2xs">
                <p className="text-[11px] font-bold text-slate-500">Customers</p>
                <p className="text-lg font-black text-[#283B3D] mt-0.5">{rangeServed}</p>
              </div>
              <div className="bg-white rounded-2xl p-3.5 border border-[#DCE9E3] shadow-2xs">
                <p className="text-[11px] font-bold text-slate-500">Work Hours</p>
                <p className="text-lg font-black text-emerald-700 mt-0.5">{formatDurationHuman(rangeWorkSec)}</p>
              </div>
              <div className="bg-white rounded-2xl p-3.5 border border-[#DCE9E3] shadow-2xs">
                <p className="text-[11px] font-bold text-slate-500">Break Time</p>
                <p className="text-lg font-black text-amber-600 mt-0.5">{formatDurationHuman(rangeBreakSec)}</p>
              </div>
            </div>

            {/* Served Customers & Services History List */}
            <div className="bg-white rounded-3xl p-4 border border-[#DCE9E3] space-y-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-[#283B3D] uppercase tracking-wider">
                  Customer & Service History
                </h3>
                <span className="text-[11px] font-bold text-[#176B65]">{filteredHistory.length} records</span>
              </div>

              {filteredHistory.length === 0 ? (
                <div className="py-8 text-center space-y-1">
                  <Calendar className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="text-xs font-bold text-slate-500">No completed customers in this period.</p>
                  <p className="text-[11px] text-slate-400">Customers sent to billing will appear here automatically.</p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-0.5">
                  {filteredHistory.map((item, idx) => (
                    <div
                      key={item.id || idx}
                      className="p-3 rounded-2xl bg-[#F3F1E9]/55 border border-[#DCE9E3] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-lg bg-[#176B65] text-white text-[11px] font-black">
                            {formatTokenNum(item.tokenNumber)}
                          </span>
                          <span className="text-xs font-black text-[#283B3D] truncate">
                            {item.customerName || 'Walk-in Guest'}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-400">
                            {formatDateShort(item.completedAt)} • {formatTimeOnly(item.completedAt)}
                          </span>
                          {item.durationSec > 0 && (
                            <span className="text-[10px] font-bold text-slate-500 bg-white px-2 py-0.5 rounded-md border border-[#DCE9E3]">
                              {formatDurationHuman(item.durationSec)}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {(Array.isArray(item.services) && item.services.length > 0 ? item.services : ['General Service']).map((svc, sIdx) => (
                            <span
                              key={sIdx}
                              className="text-[10px] font-bold text-[#176B65] bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-lg"
                            >
                              {svc}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="sm:text-right shrink-0 flex sm:block items-center justify-between pt-1 sm:pt-0 border-t sm:border-t-0 border-[#DCE9E3]">
                        <span className="text-[10px] font-bold text-slate-400 sm:hidden">Amount</span>
                        <span className="text-sm font-black text-[#176B65]">₹{Number(item.amount) || 0}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-5 items-start">
          {/* Left / Main Column */}
          <div className="md:col-span-7 space-y-4">
            {/* Attendance & Break Toggle Bar */}
            <div className="bg-white rounded-2xl p-1.5 border border-[#DCE9E3] grid grid-cols-3 gap-1.5 shadow-2xs">
          <button
            type="button"
            onClick={() => handleSetAttendance('PRESENT')}
            className={`py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              attendanceStatus === 'PRESENT'
                ? 'bg-[#176B65] text-white shadow-xs'
                : 'text-slate-600 hover:bg-[#F3F1E9]'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Present</span>
          </button>
          <button
            type="button"
            onClick={() => handleSetAttendance('BREAK')}
            className={`py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              attendanceStatus === 'BREAK'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'text-slate-600 hover:bg-amber-50'
            }`}
          >
            <Coffee className="w-3.5 h-3.5" />
            <span>Break</span>
          </button>
          <button
            type="button"
            onClick={() => handleSetAttendance('ABSENT')}
            className={`py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
              attendanceStatus === 'ABSENT'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-rose-50'
            }`}
          >
            <UserX className="w-3.5 h-3.5" />
            <span>Absent</span>
          </button>
        </div>

            {/* Main Counter Action Area */}
        {attendanceStatus === 'BREAK' ? (
          <div className="bg-amber-50 rounded-3xl p-6 border border-amber-200 text-center space-y-3">
            <Coffee className="w-10 h-10 text-amber-600 mx-auto" />
            <div>
              <h2 className="text-base font-black text-amber-900">Counter Paused (On Break)</h2>
              <p className="text-xs text-amber-800/80 font-medium mt-0.5">
                Shopkeeper dashboard shows your chair as On Break.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSetAttendance('PRESENT')}
              className="px-5 py-2.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black cursor-pointer"
            >
              Resume Work (Present)
            </button>
          </div>
        ) : attendanceStatus === 'ABSENT' ? (
          <div className="bg-rose-50 rounded-3xl p-6 border border-rose-200 text-center space-y-3">
            <UserX className="w-10 h-10 text-rose-600 mx-auto" />
            <div>
              <h2 className="text-base font-black text-rose-900">Marked Absent Today</h2>
              <p className="text-xs text-rose-800/80 font-medium mt-0.5">
                Shopkeeper dashboard shows you as Absent.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSetAttendance('PRESENT')}
              className="px-5 py-2.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black cursor-pointer"
            >
              Check In (Mark Present)
            </button>
          </div>
        ) : currentTok ? (
          <div className="bg-[#283B3D] text-white rounded-3xl p-5 space-y-4 shadow-md border-2 border-[#176B65]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] uppercase font-bold text-emerald-300 tracking-wider">Now Serving</span>
                <div className="text-5xl font-token font-bold mt-0.5">
                  {formatTokenNum(currentTok.tokenNumber)}
                </div>
              </div>
              <div className="text-right space-y-1">
                <span className="inline-flex items-center gap-1 text-xs font-mono font-bold text-amber-300 bg-black/35 px-2.5 py-1 rounded-xl">
                  <Clock className="w-3.5 h-3.5" />
                  {formatTimer(currentChair.timerSeconds || 0)}
                </span>
                <p className="text-sm font-black text-[#DCE9E3]">{currentTok.customerName || 'Customer'}</p>
                {currentTok.customerPhone && currentTok.customerPhone !== 'Offline' && (
                  <div className="flex items-center justify-end gap-1.5 pt-1">
                    <a
                      href={`tel:${currentTok.customerPhone}`}
                      className="px-2 py-0.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[10px] font-bold inline-flex items-center gap-1"
                    >
                      <PhoneCall className="w-3 h-3 text-emerald-300" />
                      <span>Call</span>
                    </a>
                    <a
                      href={`https://wa.me/91${String(currentTok.customerPhone).replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(`Hi ${currentTok.customerName || ''}, your turn at ${currentChair.name} (${shop?.name || 'SkipQ'}) is ready!`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2 py-0.5 rounded-lg bg-[#25D366] text-white text-[10px] font-bold inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3 h-3" />
                      <span>WhatsApp</span>
                    </a>
                  </div>
                )}
              </div>
            </div>

            {(() => {
              const summary = parseServiceSummary(currentTok.service);
              const svcCount = summary.items.length;
              return (
                <>
                  {/* Compact Services Dropdown Trigger + Add Button */}
                  <div className="p-3 rounded-2xl bg-black/25 border border-white/10 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSvcDropdown((prev) => !prev)}
                      className="flex-1 flex items-center justify-between gap-2 text-left cursor-pointer min-w-0"
                    >
                      <span className="text-xs font-bold text-amber-200 truncate">
                        {svcCount > 0 ? `${svcCount} ${svcCount === 1 ? 'Service' : 'Services'}` : 'General Service'}
                      </span>
                      <span className="text-[11px] font-bold text-slate-300 shrink-0">
                        {showSvcDropdown ? 'Hide ▲' : 'View ▼'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSvcDropdown(true);
                        setShowAddSvc((prev) => !prev);
                      }}
                      className="px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add</span>
                    </button>
                  </div>

                  {/* Expanded Services List Dropdown + Custom Service Input */}
                  {showSvcDropdown && (
                    <div className="p-3 rounded-2xl bg-black/30 border border-white/15 space-y-2.5">
                      {summary.items.length > 0 ? (
                        <div className="space-y-1.5">
                          {summary.items.map((item, idx) => (
                            <div
                              key={idx}
                              className="px-2.5 py-1.5 rounded-xl bg-white/10 text-xs font-semibold text-white flex items-center justify-between gap-2"
                            >
                              <span className="truncate">{idx + 1}. {item}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-300 font-medium">General Service</p>
                      )}

                      {showAddSvc && (
                        <div className="pt-2 border-t border-white/10 flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                          <input
                            type="text"
                            placeholder="Custom service..."
                            value={extraSvcName}
                            onChange={(e) => setExtraSvcName(e.target.value)}
                            className="flex-1 min-w-[140px] bg-white/10 border border-white/20 rounded-xl px-2.5 py-2 text-xs font-bold text-white placeholder:text-slate-300 focus:outline-none"
                          />
                          <input
                            type="number"
                            min={0}
                            placeholder="₹"
                            value={extraSvcPrice}
                            onChange={(e) => setExtraSvcPrice(e.target.value)}
                            className="w-20 bg-white/10 border border-white/20 rounded-xl px-2.5 py-2 text-xs font-bold text-white placeholder:text-slate-300 focus:outline-none"
                          />
                          <input
                            type="number"
                            min={1}
                            placeholder="Min"
                            value={extraSvcDuration}
                            onChange={(e) => setExtraSvcDuration(e.target.value)}
                            className="w-16 bg-white/10 border border-white/20 rounded-xl px-2.5 py-2 text-xs font-bold text-white placeholder:text-slate-300 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={!extraSvcName.trim()}
                            onClick={() => handleAddExtraService(extraSvcName, extraSvcPrice, extraSvcDuration)}
                            className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-white text-xs font-black cursor-pointer shrink-0"
                          >
                            Add
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Total Balance */}
                  <div className="px-3.5 py-2.5 rounded-2xl bg-black/30 border border-emerald-400/25 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-300">Total Balance</span>
                    <span className="text-base font-black text-emerald-300">
                      ₹{summary.totalAmount}
                    </span>
                  </div>
                </>
              );
            })()}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSendToBilling}
                className="flex-1 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-black flex items-center justify-center gap-2 cursor-pointer active:scale-98"
              >
                <Receipt className="w-4 h-4" />
                <span>Done — Send to Billing</span>
              </button>
              <button
                type="button"
                onClick={handleSkipCurrentCustomer}
                className="px-3.5 py-3.5 rounded-2xl bg-white/10 hover:bg-rose-500/30 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                title="Customer did not show up"
              >
                <SkipForward className="w-4 h-4" />
                <span>Skip</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-3xl p-6 border border-[#DCE9E3] text-center space-y-4 shadow-xs">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-[#176B65] flex items-center justify-center mx-auto">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base font-black text-[#283B3D]">Chair is Free</h2>
              <p className="text-xs text-slate-500 font-semibold mt-0.5">
                {waitingQueue.length > 0
                  ? `${waitingQueue.length} customer(s) waiting in line`
                  : 'No customers waiting right now'}
              </p>
            </div>
            <button
              type="button"
              disabled={waitingQueue.length === 0}
              onClick={handleCallNextToChair}
              className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-black flex items-center justify-center gap-2 cursor-pointer active:scale-98"
            >
              <Volume2 className="w-4 h-4 text-[#F2A15A]" />
              <span>
                {waitingQueue.length > 0
                  ? `Call Next (${formatTokenNum(waitingQueue[0].tokenNumber)})`
                  : 'Queue Empty'}
              </span>
            </button>
          </div>
        )}

          </div>

          {/* Right Column: Today's Live Stats + Upcoming Queue */}
          <div className="md:col-span-5 space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-white rounded-2xl p-3 border border-[#DCE9E3] shadow-2xs">
                <span className="text-[11px] font-bold text-slate-500 block">Served Today</span>
                <span className="text-lg font-black text-[#176B65]">{currentChair.totalServedToday || 0}</span>
              </div>
              <div className="bg-white rounded-2xl p-3 border border-[#DCE9E3] shadow-2xs">
                <span className="text-[11px] font-bold text-slate-500 block">Earned Today</span>
                <span className="text-lg font-black text-[#176B65]">₹{todayEarnedDisplay}</span>
              </div>
              <div className="bg-white rounded-2xl p-3 border border-[#DCE9E3] shadow-2xs">
                <span className="text-[11px] font-bold text-slate-500 block">Work Time</span>
                <span className="text-base font-black text-emerald-700">{formatDurationHuman(todayMetric.workSeconds || 0)}</span>
              </div>
              <div className="bg-white rounded-2xl p-3 border border-[#DCE9E3] shadow-2xs">
                <span className="text-[11px] font-bold text-slate-500 block">Break Time</span>
                <span className="text-base font-black text-amber-600">{formatDurationHuman(todayMetric.breakSeconds || 0)}</span>
              </div>
            </div>

            <div className="bg-white rounded-3xl p-4 border border-[#DCE9E3] space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-[#283B3D] uppercase tracking-wider">Up Next</h3>
                <span className="text-[11px] font-bold text-[#176B65]">{waitingQueue.length} waiting</span>
              </div>
              {waitingQueue.length === 0 ? (
                <p className="text-xs text-slate-400 font-medium py-3 text-center">No customers in waiting line.</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
                  {waitingQueue.map((t, idx) => (
                    <div
                      key={t.id || idx}
                      className="p-2.5 rounded-2xl bg-[#F3F1E9]/60 border border-[#DCE9E3] flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="px-2 py-0.5 rounded-lg bg-[#176B65]/10 text-[#176B65] text-xs font-black shrink-0">
                          {formatTokenNum(t.tokenNumber)}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#283B3D] truncate">{t.customerName || 'Walk-in Guest'}</p>
                          <p className="text-[10px] text-slate-500 truncate">{t.selectedServices || t.customerPurpose || t.service || 'General Service'}</p>
                        </div>
                      </div>
                      {idx === 0 && !currentTok && attendanceStatus === 'PRESENT' ? (
                        <button
                          type="button"
                          onClick={handleCallNextToChair}
                          className="text-[10px] font-black bg-[#176B65] hover:bg-[#125550] text-white px-2.5 py-1 rounded-lg shrink-0 cursor-pointer"
                        >
                          Call Next
                        </button>
                      ) : idx === 0 ? (
                        <span className="text-[10px] font-black bg-amber-100 text-amber-800 px-2 py-0.5 rounded-md shrink-0">
                          Next
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-slate-400 shrink-0">
                          #{idx + 1}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
