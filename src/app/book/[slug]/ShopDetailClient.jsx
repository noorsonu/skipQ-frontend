"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft, Clock, MapPin, Users, ShieldCheck, Ticket,
  CheckCircle2, AlertCircle, Sparkles, Phone, Store, UserPlus, Zap, LogIn,
  Lock, ArrowRight, RefreshCw, KeyRound, Wrench, Briefcase, Plus, Minus,
  Navigation, ArrowUpRight, Share2, Star, Heart, Radio, Calendar, User, MessageSquare, Send, Reply, Edit3, CornerDownRight,
  ChevronLeft, ChevronRight, Image as ImageIcon, Check, Tag, ChevronDown, ChevronUp, Search
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { authApi, queueApi, shopApi, reviewApi } from '@/lib/api';
import { shareTokenPass } from '@/lib/shareToken';
import { getFavoriteShopSlugs, toggleFavoriteShopSlug } from '@/lib/favorites';
import { signInWithGoogle, consumeGoogleRedirectResult } from '@/lib/googleAuth';
import { enforceCleanSlate } from '@/lib/storageSync';
import { deduplicateAddress, isShopWeeklyOffToday, getGoogleMapsDirectionsUrl } from '@/lib/location';

const resolveShopImage = (shop) => {
  if (shop?.imageUrl) return shop.imageUrl;
  const name = (shop?.name || '').toLowerCase();
  const cat = (shop?.categoryName || '').toLowerCase();
  const slug = (shop?.slug || '').toLowerCase();

  if (cat.includes('barber') || cat.includes('salon') || name.includes('barber') || slug.includes('barber') || slug.includes('salon')) {
    return '/images/barber-real.jpg';
  }
  if (cat.includes('pharmacy') || cat.includes('medical') || name.includes('medical') || name.includes('pharmacy') || slug.includes('medical') || slug.includes('pharmacy')) {
    return '/images/pharmacy.jpg';
  }
  if (cat.includes('doctor') || cat.includes('clinic') || cat.includes('dental') || name.includes('dental') || name.includes('doctor') || slug.includes('dental') || slug.includes('clinic')) {
    return '/images/clinic.jpg';
  }
  if (cat.includes('food') || cat.includes('chaat') || cat.includes('restaurant') || name.includes('food') || name.includes('chaat') || slug.includes('food')) {
    return '/images/food.jpg';
  }
  if (cat.includes('diagnostic') || cat.includes('lab') || cat.includes('pathology') || name.includes('pathology') || name.includes('lab') || slug.includes('lab') || slug.includes('pathology')) {
    return '/images/diagnostic.jpg';
  }
  if (cat.includes('auto') || cat.includes('bike') || cat.includes('service') || name.includes('speedwheel') || slug.includes('auto') || slug.includes('speedwheel')) {
    return '/images/auto.jpg';
  }
  return '/images/clinic.jpg';
};

const getCategoryServices = (catName = '') => {
  const cat = (catName || '').toLowerCase();
  if (cat.includes('salon') || cat.includes('barber')) {
    return ['Haircut', 'Beard Trim & Styling', 'Hair Spa', 'Facial & Glow', 'Shave & Detan'];
  }
  if (cat.includes('pharmacy') || cat.includes('medical')) {
    return ['Prescription Medicines', 'OTC Medicines', 'Baby Care & Diapers', 'Health Supplements'];
  }
  if (cat.includes('clinic') || cat.includes('doctor') || cat.includes('dental')) {
    return ['Doctor Consultation', 'Dental Checkup / Scaling', 'Routine Follow-up', 'Tooth Pain / Cavity'];
  }
  if (cat.includes('food') || cat.includes('chaat') || cat.includes('restaurant')) {
    return ['Dine-in Table', 'Takeaway Packing', 'Evening Snacks', 'Party Order'];
  }
  if (cat.includes('diagnostic') || cat.includes('lab')) {
    return ['Routine Blood Test', 'Complete Hemogram (CBC)', 'Sugar & Thyroid Panel', 'Report Collection'];
  }
  if (cat.includes('auto') || cat.includes('bike')) {
    return ['Engine Oil Replacement', 'Periodic Service', 'Brake & Chain Tune-up', 'Tire & Puncture Check'];
  }
  return ['General Consultation', 'Quick Service', 'Product Purchase', 'Inquiry'];
};

const getCategoryKey = (shop) => {
  if (typeof window !== 'undefined') {
    const saved = sessionStorage.getItem('ak_shops_last_cat');
    if (saved && saved !== 'favorites') return saved;
  }
  const cat = (shop?.categoryName || '').toLowerCase();
  const slug = (shop?.slug || '').toLowerCase();
  const name = (shop?.name || '').toLowerCase();
  if (cat.includes('barber') || cat.includes('salon') || name.includes('barber') || slug.includes('barber') || slug.includes('salon')) return 'salon';
  if (cat.includes('clinic') || cat.includes('doctor') || cat.includes('dental') || name.includes('doctor') || slug.includes('clinic')) return 'clinic';
  if (cat.includes('pharmacy') || cat.includes('medical') || name.includes('medical') || slug.includes('medical') || slug.includes('pharmacy')) return 'pharmacy';
  if (cat.includes('food') || cat.includes('chaat') || cat.includes('restaurant') || name.includes('food')) return 'food';
  if (cat.includes('diagnostic') || cat.includes('lab') || cat.includes('pathology') || name.includes('lab')) return 'diagnostic';
  if (cat.includes('auto') || cat.includes('bike') || cat.includes('repair') || name.includes('repair')) return 'auto';
  return 'salon';
};

export default function ShopDetailClient() {
  const params = useParams();
  const router = useRouter();
  const slug = params?.slug;

  const [shop, setShop] = useState(null);
  const [loadingShop, setLoadingShop] = useState(true);

  // Group Token State (1, 2, or Custom Count)
  const [selectedGroupMode, setSelectedGroupMode] = useState('1'); // '1', '2', 'custom'
  const [customCount, setCustomCount] = useState('3');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAge, setCustomerAge] = useState('');
  const [customerPurpose, setCustomerPurpose] = useState('');
  const [companionDetails, setCompanionDetails] = useState([]); // [{ name: '', purpose: '' }]

  const [booking, setBooking] = useState(false);
  const [bookedToken, setBookedToken] = useState(null);
  const [showTokenServices, setShowTokenServices] = useState(false);
  const [activeTokenMemberIdx, setActiveTokenMemberIdx] = useState(null);
  const [tokenCustomServiceInput, setTokenCustomServiceInput] = useState('');
  const [liveTokenStatus, setLiveTokenStatus] = useState('ACTIVE');
  const [livePeopleAhead, setLivePeopleAhead] = useState(0);
  const [liveEstWait, setLiveEstWait] = useState(0);
  const [liveEstWaitSec, setLiveEstWaitSec] = useState(0);
  const [liveMemberStatuses, setLiveMemberStatuses] = useState({});
  const [postServiceReviewOpen, setPostServiceReviewOpen] = useState(false);
  const [postServiceReviewed, setPostServiceReviewed] = useState(false);
  const postServicePromptedRef = React.useRef('');
  const [postReviewStars, setPostReviewStars] = useState(5);
  const [postReviewText, setPostReviewText] = useState('');
  const [postReviewSubmitting, setPostReviewSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Live Queue Polling for Confirmed Token: dynamically updates Ahead, Est. Wait, Status, and triggers Review popup ONCE when all services complete
  useEffect(() => {
    if (!bookedToken) return;

    const tokReviewKey = `ak_reviewed_token_${bookedToken.id || bookedToken.tokenNumber || ''}`;
    const alreadyDone = typeof window !== 'undefined' && localStorage.getItem(tokReviewKey) === '1';

    setLivePeopleAhead(bookedToken.peopleAhead ?? 0);
    const initialMin = bookedToken.estimatedWaitMin ?? 0;
    setLiveEstWait(initialMin);
    setLiveEstWaitSec(initialMin * 60);
    setLiveTokenStatus(bookedToken.status || 'ACTIVE');
    setPostServiceReviewed(alreadyDone);
    setPostServiceReviewOpen(false);

    const normalizeNum = (val) => Number(String(val || '').replace(/\D/g, '')) || 0;
    const myTokens = Array.isArray(bookedToken.allTokens) && bookedToken.allTokens.length > 0
      ? bookedToken.allTokens
      : [bookedToken];

    let cancelled = false;
    const syncLiveQueue = async () => {
      try {
        let shopTokens = [];
        let stationsList = [];
        const shopId = bookedToken.shopId || shop?.id;
        const targetSlug = (bookedToken.shopSlug || slug || '').toLowerCase();

        if (shopId && String(shopId).includes('-')) {
          try {
            const tokRes = await queueApi.getShopTokens(shopId);
            if (Array.isArray(tokRes?.data?.data)) {
              shopTokens = tokRes.data.data;
            }
          } catch (e) { }
        }

        if (targetSlug) {
          try {
            const sRes = await shopApi.getShopBySlug(targetSlug);
            const sJson = sRes?.data?.data?.stationsJson;
            if (sJson) {
              const parsed = JSON.parse(sJson);
              if (Array.isArray(parsed)) stationsList = parsed;
            }
          } catch (e) { }
        }

        let localTokens = [];
        let billingTokens = [];
        if (typeof window !== 'undefined') {
          try {
            const lStr = localStorage.getItem('ak_customer_tokens');
            if (lStr) localTokens = JSON.parse(lStr);
          } catch (e) { }
          try {
            if (targetSlug) {
              const bStr = localStorage.getItem(`ak_ready_for_billing_${targetSlug}`);
              if (bStr) billingTokens = JSON.parse(bStr);
            }
          } catch (e) { }
        }

        const nextStatuses = {};
        let completedCount = 0;
        let servingCount = 0;
        let firstWaitingNum = null;

        myTokens.forEach((mt, idx) => {
          const mtNum = normalizeNum(mt.tokenNumber || mt.displayToken);
          const mtId = mt.id ? String(mt.id) : '';
          const key = mtId || String(mtNum || idx);

          // Check backend token list
          const backendMatch = shopTokens.find(
            (st) => (mtId && String(st.id) === mtId) || (mtNum > 0 && normalizeNum(st.tokenNumber || st.displayToken) === mtNum)
          );
          // Check stationsJson (serving or recentHistory completed)
          const servingChair = stationsList.find(
            (st) => st.currentToken && ((mtId && String(st.currentToken.id) === mtId) || (mtNum > 0 && normalizeNum(st.currentToken.tokenNumber || st.currentToken.displayToken) === mtNum))
          );
          const completedInStation = stationsList.some(
            (st) => Array.isArray(st.recentHistory) && st.recentHistory.some(
              (h) => (mtId && String(h.id) === mtId) || (mtNum > 0 && normalizeNum(h.tokenNumber) === mtNum)
            )
          );
          const inBilling = Array.isArray(billingTokens) && billingTokens.some(
            (b) => (mtId && String(b.id) === mtId) || (mtNum > 0 && normalizeNum(b.tokenNumber) === mtNum)
          );
          const localMatch = Array.isArray(localTokens)
            ? localTokens.find((lt) => (mtId && String(lt.id) === mtId) || (mtNum > 0 && normalizeNum(lt.tokenNumber || lt.displayToken) === mtNum))
            : null;

          let st = 'WAITING';
          const bStatus = String(backendMatch?.status || '').toUpperCase();
          const lStatus = String(localMatch?.status || '').toUpperCase();

          if (bStatus === 'COMPLETED' || completedInStation || inBilling || lStatus === 'COMPLETED') {
            st = 'COMPLETED';
            completedCount += 1;
          } else if (servingChair || bStatus === 'SERVING' || bStatus === 'CALLED' || lStatus === 'SERVING') {
            st = 'SERVING';
            servingCount += 1;
          } else if (bStatus === 'NO_SHOW' || bStatus === 'CANCELLED') {
            st = bStatus;
          } else {
            st = 'WAITING';
            if (mtNum > 0 && (firstWaitingNum === null || mtNum < firstWaitingNum)) {
              firstWaitingNum = mtNum;
            }
          }
          nextStatuses[key] = st;
        });

        if (cancelled) return;
        setLiveMemberStatuses(nextStatuses);

        const allDone = myTokens.length > 0 && completedCount === myTokens.length;
        if (allDone) {
          setLivePeopleAhead(0);
          setLiveEstWait(0);
          setLiveEstWaitSec(0);
          setLiveTokenStatus('COMPLETED');
          const promptId = String(bookedToken.id || bookedToken.tokenNumber || 'done');
          const isStoredReviewed = typeof window !== 'undefined' && localStorage.getItem(`ak_reviewed_token_${bookedToken.id || bookedToken.tokenNumber || ''}`) === '1';
          if (!isStoredReviewed && postServicePromptedRef.current !== promptId) {
            postServicePromptedRef.current = promptId;
            setPostServiceReviewOpen(true);
          }
        } else if (servingCount > 0 && firstWaitingNum === null) {
          setLivePeopleAhead(0);
          setLiveEstWait(0);
          setLiveEstWaitSec(0);
          setLiveTokenStatus('SERVING');
        } else {
          // Calculate dynamic waiting ahead & multi-chair + live timer estimated wait
          const waitingBackend = shopTokens.filter((t) => String(t.status || '').toUpperCase() === 'WAITING');
          const defaultDurMin = Number(shop?.avgWaitMin) || 15;
          const presentChairs = stationsList.filter(
            (s) => s.active !== false && (s.attendanceStatus || (s.paused ? 'BREAK' : 'PRESENT')) === 'PRESENT'
          );

          // Build per-chair remaining busy seconds from live stationsJson
          const chairBusySec = presentChairs.length > 0
            ? presentChairs.map((ch) => {
                if (!ch.currentToken) return 0;
                const tokTotalSec = (Number(ch.currentToken.serviceDurationMin) || defaultDurMin) * 60;
                const elapsedSec = Number(ch.timerSeconds) || 0;
                return Math.max(60, tokTotalSec - elapsedSec);
              })
            : [0];

          if (waitingBackend.length > 0 && firstWaitingNum !== null) {
            const aheadTokens = waitingBackend
              .filter((t) => {
                const num = normalizeNum(t.tokenNumber || t.displayToken);
                return num > 0 && num < firstWaitingNum;
              })
              .sort((a, b) => normalizeNum(a.tokenNumber || a.displayToken) - normalizeNum(b.tokenNumber || b.displayToken));

            const aheadCount = aheadTokens.length;
            // Earliest-free-chair simulation across all active present chairs
            const simChairs = [...chairBusySec];
            aheadTokens.forEach((t) => {
              let minIdx = 0;
              for (let i = 1; i < simChairs.length; i++) {
                if (simChairs[i] < simChairs[minIdx]) minIdx = i;
              }
              simChairs[minIdx] += (Number(t.serviceDurationMin) || defaultDurMin) * 60;
            });

            const earliestFreeSec = Math.min(...simChairs);
            const estMinutes = earliestFreeSec <= 0 ? 0 : Math.ceil(earliestFreeSec / 60);
            setLivePeopleAhead(aheadCount);
            setLiveEstWaitSec(earliestFreeSec);
            setLiveEstWait(estMinutes);
          } else if (shopTokens.length > 0 && firstWaitingNum !== null) {
            const earliestFreeSec = Math.min(...chairBusySec);
            setLivePeopleAhead(0);
            setLiveEstWaitSec(earliestFreeSec);
            setLiveEstWait(earliestFreeSec <= 0 ? 0 : Math.ceil(earliestFreeSec / 60));
          }
          setLiveTokenStatus(servingCount > 0 ? 'SERVING' : 'WAITING');
        }
      } catch (e) { }
    };

    syncLiveQueue();
    const timer = setInterval(syncLiveQueue, 4000);
    const countdown = setInterval(() => {
      setLiveEstWaitSec((prev) => {
        if (prev <= 1) {
          setLiveEstWait(0);
          return 0;
        }
        const next = prev - 1;
        setLiveEstWait(Math.ceil(next / 60));
        return next;
      });
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearInterval(countdown);
    };
  }, [bookedToken, shop?.id, slug]);

  // OTP Verification State
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [otpSuccessMessage, setOtpSuccessMessage] = useState('');
  const [ratingSummary, setRatingSummary] = useState({ averageRating: 0.0, reviewCount: 0, reviews: [] });
  const [showAllReviews, setShowAllReviews] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [shopBroadcast, setShopBroadcast] = useState(null);

  // Handle closing open modals on mobile back button
  useEffect(() => {
    if (!showOtpModal && !showAllReviews) return;

    window.history.pushState({ modal_open: true }, '');

    const handleModalPop = () => {
      if (showOtpModal) setShowOtpModal(false);
      if (showAllReviews) setShowAllReviews(false);
    };

    window.addEventListener('popstate', handleModalPop, { once: true });
    return () => {
      window.removeEventListener('popstate', handleModalPop);
    };
  }, [showOtpModal, showAllReviews]);

  // BRD FR-1103: Multi-reply and follow-up comment thread states
  const [activeReplyReviewId, setActiveReplyReviewId] = useState(null);
  const [replyInputText, setReplyInputText] = useState('');
  const [replyAuthorName, setReplyAuthorName] = useState('');
  const [replyAuthorRole, setReplyAuthorRole] = useState('CUSTOMER');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [writeReviewModalOpen, setWriteReviewModalOpen] = useState(false);
  const [newReviewStars, setNewReviewStars] = useState(5);
  const [newReviewName, setNewReviewName] = useState('');
  const [newReviewComment, setNewReviewComment] = useState('');
  const [newReviewTags, setNewReviewTags] = useState(['ON_TIME', 'BEHAVIOUR']);
  const [newReviewSubmitting, setNewReviewSubmitting] = useState(false);
  const [photoFitMode, setPhotoFitMode] = useState('CONTAIN'); // 'CONTAIN' | 'COVER'
  const [servicePickerTarget, setServicePickerTarget] = useState(null); // null | 'MAIN' | number
  const [previewPhoto, setPreviewPhoto] = useState(null);

  // Lock background page scroll whenever a full-page view/overlay is open
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const isOverlayOpen = servicePickerTarget !== null || writeReviewModalOpen || Boolean(previewPhoto) || showOtpModal || activeTokenMemberIdx !== null;
    if (!isOverlayOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [servicePickerTarget, writeReviewModalOpen, previewPhoto, showOtpModal, activeTokenMemberIdx]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      enforceCleanSlate();
      const role = localStorage.getItem('ak_role');
      const cName = localStorage.getItem('ak_customer_name');
      if (role === 'MERCHANT') {
        setReplyAuthorRole('MERCHANT');
        setReplyAuthorName(shop?.name || 'Shopkeeper');
      } else if (cName) {
        setReplyAuthorRole('CUSTOMER');
        setReplyAuthorName(cName);
        setNewReviewName(cName);
      } else {
        setReplyAuthorRole('CUSTOMER');
        setReplyAuthorName('Customer');
        setNewReviewName('Customer');
      }
    }
  }, [shop?.name]);

  const handlePostReplyToReview = async (review) => {
    if (!replyInputText.trim()) return;
    setReplySubmitting(true);
    const text = replyInputText.trim();
    const isMerch = replyAuthorRole === 'MERCHANT';
    const author = replyAuthorName.trim() || (isMerch ? (shop?.name || 'Shopkeeper') : 'Customer');
    const nowIso = new Date().toISOString();
    const replyDate = 'Today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const newReplyItem = {
      id: 'rep-' + Date.now(),
      authorName: author,
      role: isMerch ? 'MERCHANT' : 'CUSTOMER',
      text: text,
      createdAt: nowIso,
      date: replyDate
    };

    setRatingSummary(prev => {
      if (!prev) return prev;
      const reviews = (prev.reviews || []).map(r => {
        if (r.id === review.id || (review.tokenId && r.tokenId === review.tokenId)) {
          const oldReplies = Array.isArray(r.replies) ? r.replies : (r.reply || r.merchantReply ? [{
            id: 'rep-old',
            authorName: shop?.name || 'Shopkeeper',
            role: 'MERCHANT',
            text: r.reply || r.merchantReply,
            createdAt: r.replyAt || nowIso,
            date: r.merchantReplyDate || 'Recent'
          }] : []);

          return {
            ...r,
            replies: [...oldReplies, newReplyItem],
            reply: isMerch ? text : (r.reply || r.merchantReply || text),
            merchantReply: isMerch ? text : (r.merchantReply || r.reply || text),
            replyAt: isMerch ? nowIso : r.replyAt,
            merchantReplyDate: isMerch ? replyDate : r.merchantReplyDate
          };
        }
        return r;
      });

      const curSlug = (shop?.slug || slug || '').toLowerCase();
      if (curSlug && typeof window !== 'undefined') {
        try {
          const key = `ak_merchant_reviews_${curSlug}`;
          localStorage.setItem(key, JSON.stringify(reviews));
          window.dispatchEvent(new Event('storage'));
        } catch (e) { }
      }

      return {
        ...prev,
        reviews
      };
    });

    if (isMerch && shop?.id && review.id && String(review.id).length > 20) {
      try {
        await reviewApi.replyToReview(shop.id, review.id, text).catch(() => { });
      } catch (e) { }
    }

    setReplyInputText('');
    setActiveReplyReviewId(null);
    setReplySubmitting(false);
  };

  const handleSubmitDirectReview = async (e) => {
    if (e) e.preventDefault();
    if (!newReviewComment.trim()) return;
    setNewReviewSubmitting(true);
    const author = newReviewName.trim() || 'Verified Customer';
    const curSlug = (shop?.slug || slug || '').toLowerCase();
    const nowIso = new Date().toISOString();
    let backendReview = null;

    // Persist to database so shopkeeper and all customers see it across devices
    if (shop?.id) {
      try {
        const res = await reviewApi.submitReview({
          shopId: shop.id,
          stars: newReviewStars,
          text: newReviewComment.trim(),
          tags: newReviewTags,
          customerName: author
        });
        if (res?.data?.data) {
          backendReview = res.data.data;
        }
      } catch (err) {
        console.warn("Backend review submission fallback:", err?.message);
      }
    }

    const newRev = {
      id: backendReview?.id || ('rev-' + Date.now()),
      shopSlug: curSlug,
      customerName: author,
      stars: newReviewStars,
      text: newReviewComment.trim(),
      comment: newReviewComment.trim(),
      tags: newReviewTags.map(t => t === 'ON_TIME' ? '⏱️ On-Time Turn' : t === 'BEHAVIOUR' ? '🤝 Polite Staff' : '✨ Fair Wait'),
      date: 'Today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAt: nowIso,
      verifiedVisit: true,
      replies: []
    };

    if (curSlug && typeof window !== 'undefined') {
      try {
        const key = `ak_merchant_reviews_${curSlug}`;
        const existing = JSON.parse(localStorage.getItem(key) || '[]');
        const updated = [newRev, ...existing.filter(r => r.id !== newRev.id)];
        localStorage.setItem(key, JSON.stringify(updated));
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }
    }

    setRatingSummary(prev => {
      const existingReviews = prev?.reviews || [];
      const updated = [newRev, ...existingReviews.filter(r => r.id !== newRev.id)];
      const totalStars = updated.reduce((s, r) => s + (Number(r.stars) || 0), 0);
      const avg = updated.length > 0 ? Math.min(5.0, Math.max(1.0, Math.round((totalStars / updated.length) * 10) / 10)) : 0.0;
      return {
        averageRating: avg,
        reviewCount: updated.length,
        etaAccuracyScore: prev?.etaAccuracyScore || 'Live',
        reviews: updated
      };
    });

    setNewReviewComment('');
    setWriteReviewModalOpen(false);
    setNewReviewSubmitting(false);
  };

  // BRD FR-708 / FR-405: Check for Emergency Flash Queue Broadcast Notice
  useEffect(() => {
    const checkBroadcast = () => {
      if (typeof window === 'undefined' || !slug) return;
      try {
        const saved = localStorage.getItem(`ak_shop_broadcast_${slug.toLowerCase()}`);
        if (saved) {
          const obj = JSON.parse(saved);
          if (obj && obj.active && (!obj.expiresAt || new Date(obj.expiresAt).getTime() > Date.now())) {
            setShopBroadcast(obj);
            return;
          }
        }
        setShopBroadcast(null);
      } catch (e) {
        setShopBroadcast(null);
      }
    };
    checkBroadcast();
    window.addEventListener('storage', checkBroadcast);
    return () => window.removeEventListener('storage', checkBroadcast);
  }, [slug]);

  // BRD FR-604 / FR-1201: Load Merchant's customized Service Rate Card (from cloud DB or local cache)
  const [customServices, setCustomServices] = useState([]);
  useEffect(() => {
    const loadServices = () => {
      if (typeof window === 'undefined' || !slug) return;
      if (shop?.servicesJson) {
        try {
          const parsedCloud = JSON.parse(shop.servicesJson);
          if (Array.isArray(parsedCloud) && parsedCloud.length > 0) {
            setCustomServices(parsedCloud.filter(s => s.active !== false));
            return;
          }
        } catch (e) { }
      }
      try {
        const saved = localStorage.getItem(`ak_shop_services_${slug.toLowerCase()}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setCustomServices(parsed.filter(s => s.active !== false));
            return;
          }
        }
      } catch (e) { }
    };
    loadServices();
    window.addEventListener('storage', loadServices);
    return () => window.removeEventListener('storage', loadServices);
  }, [slug, shop?.servicesJson]);

  // BRD FR-709: Load Merchant's Multi-Counter Stations (Barbers, Doctors, Chambers)
  const [shopStations, setShopStations] = useState([]);
  const [preferredStation, setPreferredStation] = useState('');

  useEffect(() => {
    const loadStations = () => {
      if (typeof window === 'undefined' || !slug) return;
      try {
        const saved = localStorage.getItem(`ak_shop_stations_${slug.toLowerCase()}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setShopStations(parsed.filter(s => s.active !== false));
            return;
          }
        }
      } catch (e) { }
    };
    loadStations();
    window.addEventListener('storage', loadStations);
    return () => window.removeEventListener('storage', loadStations);
  }, [slug]);

  // Shopkeeper uploaded photos (separated into Profile Cover vs Work Showcase)
  const [shopProfilePhoto, setShopProfilePhoto] = useState(null);
  const [shopPhotos, setShopPhotos] = useState([]);

  useEffect(() => {
    const applyPhotosArray = (arr) => {
      const clean = arr.filter(p => p && p.id !== 'def-1' && p.id !== 'def-2');
      const profile = clean.find(p => p.type === 'PROFILE') || null;
      const work = clean.filter(p => p.type !== 'PROFILE');
      setShopProfilePhoto(profile ? (profile.url || profile.dataUrl || null) : null);
      setShopPhotos(work);
    };
    const loadPhotos = () => {
      if (typeof window === 'undefined' || !slug) return;
      if (shop?.photosJson) {
        try {
          const parsedCloud = JSON.parse(shop.photosJson);
          if (Array.isArray(parsedCloud)) {
            applyPhotosArray(parsedCloud);
            return;
          }
        } catch (e) { }
      }
      try {
        const saved = localStorage.getItem(`ak_shop_photos_${slug.toLowerCase()}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            applyPhotosArray(parsed);
            return;
          }
        }
        setShopProfilePhoto(null);
        setShopPhotos([]);
      } catch (e) {
        setShopProfilePhoto(null);
        setShopPhotos([]);
      }
    };
    loadPhotos();
    window.addEventListener('storage', loadPhotos);
    return () => window.removeEventListener('storage', loadPhotos);
  }, [slug, shop?.photosJson]);

  // Multi-service selection & Custom list states
  const [selectedServicesList, setSelectedServicesList] = useState([]);
  const [customServiceInput, setCustomServiceInput] = useState('');

  // Rate card expand & search states
  const [rateCardExpanded, setRateCardExpanded] = useState(false);
  const [rateCardSearchQuery, setRateCardSearchQuery] = useState('');

  // Review pagination
  const [reviewPage, setReviewPage] = useState(1);
  const reviewsPerPage = 5;

  const formatServicesSummary = (list) => {
    if (!Array.isArray(list) || list.length === 0) return '';
    const namesStr = list.map(u => u.price > 0 ? `${u.name} (₹${u.price})` : u.name).join(', ');
    const total = list.reduce((s, u) => s + (u.price || 0), 0);
    const totalTime = list.reduce((s, u) => s + (u.duration || u.durationMin || 15), 0);
    return `${namesStr}${total > 0 ? ` • Total: ₹${total}` : ''} • ~${totalTime}m`;
  };

  const handleToggleServiceSelection = (srv) => {
    const sName = typeof srv === 'string' ? srv : srv.name;
    const sPrice = typeof srv === 'object' && srv.price ? Number(srv.price) : 0;
    const sDuration = typeof srv === 'object' && (srv.duration || srv.durationMin) ? Number(srv.duration || srv.durationMin) : 15;

    setSelectedServicesList(prev => {
      const exists = prev.find(item => item.name.toLowerCase() === sName.toLowerCase());
      const next = exists
        ? prev.filter(item => item.name.toLowerCase() !== sName.toLowerCase())
        : [...prev, { id: 'srv-' + Date.now() + Math.random(), name: sName, price: sPrice, duration: sDuration }];
      setCustomerPurpose(formatServicesSummary(next));
      return next;
    });
  };

  const handleAddCustomServiceToList = (e) => {
    if (e) e.preventDefault();
    if (!customServiceInput.trim()) return;
    const name = customServiceInput.trim();
    setSelectedServicesList(prev => {
      const next = [...prev, { id: 'custom-' + Date.now(), name, price: 0, duration: 15 }];
      setCustomerPurpose(formatServicesSummary(next));
      return next;
    });
    setCustomServiceInput('');
  };

  const handleRemoveServiceFromList = (id) => {
    setSelectedServicesList(prev => {
      const next = prev.filter(item => item.id !== id);
      setCustomerPurpose(formatServicesSummary(next));
      return next;
    });
  };

  const handleToggleCompanionService = (compIdx, srv) => {
    const sName = typeof srv === 'string' ? srv : srv.name;
    const sPrice = typeof srv === 'object' && srv.price ? Number(srv.price) : 0;
    const sDuration = typeof srv === 'object' && (srv.duration || srv.durationMin) ? Number(srv.duration || srv.durationMin) : 15;

    setCompanionDetails(prev => prev.map((comp, i) => {
      if (i !== compIdx) return comp;
      const cur = Array.isArray(comp.selectedServices) ? comp.selectedServices : [];
      const exists = cur.some(item => item.name.toLowerCase() === sName.toLowerCase());
      const next = exists
        ? cur.filter(item => item.name.toLowerCase() !== sName.toLowerCase())
        : [...cur, { id: 'comp-srv-' + Date.now() + Math.random(), name: sName, price: sPrice, duration: sDuration }];
      return { ...comp, selectedServices: next, purpose: formatServicesSummary(next) };
    }));
  };

  const handleAddCompanionCustomService = (compIdx) => {
    setCompanionDetails(prev => prev.map((comp, i) => {
      if (i !== compIdx) return comp;
      const name = (comp.customInput || '').trim();
      if (!name) return comp;
      const cur = Array.isArray(comp.selectedServices) ? comp.selectedServices : [];
      const next = [...cur, { id: 'comp-custom-' + Date.now() + Math.random(), name, price: 0, duration: 15 }];
      return { ...comp, selectedServices: next, purpose: formatServicesSummary(next), customInput: '' };
    }));
  };

  const handleRemoveCompanionService = (compIdx, id) => {
    setCompanionDetails(prev => prev.map((comp, i) => {
      if (i !== compIdx) return comp;
      const cur = Array.isArray(comp.selectedServices) ? comp.selectedServices : [];
      const next = cur.filter(item => item.id !== id);
      return { ...comp, selectedServices: next, purpose: formatServicesSummary(next) };
    }));
  };

  useEffect(() => {
    if (slug) {
      const favs = getFavoriteShopSlugs();
      setIsFavorite(favs.includes(slug));
    }
  }, [slug]);

  const handleToggleFavorite = () => {
    if (!slug) return;
    const nextState = toggleFavoriteShopSlug(slug);
    setIsFavorite(nextState);
  };

  // Effective group size calculated from selection
  const parsedCustomCount = parseInt(customCount, 10);
  const effectiveGroupSize = selectedGroupMode === '1'
    ? 1
    : selectedGroupMode === '2'
      ? 2
      : Math.max(3, Number.isNaN(parsedCustomCount) ? 3 : Math.min(50, parsedCustomCount));

  // Sync companionDetails array whenever group size changes
  useEffect(() => {
    const companionCount = Math.max(0, effectiveGroupSize - 1);
    setCompanionDetails(prev => {
      const next = [];
      for (let i = 0; i < companionCount; i++) {
        next.push(prev[i] || { name: '', purpose: '', selectedServices: [], customInput: '' });
      }
      return next;
    });
  }, [effectiveGroupSize]);

  // Auto-fill phone and name if previously logged in as customer
  const [userRole, setUserRole] = useState('GUEST');
  const [activeMerchantShop, setActiveMerchantShop] = useState(null);
  const [isCustomerAuthenticated, setIsCustomerAuthenticated] = useState(false);
  const [myActiveTokenCount, setMyActiveTokenCount] = useState(0);
  const [tokenLimitReached, setTokenLimitReached] = useState(false);
  const [customerEmail, setCustomerEmail] = useState('');
  const [googleBookingLoading, setGoogleBookingLoading] = useState(false);

  useEffect(() => {
    if (!isCustomerAuthenticated || userRole === 'MERCHANT') {
      setMyActiveTokenCount(0);
      setTokenLimitReached(false);
      return;
    }
    let cancelled = false;
    const checkActiveTokens = async () => {
      try {
        const res = await queueApi.getMyActiveTokens();
        const list = Array.isArray(res?.data?.data) ? res.data.data : [];
        if (!cancelled) {
          setMyActiveTokenCount(list.length);
          setTokenLimitReached(false);
        }
      } catch (e) { }
    };
    checkActiveTokens();
    return () => { cancelled = true; };
  }, [isCustomerAuthenticated, userRole, bookedToken]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      enforceCleanSlate();
      const role = localStorage.getItem('ak_role');
      const token = localStorage.getItem('ak_token');
      const loggedIn = localStorage.getItem('ak_logged_in') === 'true';
      const savedPhone = localStorage.getItem('ak_phone');
      const savedName = localStorage.getItem('ak_customer_name');
      const savedAge = localStorage.getItem('ak_customer_age');
      const savedEmail = localStorage.getItem('ak_email');

      setUserRole(role || 'GUEST');

      const savedMerchant = localStorage.getItem('ak_active_merchant_shop');
      if (savedMerchant) {
        try {
          setActiveMerchantShop(JSON.parse(savedMerchant));
        } catch (e) { }
      }

      if (savedPhone) setCustomerPhone(savedPhone);
      if (savedName) setCustomerName(savedName);
      if (savedAge) setCustomerAge(savedAge);
      if (savedEmail) setCustomerEmail(savedEmail);

      const isAuthed = ((loggedIn && !!token) || (role === 'CUSTOMER' && !!token)) && role !== 'MERCHANT';
      setIsCustomerAuthenticated(!!isAuthed);
    }

    const handleStorageChange = () => {
      if (typeof window !== 'undefined') {
        const role = localStorage.getItem('ak_role');
        const token = localStorage.getItem('ak_token');
        const loggedIn = localStorage.getItem('ak_logged_in') === 'true';
        const savedPhone = localStorage.getItem('ak_phone');
        const savedName = localStorage.getItem('ak_customer_name');
        const savedAge = localStorage.getItem('ak_customer_age');
        const savedEmail = localStorage.getItem('ak_email');

        setUserRole(role || 'GUEST');
        if (savedPhone) setCustomerPhone(savedPhone);
        if (savedName) setCustomerName(savedName);
        if (savedAge) setCustomerAge(savedAge);
        if (savedEmail) setCustomerEmail(savedEmail);

        const isAuthed = ((loggedIn && !!token) || (role === 'CUSTOMER' && !!token)) && role !== 'MERCHANT';
        setIsCustomerAuthenticated(!!isAuthed);
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  const completeBookingGoogleAuth = async (googleUser) => {
    const res = await authApi.googleLogin({
      email: googleUser.email,
      name: googleUser.displayName,
      phone: googleUser.phoneNumber,
      googleId: googleUser.uid,
      role: 'CUSTOMER'
    });

    const token = res?.data?.data?.token;
    if (!token) {
      throw new Error("Login failed. No token returned from server.");
    }

    const name = res?.data?.data?.name || googleUser.displayName || 'Customer';
    const phone = res?.data?.data?.phone || googleUser.phoneNumber || '';

    localStorage.setItem('ak_token', token);
    localStorage.setItem('ak_role', 'CUSTOMER');
    localStorage.setItem('ak_logged_in', 'true');
    localStorage.setItem('ak_customer_name', name);
    if (phone) localStorage.setItem('ak_phone', phone);
    if (googleUser.email) localStorage.setItem('ak_email', googleUser.email);

    setCustomerName(name);
    if (phone) setCustomerPhone(phone.replace(/\D/g, '').slice(-10));
    if (googleUser.email) setCustomerEmail(googleUser.email);
    setIsCustomerAuthenticated(true);
    setUserRole('CUSTOMER');

    window.dispatchEvent(new Event('storage'));
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (sessionStorage.getItem('ak_google_redirect_context') !== 'booking') return;
    (async () => {
      try {
        const redirectUser = await consumeGoogleRedirectResult();
        sessionStorage.removeItem('ak_google_redirect_context');
        if (redirectUser) {
          setGoogleBookingLoading(true);
          await completeBookingGoogleAuth(redirectUser);
        }
      } catch (err) {
        setErrorMsg(err?.response?.data?.message || err.message || 'Google Sign-In failed.');
      } finally {
        setGoogleBookingLoading(false);
      }
    })();
  }, []);

  const handleGoogleSignInForBooking = async () => {
    try {
      setGoogleBookingLoading(true);
      setErrorMsg('');
      const googleUser = await signInWithGoogle('booking');
      if (!googleUser || googleUser.redirected) return;
      await completeBookingGoogleAuth(googleUser);
    } catch (err) {
      console.error("Google booking login error:", err);
      setErrorMsg(err?.response?.data?.message || err.message || 'Google Sign-In failed.');
    } finally {
      setGoogleBookingLoading(false);
    }
  };

  // Fetch genuine shop by slug strictly from backend API and poll live status/queue every 5s
  useEffect(() => {
    if (!slug) {
      setLoadingShop(false);
      return;
    }

    let cancelled = false;

    const loadShopAndStatus = async (isInitial = false) => {
      if (isInitial) setLoadingShop(true);
      try {
        const res = await shopApi.getShopBySlug(slug);
        if (cancelled) return;
        if (res?.data?.data) {
          const data = res.data.data;
          if (!data.imageUrl && data.photosJson) {
            try {
              const parsedPhotos = JSON.parse(data.photosJson);
              if (Array.isArray(parsedPhotos)) {
                const prof = parsedPhotos.find(p => p && p.type === 'PROFILE');
                data.imageUrl = prof ? (prof.url || prof.dataUrl || null) : null;
              }
            } catch (e) { }
          }
          try {
            const qRes = await shopApi.getQueueStatus(data.id);
            const qData = qRes?.data?.data;
            if (qData) {
              data.waitingCount = qData.waitingCount !== undefined ? qData.waitingCount : 0;
              data.estimatedWaitMin = qData.estimatedWaitMin !== undefined ? qData.estimatedWaitMin : 0;
              data.totalTokensIssued = qData.totalTokensIssued !== undefined ? qData.totalTokensIssued : 0;
              data.sessionStatus = qData.sessionStatus || null;
              data.acceptingTokens = qData.acceptingTokens !== undefined ? qData.acceptingTokens : true;
            } else {
              data.waitingCount = 0;
              data.estimatedWaitMin = 0;
            }
          } catch (qe) {
            data.waitingCount = 0;
            data.estimatedWaitMin = 0;
          }
          if (!cancelled) setShop(data);
        } else if (isInitial && !cancelled) {
          setShop(null);
        }
      } catch {
        if (isInitial && !cancelled) setShop(null);
      } finally {
        if (isInitial && !cancelled) setLoadingShop(false);
      }
    };

    loadShopAndStatus(true);
    const intervalId = setInterval(() => loadShopAndStatus(false), 5000);
    const onFocus = () => loadShopAndStatus(false);
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [slug]);

  // Fetch verified shop reviews and rating summary (BRD Section 22) - Accessible publicly to Guests & all users
  useEffect(() => {
    let isMounted = true;
    const loadAllReviews = async () => {
      let cloudSummary = null;
      if (shop?.id && shop.id.includes('-')) {
        try {
          const res = await reviewApi.getShopReviews(shop.id);
          if (res?.data?.data) {
            cloudSummary = res.data.data;
          }
        } catch (err) {
          console.warn("Reviews fetch fallback:", err?.message);
        }
      }

      // Read local storage reviews for this shop slug
      const currentSlug = (shop?.slug || slug || '').toLowerCase();
      let localReviews = [];
      try {
        if (currentSlug) {
          const key = `ak_merchant_reviews_${currentSlug}`;
          const saved = localStorage.getItem(key);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) localReviews.push(...parsed);
          }
        }
        // Also check customer history reviews
        const histStr = localStorage.getItem('ak_customer_history');
        if (histStr) {
          const hist = JSON.parse(histStr);
          if (Array.isArray(hist)) {
            hist.forEach(h => {
              if (h.rating && (h.shopSlug === currentSlug || h.shopName === shop?.name)) {
                localReviews.push({
                  id: h.id || `hist-${h.displayToken}`,
                  customerName: h.customerName || 'Customer',
                  stars: h.rating,
                  text: h.reviewComment || h.comment || '',
                  tags: h.reviewTags || [],
                  merchantReply: h.merchantReply || h.reply || null,
                  reply: h.reply || h.merchantReply || null,
                  replyAt: h.replyAt || h.merchantReplyDate || null,
                  createdAt: h.completedAt || h.createdAt || new Date().toISOString()
                });
              }
            });
          }
        }
      } catch (e) { }

      // Merge cloud and local reviews
      const map = new Map();
      if (cloudSummary?.reviews && Array.isArray(cloudSummary.reviews)) {
        cloudSummary.reviews.forEach(r => {
          const key = r.id || `${r.customerName}_${r.stars}_${r.text}`;
          map.set(key, { ...r });
        });
      }
      localReviews.forEach(r => {
        const key = r.id || `${r.customerName}_${r.stars}_${r.text}`;
        if (map.has(key)) {
          const existing = map.get(key);
          map.set(key, {
            ...existing,
            ...r,
            reply: r.reply || existing.reply || r.merchantReply || existing.merchantReply,
            merchantReply: r.merchantReply || existing.merchantReply || r.reply || existing.reply,
            replyAt: r.replyAt || existing.replyAt || r.merchantReplyDate || existing.merchantReplyDate
          });
        } else {
          map.set(key, { ...r });
        }
      });

      const combinedReviews = Array.from(map.values());
      if (!isMounted) return;

      if (combinedReviews.length > 0) {
        const totalStars = combinedReviews.reduce((sum, r) => sum + (Number(r.stars) || 0), 0);
        const avg = Math.min(5.0, Math.max(1.0, Math.round((totalStars / combinedReviews.length) * 10) / 10));
        setRatingSummary({
          averageRating: avg,
          reviewCount: combinedReviews.length,
          etaAccuracyScore: cloudSummary?.etaAccuracyScore || 'Live',
          reviews: combinedReviews
        });
      } else {
        setRatingSummary({
          averageRating: 0.0,
          reviewCount: 0,
          etaAccuracyScore: 'New Shop',
          reviews: []
        });
      }
    };

    loadAllReviews();
    const handleStorageChange = () => loadAllReviews();
    window.addEventListener('storage', handleStorageChange);
    return () => {
      isMounted = false;
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [shop?.id, shop?.slug, slug]);

  const serviceSuggestions = customServices.length > 0
    ? customServices.map(s => s.price > 0 ? `${s.name} (₹${s.price})` : s.name)
    : getCategoryServices(shop?.categoryName);

  // Initiate Booking
  const handleInitiateBooking = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    // Validate 10-digit Indian Mobile Number
    const cleanPhone = customerPhone.replace(/\D/g, '').slice(-10);

    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setErrorMsg("Please enter a valid 10-digit Indian mobile number (starting with 6-9)");
      return;
    }

    if (!customerName.trim()) {
      setErrorMsg("Please enter your full name.");
      return;
    }

    // Age is optional
    let finalAge = null;
    if (customerAge && String(customerAge).trim()) {
      const ageNum = parseInt(customerAge, 10);
      if (isNaN(ageNum) || ageNum < 5 || ageNum > 115) {
        setErrorMsg("Please enter a valid age (5 to 115 years).");
        return;
      }
      finalAge = ageNum;
    }

    const token = typeof window !== 'undefined' ? localStorage.getItem('ak_token') : null;
    const loggedIn = typeof window !== 'undefined' ? localStorage.getItem('ak_logged_in') === 'true' : false;
    const role = typeof window !== 'undefined' ? localStorage.getItem('ak_role') : null;

    // Strict customer authentication check: Block dummy number bookings without login!
    if (!isCustomerAuthenticated || !token || (!loggedIn && role !== 'CUSTOMER') || role === 'MERCHANT') {
      setIsCustomerAuthenticated(false);
      setErrorMsg("Please login or register first to book a token. Dummy data bookings are not allowed.");
      return;
    }

    // Save verified customer info to session
    if (typeof window !== 'undefined') {
      localStorage.setItem('ak_phone', cleanPhone);
      localStorage.setItem('ak_customer_name', customerName.trim());
      if (finalAge !== null) {
        localStorage.setItem('ak_customer_age', String(finalAge));
      }
    }

    // Directly join queue for verified customer
    await executeJoinQueue(cleanPhone);
  };

  // Verify OTP and Complete Queue Token Generation (If OTP flow used)
  const handleVerifyOtpAndJoin = async (e) => {
    e.preventDefault();
    if (!otp || otp.length < 4) {
      setOtpError('Please enter the 4-digit verification code');
      return;
    }

    try {
      setOtpLoading(true);
      setOtpError('');

      const cleanPhone = customerPhone.trim();
      const res = await authApi.verifyOtp(cleanPhone, otp);

      if (res?.data?.data?.token) {
        localStorage.setItem('ak_token', res.data.data.token);
        localStorage.setItem('ak_phone', cleanPhone);
        localStorage.setItem('ak_logged_in', 'true');
        localStorage.setItem('ak_role', 'CUSTOMER');
        setIsCustomerAuthenticated(true);
      }

      setShowOtpModal(false);
      await executeJoinQueue(cleanPhone);
    } catch (err) {
      setOtpError(err?.response?.data?.message || 'Invalid verification code. Please enter the valid OTP.');
    } finally {
      setOtpLoading(false);
    }
  };

  const rawShopStatus = String(shop?.status || 'OPEN').toUpperCase();
  const rawSessionStatus = String(shop?.sessionStatus || '').toUpperCase();
  const weeklyOffInfo = isShopWeeklyOffToday(shop?.weeklyOff);
  const isShopClosed = rawShopStatus === 'CLOSED' || weeklyOffInfo.isOffToday;
  const isShopBreak = !isShopClosed && (rawShopStatus === 'PAUSED' || rawShopStatus === 'BREAK' || rawSessionStatus === 'PAUSED');
  const isAcceptingTokens = !isShopClosed && !isShopBreak && (rawShopStatus === 'OPEN' || rawShopStatus === 'BUSY' || shop?.acceptingTokens !== false);
  const displayStatusLabel = weeklyOffInfo.isOffToday
    ? `OFF (${weeklyOffInfo.todayDayName.slice(0, 3).toUpperCase()})`
    : isShopClosed
      ? 'CLOSED'
      : isShopBreak
        ? 'BREAK'
        : (rawShopStatus || 'OPEN');
  const statusBadgeClass = isShopClosed
    ? 'bg-rose-600 text-white'
    : isShopBreak
      ? 'bg-amber-500 text-white'
      : 'bg-[#176B65] text-white';

  // Execute Join Queue Request to Backend
  const executeJoinQueue = async (phone) => {
    try {
      if (isShopClosed) {
        setErrorMsg('Shop is currently CLOSED. Tokens cannot be generated right now.');
        return;
      }
      if (isShopBreak || !isAcceptingTokens) {
        setErrorMsg('Shop is currently on BREAK. Token generation is temporarily paused.');
        return;
      }
      setBooking(true);
      setErrorMsg('');

      // Build member names list with purpose notes
      const mainName = customerName?.trim() || 'Customer';

      const memberEntries = [mainName];
      for (let i = 0; i < companionDetails.length; i++) {
        const comp = companionDetails[i];
        const cName = comp.name?.trim() || `Companion ${i + 2}`;
        memberEntries.push(cName);
      }

      // Clean 10-digit Indian mobile number
      const cleanPhone = (phone || '').replace(/\D/g, '').slice(-10);

      // Backend shop UUID
      const validShopId = shop?.id;

      // Live check against backend queue status before issuing tokens so remaining cap is enforced in real time
      if (validShopId && String(validShopId).includes('-')) {
        try {
          const qCheck = await shopApi.getQueueStatus(validShopId);
          const qLive = qCheck?.data?.data;
          if (qLive) {
            const liveIssued = Number(qLive.totalTokensIssued) || 0;
            const liveCap = Number(shop?.tokenCap) || 50;
            const liveLeft = Math.max(0, liveCap - liveIssued);
            setShop((prev) => prev ? {
              ...prev,
              totalTokensIssued: liveIssued,
              waitingCount: qLive.waitingCount ?? prev.waitingCount
            } : prev);
            if (liveLeft <= 0) {
              setErrorMsg('Tokens are not available today. Daily limit reached.');
              return;
            }
            if (effectiveGroupSize > liveLeft) {
              setErrorMsg(`Only ${liveLeft} ${liveLeft === 1 ? 'token is' : 'tokens are'} left today. Please reduce the number of people to ${liveLeft} or fewer.`);
              return;
            }
          }
        } catch (e) { }
      }

      const selectedNames = selectedServicesList.map(s => s.price > 0 ? `${s.name} (₹${s.price})` : s.name);
      const totalServiceTime = selectedServicesList.reduce((acc, s) => acc + (s.duration || s.durationMin || 15), 0) || (shop?.avgWaitMin || 15);

      const payload = {
        customerName: mainName,
        customerPhone: cleanPhone,
        groupSize: effectiveGroupSize,
        memberNames: memberEntries,
        selectedServices: selectedNames.length > 0 ? selectedNames : (customerPurpose ? [customerPurpose] : ['General Service']),
        serviceDurationMin: totalServiceTime,
        source: 'APP',
      };

      let finalToken = null;

      try {
        const res = await queueApi.joinQueue(validShopId, payload);
        if (res?.data?.data) {
          finalToken = {
            ...res.data.data,
            customerName: mainName,
            customerPhone: phone ? phone.replace(/\D/g, '').slice(-10) : '',
            shopName: shop.name,
            shopSlug: shop.slug,
            address: shop.address,
            lat: shop.lat,
            lng: shop.lng,
            imageUrl: shop.imageUrl,
            groupSize: effectiveGroupSize,
            customerPurpose: customerPurpose || selectedNames.join(', ') || 'General Service',
            selectedServices: customerPurpose || selectedNames.join(', ') || 'General Service',
            service: customerPurpose || selectedNames.join(', ') || 'General Service',
            companions: companionDetails,
            preferredStation: preferredStation || null,
          };
        }
      } catch (backendErr) {
        console.warn('Backend queue join fallback:', backendErr);
        const status = backendErr?.response?.status;
        const msg = backendErr?.response?.data?.message;
        if ((status && status >= 400 && status < 500) || msg) {
          setErrorMsg(msg || 'Unable to generate token right now. Please check shop status.');
          return;
        }
      }

      // Local Fallback Token if offline or backend error
      if (!finalToken) {
        const randomNum = Math.floor(10 + Math.random() * 80);
        const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';
        finalToken = {
          id: String(Date.now()),
          displayToken: `${shop.name.charAt(0).toUpperCase()}-0${randomNum}`,
          tokenNumber: randomNum,
          groupSize: effectiveGroupSize,
          memberNames: memberEntries,
          customerPurpose: customerPurpose || selectedNames.join(', ') || 'General Service',
          selectedServices: customerPurpose || selectedNames.join(', ') || 'General Service',
          service: customerPurpose || selectedNames.join(', ') || 'General Service',
          companions: companionDetails,
          preferredStation: preferredStation || null,
          peopleAhead: shop.waitingCount ?? 2,
          estimatedWaitMin: shop.estimatedWaitMin ?? 15,
          shopName: shop.name,
          address: shop.address,
          status: 'WAITING',
          joinedAt: new Date().toISOString(),
          customerName: mainName,
          customerPhone: cleanPhone,
          imageUrl: shop.imageUrl,
          shopSlug: shop.slug,
        };
      }

      // Save to customer's active token list in localStorage
      // If groupSize > 1, create distinct individual token passes so each member can be independently called, assigned to chairs, and paid!
      const primaryNum = Number(String(finalToken.tokenNumber || '').replace(/\D/g, '')) || Math.floor(10 + Math.random() * 80);
      const cleanPhoneForTokens = phone ? phone.replace(/\D/g, '').slice(-10) : '';
      const sharedGroupId = `grp-${finalToken.id || primaryNum}-${Date.now()}`;

      // Helper to format companion displayToken matching primary token format (e.g. #7 -> #8, or AK-007 -> AK-008)
      const formatCompanionDisplayToken = (baseDisplay, num, prefix) => {
        if (baseDisplay && baseDisplay.startsWith('#')) {
          return `${num}`;
        }
        if (baseDisplay && baseDisplay.includes('-')) {
          const parts = baseDisplay.split('-');
          const pre = parts.slice(0, -1).join('-');
          const digits = parts[parts.length - 1];
          return `${pre}-${String(num).padStart(digits.length, '0')}`;
        }
        return `${prefix || 'AK'}-${String(num).padStart(3, '0')}`;
      };

      const primaryTokenEnhanced = {
        ...finalToken,
        groupId: sharedGroupId,
        groupMemberIndex: 1,
        totalGroupSize: effectiveGroupSize,
        groupSize: 1
      };
      const tokensToSave = [primaryTokenEnhanced];

      if (effectiveGroupSize > 1 && Array.isArray(companionDetails)) {
        for (let i = 0; i < companionDetails.length; i++) {
          const comp = companionDetails[i];
          const compNum = primaryNum + (i + 1);
          const cName = comp?.name?.trim() || `${mainName} (Companion ${i + 2})`;
          const compList = Array.isArray(comp?.selectedServices) ? comp.selectedServices : [];
          const cPurp = comp?.purpose?.trim() || formatServicesSummary(compList) || customerPurpose || 'General Service';
          const cDuration = compList.length > 0
            ? compList.reduce((acc, s) => acc + (s.duration || s.durationMin || 15), 0)
            : totalServiceTime;
          const companionToken = {
            id: `${finalToken.id || Date.now()}-comp-${i + 1}`,
            displayToken: formatCompanionDisplayToken(finalToken.displayToken, compNum, shop.tokenPrefix),
            tokenNumber: compNum,
            customerName: cName,
            customerPhone: cleanPhoneForTokens,
            groupSize: 1,
            totalGroupSize: effectiveGroupSize,
            groupMemberIndex: i + 2,
            groupId: sharedGroupId,
            service: cPurp,
            customerPurpose: cPurp,
            selectedServices: compList.length > 0 ? compList.map(s => s.price > 0 ? `${s.name} (₹${s.price})` : s.name) : undefined,
            serviceDurationMin: cDuration,
            status: 'WAITING',
            shopName: shop.name,
            shopSlug: shop.slug,
            address: shop.address,
            lat: shop.lat,
            lng: shop.lng,
            imageUrl: shop.imageUrl,
            joinedAt: new Date().toISOString(),
            isCompanion: true,
            primaryTokenId: finalToken.id
          };
          tokensToSave.push(companionToken);
        }
      }

      // Attach complete party tokens summary so each ticket card can see all group passes
      const allGroupTokensSummary = tokensToSave.map(t => ({
        id: t.id,
        tokenNumber: t.tokenNumber,
        displayToken: t.displayToken,
        customerName: t.customerName,
        service: t.service || t.customerPurpose || 'General Service',
        groupMemberIndex: t.groupMemberIndex
      }));

      tokensToSave.forEach(t => {
        t.allTokens = allGroupTokensSummary;
      });

      if (typeof window !== 'undefined') {
        try {
          const existingStr = localStorage.getItem('ak_customer_tokens');
          const existing = existingStr ? JSON.parse(existingStr) : [];
          const savedIds = new Set(tokensToSave.map(t => String(t.id)));
          const updated = [...tokensToSave, ...(Array.isArray(existing) ? existing : []).filter(t => !savedIds.has(String(t.id)))].slice(0, 40);
          try {
            localStorage.setItem('ak_customer_tokens', JSON.stringify(updated));
          } catch (quotaErr) {
            // Trim older entries / heavy nested allTokens if browser storage quota is full
            const slim = updated.slice(0, 15).map((item, idx) =>
              idx < tokensToSave.length ? item : { ...item, allTokens: undefined }
            );
            try { localStorage.setItem('ak_customer_tokens', JSON.stringify(slim)); } catch (e2) { }
          }
        } catch (storageErr) { }
        try {
          const cleanPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '';
          if (cleanPhone) {
            localStorage.setItem('ak_phone', cleanPhone);
            const savedProfiles = JSON.parse(localStorage.getItem('ak_customer_profiles') || '{}');
            const lockedName = savedProfiles[cleanPhone]?.name || (mainName && mainName !== 'Customer' ? mainName : '');
            const lockedAge = savedProfiles[cleanPhone]?.age || customerAge;
            if (lockedName) {
              localStorage.setItem('ak_customer_name', lockedName);
            }
            if (lockedAge) {
              localStorage.setItem('ak_customer_age', lockedAge);
            }
            if (lockedName) {
              savedProfiles[cleanPhone] = { name: lockedName, age: lockedAge };
              localStorage.setItem('ak_customer_profiles', JSON.stringify(savedProfiles));
            }
          }
        } catch (e) { }
        window.dispatchEvent(new Event('storage'));
      }

      setBookedToken({
        ...primaryTokenEnhanced,
        allTokens: allGroupTokensSummary
      });

      if (validShopId && String(validShopId).includes('-')) {
        shopApi.getQueueStatus(validShopId).then((qRes) => {
          const qData = qRes?.data?.data;
          if (qData) {
            setShop((prev) => prev ? {
              ...prev,
              totalTokensIssued: qData.totalTokensIssued ?? prev.totalTokensIssued,
              waitingCount: qData.waitingCount ?? prev.waitingCount
            } : prev);
          }
        }).catch(() => { });
      }
    } catch (err) {
      const msg = err?.message || 'Error occurred while generating token';
      const slotsMatch = msg.match(/Available slots:\s*(\d+)/i);
      if (slotsMatch) {
        const avail = Number(slotsMatch[1]) || 0;
        setErrorMsg(
          avail <= 0
            ? 'No tokens left today for this shop.'
            : `Only ${avail} ${avail === 1 ? 'token is' : 'tokens are'} left today. Please reduce the number of people to ${avail} or fewer.`
        );
      } else if (/maximum active tokens|limit\s*\(3\)/i.test(msg)) {
        setTokenLimitReached(true);
        setMyActiveTokenCount(3);
        setErrorMsg('');
      } else {
        setErrorMsg(msg);
      }
      if (shop?.id && String(shop.id).includes('-')) {
        shopApi.getQueueStatus(shop.id).then((qRes) => {
          const qData = qRes?.data?.data;
          if (qData) {
            setShop((prev) => prev ? {
              ...prev,
              totalTokensIssued: qData.totalTokensIssued ?? prev.totalTokensIssued,
              waitingCount: qData.waitingCount ?? prev.waitingCount
            } : prev);
          }
        }).catch(() => { });
      }
    } finally {
      setBooking(false);
    }
  };

  // LOADING SKELETON (While fetching shop from cloud database)
  if (loadingShop && !shop) {
    return (
      <div className="min-h-[75vh] flex flex-col items-center justify-center p-4 gap-3">
        <div className="w-10 h-10 border-3 border-[#176B65] border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-bold text-[#283B3D]/70">Loading...</span>
      </div>
    );
  }

  // SHOP NOT REGISTERED YET VIEW (Zero Dummy Fallback)
  if (!shop) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="urban-card max-w-md w-full p-8 rounded-3xl text-center space-y-5 border border-[#DCE9E3] shadow-lg bg-white"
        >
          <div className="w-16 h-16 rounded-3xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto text-2xl border border-amber-200">
            🏪
          </div>
          <div className="space-y-1.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-100/70 px-2.5 py-0.5 rounded-full inline-block">
              Registration Pending
            </span>
            <h2 className="text-xl font-black text-[#283B3D]">Shop Not Registered Yet</h2>
            <p className="text-xs text-[#283B3D]/70 font-medium">
              The shop link you opened (<span className="font-mono font-bold text-[#176B65]">{slug}</span>) hasn&apos;t been set up by the shopkeeper yet.
            </p>
          </div>
          <div className="p-3.5 bg-[#F3F1E9]/70 rounded-2xl text-xs font-semibold text-[#283B3D]/80 border border-[#DCE9E3] text-left space-y-1">
            <span className="font-bold text-[#176B65] block">💡 Shopkeeper ke liye:</span>
            <span>If you own this shop, please register your shop name, category, address, and operating hours first so customers can book digital tokens.</span>
          </div>
          <div className="space-y-2 pt-2">
            <Link
              href="/merchant/register"
              className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
            >
              <span>+ Register Shop (Merchant)</span>
            </Link>
            <Link
              href="/"
              className="w-full py-2.5 rounded-2xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] text-xs font-bold transition-colors block text-center cursor-pointer"
            >
              Home Par Wapas Jayein
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  // SUCCESS CONFIRMATION VIEW
  if (bookedToken) {
    const cleanTokenNum = (val) => String(val || '').replace(/^#+/, '').trim();
    const isGroup = (bookedToken.allTokens?.length > 1) || (bookedToken.groupSize > 1) || (bookedToken.companions?.length > 0);

    // Normalize members list for both single and group bookings
    const tokenMembers = bookedToken.allTokens && bookedToken.allTokens.length > 0
      ? bookedToken.allTokens.map((t, idx) => ({
          idx,
          displayToken: cleanTokenNum(t.displayToken),
          name: t.customerName || `Person ${idx + 1}`,
          isPrimary: idx === 0,
          service: t.service || (idx === 0 ? customerPurpose : '') || 'General Service'
        }))
      : [
          {
            idx: 0,
            displayToken: cleanTokenNum(bookedToken.displayToken),
            name: customerName || 'Customer',
            isPrimary: true,
            service: customerPurpose || bookedToken.service || 'General Service'
          },
          ...(bookedToken.companions || []).map((c, cIdx) => ({
            idx: cIdx + 1,
            displayToken: cleanTokenNum(bookedToken.displayToken),
            name: c.name || `Person ${cIdx + 2}`,
            isPrimary: false,
            service: c.purpose || 'General Service'
          }))
        ];

    const parseMemberServices = (srvStr) => {
      if (!srvStr || srvStr === 'General Service') return [];
      const mainPart = String(srvStr).split('• Total:')[0].trim();
      return mainPart
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
        .map(item => item.replace(/\s*\(₹\d+\)\s*$/, '').trim());
    };

    const availableServiceOptions = customServices.length > 0
      ? customServices
      : getCategoryServices(shop?.categoryName).map((name, i) => ({
          id: `cat-srv-${i}`,
          name,
          price: 0,
          duration: shop?.defaultServiceMin || 15
        }));

    const handleToggleBookedMemberService = (memberIdx, srvObj) => {
      const targetMember = tokenMembers[memberIdx];
      if (!targetMember) return;
      const currentNames = parseMemberServices(targetMember.service);
      const exists = currentNames.some(n => n.toLowerCase() === srvObj.name.toLowerCase());
      const nextNames = exists
        ? currentNames.filter(n => n.toLowerCase() !== srvObj.name.toLowerCase())
        : [...currentNames, srvObj.name];

      let nextServiceStr = 'General Service';
      if (nextNames.length > 0) {
        let totalAmt = 0;
        let totalDur = 0;
        const formattedItems = nextNames.map(name => {
          const matched = availableServiceOptions.find(o => o.name.toLowerCase() === name.toLowerCase());
          const price = matched?.price || 0;
          const dur = matched?.duration || matched?.durationMin || shop?.defaultServiceMin || 15;
          totalAmt += price;
          totalDur += dur;
          return price > 0 ? `${name} (₹${price})` : name;
        });
        nextServiceStr = `${formattedItems.join(', ')}${totalAmt > 0 ? ` • Total: ₹${totalAmt}` : ''} • ~${totalDur}m`;
      }

      if (memberIdx === 0) {
        setCustomerPurpose(nextServiceStr === 'General Service' ? '' : nextServiceStr);
      }

      setBookedToken(prev => {
        if (!prev) return prev;
        const nextAllTokens = prev.allTokens?.map((t, i) =>
          i === memberIdx ? { ...t, service: nextServiceStr } : t
        );
        const nextCompanions = prev.companions?.map((c, i) =>
          i + 1 === memberIdx ? { ...c, purpose: nextServiceStr } : c
        );
        const updatedToken = {
          ...prev,
          ...(memberIdx === 0 ? { service: nextServiceStr } : {}),
          ...(nextAllTokens ? { allTokens: nextAllTokens } : {}),
          ...(nextCompanions ? { companions: nextCompanions } : {})
        };

        if (typeof window !== 'undefined') {
          try {
            const existing = JSON.parse(localStorage.getItem('ak_customer_tokens') || '[]');
            const updatedList = existing.map(item =>
              String(item.id) === String(prev.id) ? { ...item, ...updatedToken } : item
            );
            localStorage.setItem('ak_customer_tokens', JSON.stringify(updatedList));
            window.dispatchEvent(new Event('storage'));
          } catch (e) { }
        }
        return updatedToken;
      });
    };

    const activeMember = activeTokenMemberIdx !== null ? tokenMembers[activeTokenMemberIdx] : null;
    const activeMemberServiceNames = activeMember ? parseMemberServices(activeMember.service) : [];

    return (
      <>
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45, ease: "easeOut" }}
          className="max-w-lg mx-auto py-6 sm:py-10 px-4 text-center space-y-5"
        >
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-black uppercase tracking-wider mb-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>Live Queue Sync</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-[#283B3D]">
              {liveTokenStatus === 'COMPLETED'
                ? 'Service Completed'
                : liveTokenStatus === 'SERVING'
                  ? 'Your Turn Now!'
                  : 'Token Confirmed'}
            </h2>
            <p className="text-sm text-slate-500 mt-0.5 font-semibold">{bookedToken.shopName || shop.name}</p>
          </div>

          {/* Digital Ticket in Fresh Urban Theme */}
          <div className="relative overflow-hidden bg-[#176B65] text-white rounded-3xl p-5 sm:p-6 shadow-xl border border-[#DCE9E3]/30 space-y-5 text-left">

            <div className="flex items-center justify-between border-b border-white/15 pb-3.5 gap-3">
              <div className="min-w-0">
                <span className="text-[10px] uppercase font-bold tracking-widest text-[#DCE9E3] block">
                  {isGroup
                    ? `Group (${bookedToken.allTokens?.length || bookedToken.groupSize} Persons)`
                    : 'Single Token'}
                </span>
                <p className="text-lg font-bold text-white truncate">{customerName || 'Customer'}</p>
              </div>
              <Ticket className="w-7 h-7 text-[#DCE9E3] shrink-0" />
            </div>

            <div className="text-center space-y-2.5">
              <span className="text-[11px] uppercase font-extrabold text-[#DCE9E3] tracking-widest block">
                {bookedToken.allTokens?.length > 1 ? 'Live Tokens' : 'Live Token'}
              </span>
              {bookedToken.allTokens?.length > 1 ? (
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3 items-stretch">
                  {bookedToken.allTokens.map((t, idx) => {
                    const mKey = t.id ? String(t.id) : String(Number(String(t.tokenNumber || t.displayToken || '').replace(/\D/g, '')) || idx);
                    const mStatus = liveMemberStatuses[mKey] || 'WAITING';
                    return (
                    <div
                      key={idx}
                      className="bg-white/15 border border-white/25 rounded-2xl px-3 py-3 text-center shadow-sm backdrop-blur-xs flex flex-col justify-between min-w-0"
                    >
                      <span className="block text-[10px] uppercase font-black tracking-wider text-[#DCE9E3] truncate">
                        {idx === 0 ? 'Member 1 • Primary' : `Member ${idx + 1}`}
                      </span>
                      <div className="font-token text-3xl sm:text-4xl font-black text-white tracking-tight my-1">
                        {cleanTokenNum(t.displayToken)}
                      </div>
                      <span className="block text-xs font-bold text-white/90 truncate">
                        {t.customerName || `Person ${idx + 1}`}
                      </span>
                      <span className={`mt-1.5 inline-block mx-auto px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                        mStatus === 'COMPLETED'
                          ? 'bg-emerald-400/25 text-emerald-200'
                          : mStatus === 'SERVING'
                            ? 'bg-amber-400/30 text-amber-200 animate-pulse'
                            : 'bg-white/15 text-white/80'
                      }`}>
                        {mStatus === 'COMPLETED' ? 'Done ✓' : mStatus === 'SERVING' ? 'Serving Now' : 'Waiting'}
                      </span>
                    </div>
                  );})}
                </div>
              ) : (
                <div className="font-token text-6xl font-bold tracking-tight text-white">
                  {cleanTokenNum(bookedToken.displayToken)}
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 bg-black/15 rounded-2xl p-3.5 text-center border border-white/10">
              <div>
                <span className="text-[#DCE9E3] text-[10px] uppercase font-bold block">Ahead</span>
                <span className="font-token text-lg sm:text-xl font-bold text-white">{livePeopleAhead}</span>
              </div>
              <div>
                <span className="text-[#DCE9E3] text-[10px] uppercase font-bold block">Est. Wait</span>
                <span className="font-token text-lg sm:text-xl font-bold text-white">
                  {liveEstWait > 0 ? `${liveEstWait} min` : (liveTokenStatus === 'COMPLETED' ? 'Done' : 'Ready')}
                </span>
              </div>
              <div>
                <span className="text-[#DCE9E3] text-[10px] uppercase font-bold block">Status</span>
                <span className={`text-xs font-bold ${
                  liveTokenStatus === 'COMPLETED'
                    ? 'text-emerald-300'
                    : liveTokenStatus === 'SERVING'
                      ? 'text-amber-300 animate-pulse'
                      : 'text-emerald-300'
                }`}>
                  {liveTokenStatus === 'SERVING' ? 'YOUR TURN' : liveTokenStatus}
                </span>
              </div>
            </div>

            {/* Dropdown: Click Selected Services -> Customer List -> Click Customer -> Full-Page Services */}
            {(() => {
              const getMemberDurationMin = (m) => {
                const durMatch = String(m.service || '').match(/~\s*(\d+)\s*m\b/i);
                if (durMatch) return Number(durMatch[1]) || 15;
                const names = parseMemberServices(m.service);
                if (names.length > 0) {
                  return names.reduce((sum, name) => {
                    const matched = availableServiceOptions.find(o => o.name.toLowerCase() === name.toLowerCase());
                    return sum + (Number(matched?.duration || matched?.durationMin) || Number(shop?.defaultServiceMin) || 15);
                  }, 0);
                }
                return Number(m.serviceDurationMin) || Number(shop?.avgWaitMin) || 15;
              };
              const totalBookingServiceMin = tokenMembers.reduce((sum, m) => sum + getMemberDurationMin(m), 0);
              return (
            <div className="pt-1 border-t border-white/15">
              <button
                type="button"
                onClick={() => setShowTokenServices(prev => !prev)}
                className="w-full py-2.5 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 flex items-center justify-between text-xs font-bold text-white transition-colors cursor-pointer"
              >
                <span>Selected Services • ~{totalBookingServiceMin} min</span>
                {showTokenServices ? (
                  <ChevronUp className="w-4 h-4 text-[#DCE9E3] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#DCE9E3] shrink-0" />
                )}
              </button>

              {showTokenServices && (
                <div className="mt-2 space-y-1.5">
                  {tokenMembers.map((member) => {
                    const mDur = getMemberDurationMin(member);
                    return (
                    <button
                      key={member.idx}
                      type="button"
                      onClick={() => setActiveTokenMemberIdx(member.idx)}
                      className="w-full bg-white/10 hover:bg-white/20 px-3 py-2.5 rounded-xl border border-white/10 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-extrabold text-emerald-300 text-xs bg-black/30 px-2 py-0.5 rounded-md shrink-0">
                          {member.displayToken}
                        </span>
                        <span className="text-xs font-bold text-white truncate">
                          {member.name}{member.isPrimary ? ' (Primary)' : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] font-bold text-amber-200 bg-black/25 px-2 py-0.5 rounded-md">
                          ~{mDur}m
                        </span>
                        <ChevronRight className="w-4 h-4 text-[#DCE9E3] shrink-0" />
                      </div>
                    </button>
                  );})}
                </div>
              )}
            </div>
              );
            })()}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <Link
              href="/tokens"
              className="flex-1 py-3.5 px-5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-bold text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer text-center"
            >
              <span>My Tokens</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => shareTokenPass(bookedToken)}
              className="py-3.5 px-5 rounded-2xl bg-[#25D366] hover:bg-[#20ba59] text-white font-bold text-sm shadow-sm transition-all flex items-center justify-center gap-2 text-center cursor-pointer active:scale-98"
            >
              <Share2 className="w-4 h-4" />
              <span>Share</span>
            </button>
            <a
              href={getGoogleMapsDirectionsUrl({
                lat: bookedToken.lat ?? shop?.lat,
                lng: bookedToken.lng ?? shop?.lng,
                address: bookedToken.address || shop?.address,
                name: bookedToken.shopName || shop?.name
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="py-3.5 px-5 rounded-2xl bg-white border border-[#DCE9E3] text-[#176B65] font-bold text-sm hover:bg-[#DCE9E3]/40 transition-all flex items-center justify-center gap-2 text-center cursor-pointer shadow-xs"
            >
              <Navigation className="w-4 h-4" />
              <span>Directions</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-60" />
            </a>
          </div>

          {/* Post-service Rate CTA if completed */}
          {liveTokenStatus === 'COMPLETED' && !postServiceReviewed && (
            <button
              type="button"
              onClick={() => setPostServiceReviewOpen(true)}
              className="w-full py-3.5 px-5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-black text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Star className="w-4 h-4 fill-white" />
              <span>Rate & Review {bookedToken.shopName || shop.name}</span>
            </button>
          )}

          {/* Book Another Token */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => {
                setBookedToken(null);
                setShowTokenServices(false);
                setActiveTokenMemberIdx(null);
                setCustomerName('');
                setCustomerPurpose('');
                setCompanionDetails([]);
                setEffectiveGroupSize(1);
              }}
              className="w-full sm:w-auto py-3.5 px-6 rounded-2xl bg-[#DCE9E3] hover:bg-[#cbe0d7] text-[#176B65] font-black text-xs transition-all flex items-center justify-center gap-2 cursor-pointer shadow-xs active:scale-98"
            >
              <Plus className="w-4 h-4" />
              <span>Book Another Token</span>
            </button>
          </div>
        </motion.div>

        {/* Automatic Post-Service Review & Rating Popup when all services complete */}
        <AnimatePresence>
          {postServiceReviewOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.94, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: 12 }}
                className="bg-white rounded-3xl max-w-md w-full p-6 border border-[#DCE9E3] shadow-2xl space-y-4 text-center"
              >
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center mx-auto border border-amber-200">
                  <Star className="w-6 h-6 fill-amber-400" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-[#283B3D]">Service Completed!</h3>
                  <p className="text-xs text-slate-500 font-semibold mt-0.5">
                    How was your experience at {bookedToken.shopName || shop.name}?
                  </p>
                </div>

                {/* 1-5 Star Selector */}
                <div className="flex items-center justify-center gap-2 py-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setPostReviewStars(s)}
                      className="p-1.5 rounded-xl hover:bg-amber-50 transition-transform active:scale-90 cursor-pointer"
                    >
                      <Star
                        className={`w-8 h-8 ${
                          s <= postReviewStars
                            ? 'text-amber-400 fill-amber-400'
                            : 'text-slate-200'
                        }`}
                      />
                    </button>
                  ))}
                </div>

                <textarea
                  rows={3}
                  placeholder="Write a quick review (optional)..."
                  value={postReviewText}
                  onChange={(e) => setPostReviewText(e.target.value)}
                  className="w-full bg-[#F8FAF9] border border-[#DCE9E3] rounded-2xl p-3 text-xs font-medium text-[#283B3D] placeholder:text-slate-400 focus:outline-none focus:border-[#176B65] resize-none"
                />

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        localStorage.setItem(`ak_reviewed_token_${bookedToken.id || bookedToken.tokenNumber || ''}`, '1');
                      } catch (e) { }
                      postServicePromptedRef.current = String(bookedToken.id || bookedToken.tokenNumber || 'done');
                      setPostServiceReviewOpen(false);
                      setPostServiceReviewed(true);
                    }}
                    className="px-4 py-3 rounded-2xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-600 text-xs font-black cursor-pointer"
                  >
                    Later
                  </button>
                  <button
                    type="button"
                    disabled={postReviewSubmitting}
                    onClick={async () => {
                      setPostReviewSubmitting(true);
                      try {
                        const targetShopId = bookedToken.shopId || shop?.id;
                        const primaryTokenId = bookedToken.id && String(bookedToken.id).includes('-')
                          ? bookedToken.id
                          : undefined;
                        if (targetShopId && String(targetShopId).includes('-')) {
                          await reviewApi.submitReview({
                            ...(primaryTokenId ? { tokenId: primaryTokenId } : {}),
                            shopId: targetShopId,
                            stars: postReviewStars,
                            text: postReviewText.trim() || undefined,
                            customerName: customerName || 'Customer'
                          });
                        }
                      } catch (e) { }
                      try {
                        localStorage.setItem(`ak_reviewed_token_${bookedToken.id || bookedToken.tokenNumber || ''}`, '1');
                      } catch (e) { }
                      postServicePromptedRef.current = String(bookedToken.id || bookedToken.tokenNumber || 'done');
                      setPostReviewSubmitting(false);
                      setPostServiceReviewed(true);
                      setPostServiceReviewOpen(false);
                    }}
                    className="flex-1 py-3 rounded-2xl bg-[#176B65] hover:bg-[#125550] disabled:opacity-50 text-white text-xs font-black cursor-pointer shadow-sm"
                  >
                    {postReviewSubmitting ? 'Submitting...' : 'Submit Review'}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Full-Page Customer Services View (Not a Popup) */}
        <AnimatePresence>
          {activeMember && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              className="fixed inset-0 z-[60] bg-[#FAF8F5] flex flex-col overflow-hidden overscroll-contain"
            >
              <div className="bg-white/95 backdrop-blur-md border-b border-[#DCE9E3] px-4 sm:px-6 py-3.5 shrink-0">
                <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveTokenMemberIdx(null)}
                      className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#176B65] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                      aria-label="Back"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <h3 className="font-black text-sm sm:text-base text-[#283B3D] truncate">
                        Token {activeMember.displayToken} • {activeMember.name}
                      </h3>
                      <p className="text-[11px] font-bold text-[#176B65]">
                        {activeMemberServiceNames.length > 0
                          ? `${activeMemberServiceNames.length} Selected`
                          : 'No services selected'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTokenMemberIdx(null)}
                    className="px-4 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black cursor-pointer shrink-0"
                  >
                    Done
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
                <div className="max-w-2xl mx-auto space-y-5">
                  <div className="space-y-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 block">
                      Select or Add Services
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {availableServiceOptions.map((srv, idx) => {
                        const isSelected = activeMemberServiceNames.some(n => n.toLowerCase() === srv.name.toLowerCase());
                        const dur = srv.duration || srv.durationMin || 15;
                        return (
                          <button
                            key={srv.id || idx}
                            type="button"
                            onClick={() => handleToggleBookedMemberService(activeMember.idx, srv)}
                            className={`p-3.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer active:scale-[0.98] ${isSelected
                              ? 'bg-[#176B65] text-white border-[#176B65] shadow-sm'
                              : 'bg-white text-[#283B3D] border-[#DCE9E3] hover:border-[#176B65]'
                              }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-black shrink-0 ${isSelected ? 'bg-white/20 text-white' : 'bg-[#F3F1E9] text-[#176B65]'}`}>
                                {isSelected ? '✓' : '+'}
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs font-black truncate">{srv.name}</div>
                                <div className={`text-[10px] font-semibold ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>
                                  ~{dur} min
                                </div>
                              </div>
                            </div>
                            {srv.price > 0 && (
                              <span className={`text-xs font-black px-2 py-1 rounded-lg shrink-0 ${isSelected ? 'bg-white/20 text-white' : 'bg-[#F3F1E9] text-[#176B65]'}`}>
                                ₹{srv.price}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Add Custom Service */}
                  <div className="bg-white rounded-2xl p-3.5 border border-[#DCE9E3] space-y-2">
                    <label className="block text-xs font-bold text-[#283B3D]">Add Custom Service</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={tokenCustomServiceInput}
                        onChange={(e) => setTokenCustomServiceInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && tokenCustomServiceInput.trim()) {
                            e.preventDefault();
                            handleToggleBookedMemberService(activeMember.idx, { name: tokenCustomServiceInput.trim(), price: 0, duration: 15 });
                            setTokenCustomServiceInput('');
                          }
                        }}
                        placeholder="Type service name..."
                        className="flex-1 bg-[#F8FAF9] border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-semibold focus:outline-none focus:border-[#176B65]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!tokenCustomServiceInput.trim()) return;
                          handleToggleBookedMemberService(activeMember.idx, { name: tokenCustomServiceInput.trim(), price: 0, duration: 15 });
                          setTokenCustomServiceInput('');
                        }}
                        className="px-4 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black cursor-pointer shrink-0"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  // BOOKING FORM VIEW
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">

      {/* Top Bar: Back Arrow Icon (Left) & Save Place Button (Right) */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined' && window.history.length > 1) {
              router.back();
            } else {
              router.push('/shops');
            }
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white hover:bg-[#DCE9E3]/60 border border-[#176B65]/25 text-[#176B65] text-xs font-black shadow-xs transition-all cursor-pointer active:scale-95 shrink-0"
          title="Back"
          aria-label="Back"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <button
          type="button"
          onClick={handleToggleFavorite}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl text-xs font-bold transition-all cursor-pointer border shadow-2xs active:scale-95 ${isFavorite
            ? 'bg-rose-50 text-rose-700 border-rose-200'
            : 'bg-white text-[#283B3D] border-[#DCE9E3] hover:border-rose-300'
            }`}
        >
          <Heart className={`w-4 h-4 ${isFavorite ? 'fill-rose-500 text-rose-500' : 'text-slate-400'}`} />
          <span>{isFavorite ? 'Saved in Favorites' : 'Save Place'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">

        {/* Left Side: Place Details */}
        <div className="md:col-span-5 space-y-6">
          <div className="urban-card rounded-3xl overflow-hidden border border-[#DCE9E3]">
            {(() => {
              const coverPhoto = shopProfilePhoto || shop.imageUrl || null;
              return (
                <div className="h-44 w-full relative overflow-hidden bg-gradient-to-br from-[#DCE9E3] via-[#F3F1E9] to-[#DCE9E3]">
                  {coverPhoto ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoFitMode('CONTAIN');
                        setPreviewPhoto({ url: coverPhoto, caption: shop.name || 'Shop Profile Photo' });
                      }}
                      className="w-full h-full block cursor-pointer group/cover relative focus:outline-none"
                      title="Tap to view profile photo"
                    >
                      <img
                        src={coverPhoto}
                        alt={shop.name}
                        className="w-full h-full object-cover group-hover/cover:scale-105 transition-transform duration-300"
                      />
                      <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-xs text-white text-[10px] font-bold">
                        Tap to view
                      </span>
                    </button>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[#176B65]/70">
                      <div className="w-12 h-12 rounded-2xl bg-white/80 border border-[#DCE9E3] flex items-center justify-center shadow-2xs">
                        <Store className="w-6 h-6 text-[#176B65]" />
                      </div>
                      <span className="text-[11px] font-bold text-[#283B3D]/60">
                        Shop profile photo not uploaded yet
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleToggleFavorite}
                    className={`absolute top-3 left-3 w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer backdrop-blur-md shadow-xs active:scale-90 ${isFavorite ? 'bg-rose-500 text-white' : 'bg-[#283B3D]/65 hover:bg-[#283B3D]/85 text-white'
                      }`}
                    title={isFavorite ? "Saved in Favorites" : "Save Place"}
                  >
                    <Heart className={`w-4 h-4 ${isFavorite ? 'fill-white' : ''}`} />
                  </button>
                  <div className={`absolute top-3 right-3 text-[10px] font-bold uppercase tracking-wider px-3 py-1 rounded-full shadow-sm ${statusBadgeClass}`}>
                    {displayStatusLabel}
                  </div>
                </div>
              );
            })()}

            <div className="p-6 space-y-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-[#176B65] bg-[#DCE9E3] px-2.5 py-0.5 rounded">
                  {shop.categoryName || 'General Store'}
                </span>
                <h1 className="text-xl font-black text-[#283B3D] mt-2">{shop.name}</h1>
                <p className="text-xs text-[#283B3D]/70 flex items-start gap-1.5 mt-2">
                  <MapPin className="w-3.5 h-3.5 text-[#176B65] shrink-0 mt-0.5" />
                  <span>{shop.address || 'Address not specified'}</span>
                </p>

                {/* Google Maps Directions Link */}
                <div className="pt-2">
                  <a
                    href={getGoogleMapsDirectionsUrl({
                      lat: shop?.lat,
                      lng: shop?.lng,
                      address: shop?.address,
                      name: shop?.name
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#DCE9E3]/70 hover:bg-[#DCE9E3] text-[#176B65] text-xs font-bold transition-all border border-[#176B65]/20 cursor-pointer shadow-2xs"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Get Directions in Google Maps</span>
                    <ArrowUpRight className="w-3.5 h-3.5 opacity-60" />
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#DCE9E3]">
                <div className="bg-[#F3F1E9] p-3 rounded-2xl">
                  <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 block">Wait Time</span>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Clock className="w-4 h-4 text-[#176B65]" />
                    <span className="font-token font-bold text-sm text-[#283B3D]">
                      ~{Math.max(0, (shop.estimatedWaitMin !== undefined ? shop.estimatedWaitMin : 0) + (shopBroadcast?.delayMinutes || 0))} mins
                    </span>
                  </div>
                  {shopBroadcast?.delayMinutes > 0 && (
                    <span className="text-[9px] font-bold text-amber-700 bg-amber-100/90 px-1.5 py-0.5 rounded mt-1 inline-block">
                      +{shopBroadcast.delayMinutes}m delay alert
                    </span>
                  )}
                </div>

                <div className="bg-[#F3F1E9] p-3 rounded-2xl">
                  <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 block">Queue Count</span>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Users className="w-4 h-4 text-[#176B65]" />
                    <span className="font-token font-bold text-sm text-[#283B3D]">
                      {shop.waitingCount !== undefined ? shop.waitingCount : 0} waiting
                    </span>
                  </div>
                </div>
              </div>

              {shop.description && (
                <p className="text-xs text-[#283B3D]/70 font-medium leading-relaxed pt-1">
                  {shop.description}
                </p>
              )}
            </div>
          </div>

          {/* ============================================================== */}
          {/* 1. SHOPKEEPER WORK & SHOWCASE PHOTOS GALLERY                   */}
          {/* ============================================================== */}
          <div className="urban-card rounded-3xl p-5 border border-[#DCE9E3] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center border border-[#176B65]/20">
                  <ImageIcon className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-black text-[#283B3D]">Shop Showcase & Work Photos</h3>
                  <span className="text-[10px] text-[#176B65] font-bold">
                    Uploaded by Shopkeeper ({shopPhotos.length} Photos)
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                Verified Store
              </span>
            </div>

            {shopPhotos.length === 0 ? (
              <div className="text-center py-4 bg-slate-50/70 rounded-2xl border border-dashed border-[#DCE9E3] text-[11px] font-medium text-slate-400">
                No showcase photos uploaded by shopkeeper yet.
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 pt-1">
                {shopPhotos.map((photo, pIdx) => (
                  <div
                    key={photo.id || pIdx}
                    onClick={() => setPreviewPhoto(photo)}
                    className="group relative aspect-square rounded-2xl overflow-hidden border border-[#DCE9E3] bg-slate-100 cursor-pointer shadow-2xs hover:shadow-md transition-all active:scale-95"
                  >
                    <img
                      src={photo.url || photo.dataUrl}
                      alt={photo.caption || 'Shop photo'}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-1.5">
                      <span className="text-[9px] text-white font-bold truncate drop-shadow-md">
                        {photo.caption || 'Tap to view'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Customer Reviews & Ratings Summary Card (Clean & Modern) */}
          <div className="urban-card rounded-3xl p-5 border border-[#DCE9E3] space-y-3.5">
            <div className="flex items-center justify-between pb-3 border-b border-[#DCE9E3]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center border border-[#176B65]/20 shrink-0">
                  <Star className="w-4 h-4 fill-[#176B65] text-[#176B65]" />
                </div>
                <div>
                  <h3 className="text-xs font-black text-[#283B3D]">Customer Reviews & Ratings</h3>
                  <span className="text-[10px] text-slate-500 font-semibold block">
                    Verified Customer Feedback
                  </span>
                </div>
              </div>

              <div className="text-right">
                <div className="flex items-center justify-end gap-1 font-bold text-sm">
                  {ratingSummary?.reviewCount > 0 ? (
                    <>
                      <span className="text-amber-500">★</span>
                      <span className="text-[#176B65] font-black text-base">{Number(ratingSummary.averageRating || 0).toFixed(1)}</span>
                      <span className="text-slate-400 text-xs font-normal">/ 5</span>
                    </>
                  ) : (
                    <>
                      <span className="text-slate-400">★</span>
                      <span className="text-slate-500 font-bold text-sm">0.0</span>
                    </>
                  )}
                </div>
                <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider">
                  {ratingSummary?.reviewCount ? `${ratingSummary.reviewCount} ${ratingSummary.reviewCount === 1 ? 'Review' : 'Reviews'}` : '0 Reviews'}
                </span>
              </div>
            </div>

            {/* Action Bar */}
            <div className="flex items-center justify-between pt-0.5">
              <span className="text-[11px] font-bold text-[#283B3D] flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-[#176B65]" />
                <span>Reviews ({ratingSummary?.reviews?.length || 0})</span>
              </span>
              <button
                type="button"
                onClick={() => setWriteReviewModalOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-[#176B65] hover:bg-[#135954] text-white font-bold text-[10px] transition-all flex items-center gap-1 shadow-xs cursor-pointer active:scale-95"
              >
                <Edit3 className="w-3 h-3 text-[#F2A15A]" />
                <span>+ Write Review</span>
              </button>
            </div>

            {/* Reviews Feed */}
            {ratingSummary?.reviews && ratingSummary.reviews.length > 0 ? (
              <div className="space-y-2.5">
                {ratingSummary.reviews.slice((reviewPage - 1) * reviewsPerPage, reviewPage * reviewsPerPage).map((rev, idx) => {
                  const revKey = rev.id || `rev-${idx}`;
                  const stars = Math.min(5, Math.max(0, Math.round(Number(rev.stars) || 0)));
                  const threadReplies = Array.isArray(rev.replies) && rev.replies.length > 0
                    ? rev.replies
                    : (rev.reply || rev.merchantReply ? [{
                      id: 'rep-init',
                      authorName: shop?.name || 'Shopkeeper',
                      role: 'MERCHANT',
                      text: rev.reply || rev.merchantReply,
                      createdAt: rev.replyAt,
                      date: rev.merchantReplyDate || 'Recent'
                    }] : []);

                  return (
                    <div key={revKey} className="bg-slate-50/70 p-3 rounded-2xl border border-slate-200/70 text-xs space-y-1.5 shadow-2xs">
                      {/* Review Top Row */}
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-[#283B3D]">{rev.customerName || 'Verified Customer'}</span>
                        {stars > 0 && (
                          <div className="flex items-center gap-1 text-amber-500 font-bold">
                            <span>{'★'.repeat(stars)}</span>
                            <span className="text-[10px] text-slate-400 font-normal">({stars.toFixed(1)})</span>
                          </div>
                        )}
                      </div>

                      {/* Comment Body */}
                      {(rev.text || rev.comment) && (
                        <p className="text-[11px] text-[#283B3D]/90 leading-relaxed font-medium">
                          {rev.text || rev.comment}
                        </p>
                      )}

                      {/* Merchant Reply Bubble */}
                      {threadReplies.length > 0 && (
                        <div className="space-y-1 pt-1">
                          {threadReplies.map((rep, rIdx) => (
                            <div
                              key={rep.id || rIdx}
                              className="pl-2.5 py-1.5 pr-2.5 rounded-xl text-[10px] bg-[#176B65]/10 border-l-2 border-[#176B65] text-[#283B3D]"
                            >
                              <div className="flex items-center justify-between font-bold text-[#176B65]">
                                <span>↳ {rep.authorName || 'Shopkeeper'} (Official Reply)</span>
                                <span className="text-[9px] text-slate-400 font-normal">{rep.date || 'Recent'}</span>
                              </div>
                              <p className="text-[10px] text-[#283B3D] mt-0.5">{rep.text}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Subtle Inline Reply Toggle */}
                      <div className="pt-1 flex items-center justify-between text-[10px] text-slate-400 border-t border-slate-100">
                        <span>{rev.date || 'Recent Visit'}</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (activeReplyReviewId === revKey) {
                              setActiveReplyReviewId(null);
                            } else {
                              setActiveReplyReviewId(revKey);
                              setReplyInputText('');
                            }
                          }}
                          className="font-bold text-[#176B65] hover:text-[#125550] flex items-center gap-0.5 cursor-pointer"
                        >
                          <Reply className="w-3 h-3" />
                          <span>{activeReplyReviewId === revKey ? 'Cancel' : 'Reply'}</span>
                        </button>
                      </div>

                      {/* Inline Reply Form */}
                      {activeReplyReviewId === revKey && (
                        <div className="mt-2 p-2.5 bg-white rounded-xl border border-[#DCE9E3] space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <input
                              type="text"
                              value={replyAuthorName}
                              onChange={(e) => setReplyAuthorName(e.target.value)}
                              placeholder="Your Name"
                              className="w-1/2 p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[10px] font-bold text-[#283B3D]"
                            />
                            <div className="flex items-center gap-1 text-[9px]">
                              <button
                                type="button"
                                onClick={() => setReplyAuthorRole('CUSTOMER')}
                                className={`px-2 py-0.5 rounded font-bold cursor-pointer ${replyAuthorRole === 'CUSTOMER' ? 'bg-amber-100 text-amber-900 border border-amber-300' : 'text-slate-400'
                                  }`}
                              >
                                Customer
                              </button>
                              <button
                                type="button"
                                onClick={() => setReplyAuthorRole('MERCHANT')}
                                className={`px-2 py-0.5 rounded font-bold cursor-pointer ${replyAuthorRole === 'MERCHANT' ? 'bg-[#176B65] text-white' : 'text-slate-400'
                                  }`}
                              >
                                Shopkeeper
                              </button>
                            </div>
                          </div>
                          <textarea
                            value={replyInputText}
                            onChange={(e) => setReplyInputText(e.target.value)}
                            placeholder={replyAuthorRole === 'MERCHANT' ? "Reply from shop..." : "Write your comment..."}
                            rows={2}
                            className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-medium text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setActiveReplyReviewId(null)}
                              className="px-2 py-1 text-[10px] font-bold text-slate-500 hover:text-slate-700 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePostReplyToReview(rev)}
                              disabled={replySubmitting || !replyInputText.trim()}
                              className="px-3 py-1 rounded-lg bg-[#176B65] hover:bg-[#135954] text-white font-bold text-[10px] flex items-center gap-1 shadow-xs cursor-pointer disabled:opacity-50"
                            >
                              <Send className="w-3 h-3" />
                              <span>{replySubmitting ? 'Posting...' : 'Post'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Pagination Controls (5 per page) */}
                {Math.ceil(ratingSummary.reviews.length / reviewsPerPage) > 1 && (() => {
                  const totalPages = Math.ceil(ratingSummary.reviews.length / reviewsPerPage);
                  const safePage = Math.min(Math.max(1, reviewPage), totalPages);
                  return (
                  <div className="flex items-center justify-between pt-2 border-t border-[#DCE9E3] gap-2 flex-wrap">
                    <span className="text-[11px] font-semibold text-slate-500">
                      Page {safePage} of {totalPages}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setReviewPage(prev => Math.max(1, prev - 1))}
                        className="px-3 py-1.5 rounded-xl border border-[#DCE9E3] bg-white text-xs font-bold text-[#283B3D] hover:bg-[#DCE9E3]/50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all"
                      >
                        ◀ Prev
                      </button>
                      {Array.from({ length: totalPages }).map((_, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setReviewPage(i + 1)}
                          className={`w-7 h-7 rounded-lg text-xs font-bold transition-all cursor-pointer ${safePage === i + 1
                            ? 'bg-[#176B65] text-white font-black shadow-xs'
                            : 'bg-white border border-[#DCE9E3] hover:bg-[#DCE9E3]/50 text-[#283B3D]'
                            }`}
                        >
                          {i + 1}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setReviewPage(prev => Math.min(totalPages, prev + 1))}
                        className="px-3 py-1.5 rounded-xl border border-[#DCE9E3] bg-white text-xs font-bold text-[#283B3D] hover:bg-[#DCE9E3]/50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-all"
                      >
                        Next ▶
                      </button>
                    </div>
                  </div>
                  );
                })()}
              </div>
            ) : (
              <div className="text-center py-4 px-3 bg-slate-50/70 rounded-2xl border border-dashed border-[#DCE9E3]">
                <p className="text-xs font-bold text-[#283B3D]">⭐ 0 Reviews</p>
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Token Booking Form (Or Closed/Break/Shopkeeper Notice) */}
        <div className="md:col-span-7 bg-white rounded-3xl p-6 sm:p-8 border border-[#DCE9E3] shadow-md space-y-6">
          {(isShopClosed || isShopBreak || !isAcceptingTokens) && userRole !== 'MERCHANT' ? (
            <div className="text-center py-10 space-y-5">
              <div className={`w-16 h-16 rounded-3xl flex items-center justify-center mx-auto shadow-xs border ${
                isShopClosed
                  ? 'bg-rose-50 text-rose-600 border-rose-200'
                  : 'bg-amber-50 text-amber-600 border-amber-200'
              }`}>
                <Clock className="w-8 h-8" />
              </div>

              <div className="space-y-2">
                <span className={`text-[10px] font-black uppercase tracking-wider px-3.5 py-1 rounded-full border ${
                  isShopClosed
                    ? 'text-rose-700 bg-rose-50 border-rose-200'
                    : 'text-amber-700 bg-amber-50 border-amber-200'
                }`}>
                  {isShopClosed ? 'Shop Closed' : 'Counter on Break'}
                </span>
                <h2 className="text-2xl font-black text-[#283B3D]">
                  {isShopClosed ? `${shop?.name || 'This Shop'} is Currently Closed` : `${shop?.name || 'This Shop'} is on a Short Break`}
                </h2>
                <p className="text-xs text-[#283B3D]/70 font-medium max-w-md mx-auto leading-relaxed">
                  {isShopClosed
                    ? 'Token generation is closed right now. Please check back when the shopkeeper opens the counter, or explore other nearby open shops.'
                    : 'The shopkeeper has temporarily paused the queue for a break. Token booking will automatically resume once the counter reopens.'}
                </p>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center max-w-md mx-auto">
                <Link
                  href="/shops"
                  className="w-full py-3.5 px-6 rounded-2xl bg-[#176B65] hover:bg-[#135954] text-white text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Store className="w-4 h-4 text-[#DCE9E3]" />
                  <span>Explore Open Shops</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          ) : userRole === 'MERCHANT' ? (
            <div className="text-center py-10 space-y-5">
              <div className="w-16 h-16 rounded-3xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center mx-auto shadow-xs border border-[#176B65]/20">
                <Store className="w-8 h-8" />
              </div>

              <div className="space-y-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#176B65] bg-[#DCE9E3] px-3.5 py-1 rounded-full border border-[#176B65]/20">
                  Shopkeeper Account Active
                </span>
                <h2 className="text-2xl font-black text-[#283B3D]">
                  Shopkeepers Cannot Book Customer Tokens
                </h2>
                <p className="text-xs text-[#283B3D]/70 font-medium max-w-md mx-auto leading-relaxed">
                  You are currently logged in as a Shopkeeper ({activeMerchantShop?.name || 'Verified Store'}). Shop owners manage counter queues and cannot generate customer passes for themselves. Customer passes are exclusively booked by customers.
                </p>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center max-w-md mx-auto">
                <Link
                  href="/merchant/dashboard"
                  className="w-full py-3.5 px-6 rounded-2xl bg-[#176B65] hover:bg-[#135954] text-white text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Store className="w-4 h-4 text-[#F2A15A]" />
                  <span>Go to Merchant Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem('ak_role', 'CUSTOMER');
                    setUserRole('CUSTOMER');
                    window.dispatchEvent(new Event('storage'));
                  }}
                  className="w-full py-3.5 px-6 rounded-2xl bg-white hover:bg-slate-50 text-[#176B65] border border-[#176B65] text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Ticket className="w-4 h-4 text-[#176B65]" />
                  <span>Book as Customer</span>
                </button>
              </div>
            </div>
          ) : tokenLimitReached ? (
            <div className="text-center py-10 space-y-5">
              <div className="w-16 h-16 rounded-3xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto shadow-xs">
                <Ticket className="w-8 h-8" />
              </div>

              <div className="space-y-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-50 px-3.5 py-1 rounded-full border border-amber-200">
                  Active Limit Reached ({myActiveTokenCount}/3)
                </span>
                <h2 className="text-2xl font-black text-[#283B3D]">
                  No More Tokens Available
                </h2>
                <p className="text-xs text-[#283B3D]/70 font-medium max-w-md mx-auto leading-relaxed">
                  You already have {myActiveTokenCount || 3} active tokens. Please complete or cancel an existing token to book a new one.
                </p>
              </div>

              <div className="pt-2 flex justify-center max-w-md mx-auto">
                <Link
                  href="/tokens"
                  className="w-full py-3.5 px-6 rounded-2xl bg-[#176B65] hover:bg-[#135954] text-white text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Ticket className="w-4 h-4 text-[#F2A15A]" />
                  <span>View My Active Tokens</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          ) : !isCustomerAuthenticated ? (
            <div className="text-center py-10 space-y-6">
              <div className="w-16 h-16 rounded-3xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center mx-auto shadow-xs border border-[#176B65]/20">
                <ShieldCheck className="w-8 h-8" />
              </div>

              <div className="space-y-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#176B65] bg-[#DCE9E3] px-3.5 py-1 rounded-full border border-[#176B65]/20">
                  Customer Authentication Required
                </span>
                <h2 className="text-2xl font-black text-[#283B3D]">
                  Log In to Book Your Digital Token
                </h2>
                <p className="text-xs text-[#283B3D]/70 font-medium max-w-md mx-auto leading-relaxed">
                  Token passes cannot be generated without customer login or registration. Please verify your account to continue.
                </p>
              </div>

              <div className="pt-2 space-y-3.5 max-w-sm mx-auto">
                <button
                  type="button"
                  onClick={handleGoogleSignInForBooking}
                  disabled={googleBookingLoading}
                  className="w-full py-3.5 px-5 rounded-2xl bg-white hover:bg-slate-50 border border-slate-300 hover:border-slate-400 text-xs font-bold text-[#283B3D] transition-all shadow-xs flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60"
                >
                  {googleBookingLoading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin text-[#176B65]" />
                      <span>Signing in with Google...</span>
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4" viewBox="0 0 24 24">
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                      </svg>
                      <span>Continue with Google</span>
                    </>
                  )}
                </button>

                <div className="relative py-1">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200"></div>
                  </div>
                  <div className="relative flex justify-center text-[10px] uppercase font-bold text-slate-400">
                    <span className="bg-white px-3">or log in with mobile / email</span>
                  </div>
                </div>

                <Link
                  href={`/login?returnUrl=/book/${encodeURIComponent(slug)}`}
                  className="w-full py-3.5 px-5 rounded-2xl bg-[#176B65] hover:bg-[#135954] text-white text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Log In / Register Customer</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>

              {errorMsg && (
                <p className="text-xs font-bold text-rose-600 bg-rose-50 p-3 rounded-2xl border border-rose-200 max-w-sm mx-auto">
                  {errorMsg}
                </p>
              )}
            </div>
          ) : (
            <>
              <div>
                <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                  <h2 className="text-2xl font-black text-[#283B3D]">Book Your Digital Token</h2>
                  <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#176B65]/10 text-[#176B65] border border-[#176B65]/20 text-[11px] font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Verified Customer</span>
                  </div>
                </div>
              </div>

              {/* Emergency Flash Queue Broadcast Alert Banner (BRD FR-708 / FR-405) */}
              {shopBroadcast && (
                <div className={`p-4 rounded-2xl border text-xs flex items-start gap-3 shadow-xs ${shopBroadcast.severity === 'CRITICAL'
                  ? 'bg-rose-50 border-rose-300 text-rose-950'
                  : shopBroadcast.severity === 'INFO'
                    ? 'bg-teal-50 border-teal-300 text-teal-950'
                    : 'bg-amber-50 border-amber-300 text-amber-950'
                  }`}>
                  <Radio className={`w-5 h-5 shrink-0 mt-0.5 animate-pulse ${shopBroadcast.severity === 'CRITICAL' ? 'text-rose-600' : shopBroadcast.severity === 'INFO' ? 'text-teal-600' : 'text-amber-600'
                    }`} />
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black uppercase tracking-wider text-[10px] px-2 py-0.5 rounded bg-black/10">
                        ⚡ Live Emergency Notice: {shopBroadcast.reason}
                      </span>
                      {shopBroadcast.delayMinutes > 0 && (
                        <span className="font-extrabold text-[11px] text-amber-900 bg-amber-200 px-2 py-0.5 rounded-md">
                          +{shopBroadcast.delayMinutes} min temporary delay
                        </span>
                      )}
                    </div>
                    <p className="font-semibold text-xs leading-relaxed">
                      {shopBroadcast.message}
                    </p>
                    <p className="text-[11px] text-slate-500 font-medium">
                      ℹ️ You may still take a token; the estimated counter turn time reflects this operational delay.
                    </p>
                  </div>
                </div>
              )}

              {/* Daily Token Availability & Active Chair Guard */}
              {(() => {
                let activeChairsCount = 0;
                if (shop?.stationsJson) {
                  try {
                    const parsedSt = JSON.parse(shop.stationsJson);
                    if (Array.isArray(parsedSt)) {
                      activeChairsCount = parsedSt.filter((s) => s && s.active !== false).length;
                    }
                  } catch (e) { }
                }

                if (activeChairsCount === 0) {
                  return (
                    <div className="py-8 px-5 rounded-3xl bg-amber-50/80 border border-amber-200 text-center space-y-4">
                      <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto border border-amber-200">
                        <Store className="w-7 h-7" />
                      </div>
                      <div className="space-y-1">
                        <span className="inline-block text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full bg-amber-100 text-amber-800">
                          Setup In Progress
                        </span>
                        <h3 className="text-lg font-black text-[#283B3D]">Counter Not Ready Yet</h3>
                        <p className="text-xs text-slate-600 font-medium max-w-sm mx-auto leading-relaxed">
                          {shop?.name || 'This shop'} has not added any active Chairs / Counters yet. Token booking will open as soon as a counter is added.
                        </p>
                      </div>
                      <Link
                        href="/shops"
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black shadow-sm"
                      >
                        <span>Browse Nearby Shops</span>
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    </div>
                  );
                }

                const cap = Number(shop?.tokenCap) || 50;
                const issued = Number(shop?.totalTokensIssued) || 0;
                const tokensLeft = Math.max(0, cap - issued);
                const groupExceedsLeft = effectiveGroupSize > tokensLeft;

                if (tokensLeft <= 0) {
                  return (
                    <div className="py-8 px-5 rounded-3xl bg-rose-50/70 border border-rose-200 text-center space-y-4">
                      <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto border border-rose-200">
                        <Ticket className="w-7 h-7" />
                      </div>
                      <div className="space-y-1">
                        <span className="inline-block text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full bg-rose-100 text-rose-700">
                          0 / {cap} Tokens Left
                        </span>
                        <h3 className="text-lg font-black text-[#283B3D]">Token Not Available</h3>
                        <p className="text-xs text-slate-600 font-medium max-w-sm mx-auto leading-relaxed">
                          All {cap} daily tokens for {shop?.name} have been issued today. Please check back tomorrow or try another nearby shop.
                        </p>
                      </div>
                      <Link
                        href="/shops"
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black shadow-sm"
                      >
                        <span>Browse Nearby Shops</span>
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                    </div>
                  );
                }

                return (
                  <>
                    <div className={`px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-2 text-xs font-bold ${
                      tokensLeft <= 10
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-[#F3F1E9]/70 border-[#DCE9E3] text-[#283B3D]'
                    }`}>
                      <span className="flex items-center gap-1.5">
                        <Ticket className="w-3.5 h-3.5 text-[#176B65]" />
                        <span>Tokens Left Today</span>
                      </span>
                      <span className="font-black">
                        {tokensLeft} / {cap} left
                      </span>
                    </div>

                    {groupExceedsLeft && (
                      <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>Only {tokensLeft} {tokensLeft === 1 ? 'token' : 'tokens'} left today. Please reduce people to {tokensLeft} or fewer.</span>
                      </div>
                    )}

              <form onSubmit={handleInitiateBooking} className="space-y-6">

                {/* 1. Group Size Mode Selection (1, 2, or Custom) */}
                <div>
                  <label className="block text-xs font-bold text-[#283B3D] mb-2">
                    Number of Persons
                  </label>

                  <div className="grid grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSelectedGroupMode('1')}
                      className={`py-2.5 px-2 rounded-2xl text-xs font-bold transition-all cursor-pointer border whitespace-nowrap ${selectedGroupMode === '1'
                        ? 'bg-[#176B65] text-white border-[#176B65] shadow-sm'
                        : 'bg-[#F3F1E9]/70 text-[#283B3D] border-[#DCE9E3] hover:bg-[#DCE9E3]'
                        }`}
                    >
                      1 Person
                    </button>

                    <button
                      type="button"
                      disabled={tokensLeft < 2}
                      onClick={() => setSelectedGroupMode('2')}
                      className={`py-2.5 px-2 rounded-2xl text-xs font-bold transition-all cursor-pointer border whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${selectedGroupMode === '2'
                        ? 'bg-[#176B65] text-white border-[#176B65] shadow-sm'
                        : 'bg-[#F3F1E9]/70 text-[#283B3D] border-[#DCE9E3] hover:bg-[#DCE9E3]'
                        }`}
                    >
                      2 People
                    </button>

                    <button
                      type="button"
                      disabled={tokensLeft < 3}
                      onClick={() => setSelectedGroupMode('custom')}
                      className={`py-2.5 px-2 rounded-2xl text-xs font-bold transition-all cursor-pointer border whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${selectedGroupMode === 'custom'
                        ? 'bg-[#176B65] text-white border-[#176B65] shadow-sm'
                        : 'bg-[#F3F1E9]/70 text-[#283B3D] border-[#DCE9E3] hover:bg-[#DCE9E3]'
                        }`}
                    >
                      Group (3+)
                    </button>
                  </div>

                  {/* Custom Number Input if 'custom' is selected */}
                  {selectedGroupMode === 'custom' && (
                    <motion.div
                      initial={{ opacity: 0, y: -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-2.5 p-3 sm:p-3.5 bg-[#F3F1E9] rounded-2xl border border-[#DCE9E3] flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-bold text-[#283B3D]">Total People:</span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setCustomCount(prev => {
                            const n = parseInt(prev, 10);
                            return String(Math.max(3, (Number.isNaN(n) ? 3 : n) - 1));
                          })}
                          className="w-8 h-8 rounded-xl bg-white border border-[#DCE9E3] flex items-center justify-center font-bold text-[#176B65] hover:bg-[#DCE9E3] transition-colors"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>

                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={customCount}
                          onChange={(e) => {
                            const cleaned = e.target.value.replace(/[^0-9]/g, '');
                            setCustomCount(cleaned);
                          }}
                          onBlur={() => {
                            const n = parseInt(customCount, 10);
                            if (Number.isNaN(n) || n < 3) setCustomCount('3');
                            else if (n > 50) setCustomCount('50');
                            else setCustomCount(String(n));
                          }}
                          className="w-14 text-center font-token font-bold text-base bg-white border border-[#DCE9E3] rounded-xl py-1 focus:outline-none focus:border-[#176B65]"
                        />

                        <button
                          type="button"
                          onClick={() => setCustomCount(prev => {
                            const n = parseInt(prev, 10);
                            return String(Math.min(50, Math.max(3, Number.isNaN(n) ? 3 : n) + 1));
                          })}
                          className="w-8 h-8 rounded-xl bg-white border border-[#DCE9E3] flex items-center justify-center font-bold text-[#176B65] hover:bg-[#DCE9E3] transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </motion.div>
                  )}
                </div>

                {/* 2. Customer Details & Service Required */}
                <div className="space-y-4 pt-1">
                  <div>
                    <label className="block text-xs font-bold text-[#283B3D] mb-1.5">
                      Your Full Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Rahul Sharma"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="w-full px-4 py-3 rounded-2xl border border-[#DCE9E3] focus:border-[#176B65] focus:outline-none text-sm text-[#283B3D] bg-[#F3F1E9]/40"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#283B3D] mb-1.5">
                      Mobile Number <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-4 top-3.5 text-xs font-bold text-[#283B3D]/60">+91</span>
                      <input
                        type="tel"
                        maxLength={10}
                        placeholder="9876543210"
                        value={customerPhone}
                        onChange={async (e) => {
                          const val = e.target.value.replace(/\D/g, '').slice(0, 10);
                          setCustomerPhone(val);
                          if (val.length === 10) {
                            let matched = false;
                            if (typeof window !== 'undefined') {
                              try {
                                const savedProfiles = JSON.parse(localStorage.getItem('ak_customer_profiles') || '{}');
                                if (savedProfiles[val]?.name) {
                                  setCustomerName(savedProfiles[val].name);
                                  if (savedProfiles[val].age) setCustomerAge(String(savedProfiles[val].age));
                                  matched = true;
                                }
                              } catch (err) { }
                            }
                            if (!matched) {
                              try {
                                const res = await authApi.checkPhone(val);
                                if (res?.data?.data?.registered && res.data.data.name) {
                                  setCustomerName(res.data.data.name);
                                  if (res.data.data.age) setCustomerAge(String(res.data.data.age));
                                }
                              } catch (err) { }
                            }
                          }
                        }}
                        className="w-full pl-13 pr-4 py-3 rounded-2xl border border-[#DCE9E3] focus:border-[#176B65] focus:outline-none text-sm font-semibold text-[#283B3D] bg-[#F3F1E9]/40 tracking-wider"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#283B3D] mb-1.5">
                      Age <span className="text-slate-400 font-normal text-[11px]">(Optional)</span>
                    </label>
                    <div className="relative">
                      <Calendar className="w-4 h-4 text-slate-400 absolute left-4 top-3.5" />
                      <input
                        type="number"
                        min={5}
                        max={115}
                        placeholder="e.g. 25"
                        value={customerAge}
                        onChange={(e) => setCustomerAge(e.target.value)}
                        className="w-full pl-11 pr-4 py-3 rounded-2xl border border-[#DCE9E3] focus:border-[#176B65] focus:outline-none text-sm text-[#283B3D] bg-[#F3F1E9]/40"
                      />
                    </div>
                  </div>

                  {/* Compact Service Dropdown Trigger (Opens Full-Page Service Picker) */}
                  <div className="space-y-2 pt-1">
                    <label className="text-xs font-bold text-[#283B3D] flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5 text-[#176B65]" />
                      <span>Services</span>
                    </label>

                    <button
                      type="button"
                      onClick={() => setServicePickerTarget('MAIN')}
                      className="w-full px-4 py-3 rounded-2xl border border-[#DCE9E3] hover:border-[#176B65] bg-[#F3F1E9]/50 text-left flex items-center justify-between gap-2 cursor-pointer transition-all"
                    >
                      <span className={`text-xs font-bold truncate ${selectedServicesList.length > 0 ? 'text-[#283B3D]' : 'text-slate-400'}`}>
                        {selectedServicesList.length > 0
                          ? `${selectedServicesList.length} ${selectedServicesList.length === 1 ? 'Service' : 'Services'} • ~${selectedServicesList.reduce((s, i) => s + (i.duration || 15), 0)}m • ₹${selectedServicesList.reduce((s, i) => s + (i.price || 0), 0)}`
                          : 'Tap to select services or add custom...'}
                      </span>
                      <span className="text-xs font-black text-[#176B65] shrink-0">Choose ▾</span>
                    </button>

                    {selectedServicesList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {selectedServicesList.map((item, sIdx) => (
                          <span
                            key={item.id || sIdx}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-[#DCE9E3] text-[11px] font-bold text-[#283B3D]"
                          >
                            <span>{item.name}</span>
                            {item.price > 0 && <span className="text-[#176B65]">₹{item.price}</span>}
                            <button
                              type="button"
                              onClick={() => handleRemoveServiceFromList(item.id)}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="Remove"
                            >
                              ✕
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 3. Companion Members Details (if groupSize > 1) */}
                  {effectiveGroupSize > 1 && (
                    <div className="space-y-3 pt-3 border-t border-[#DCE9E3]">
                      <div className="flex items-center gap-2">
                        <UserPlus className="w-4 h-4 text-[#176B65]" />
                        <span className="text-xs font-bold text-[#176B65]">
                          Companions ({effectiveGroupSize - 1})
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        {companionDetails.map((comp, idx) => {
                          const compSelected = Array.isArray(comp.selectedServices) ? comp.selectedServices : [];
                          const compTotal = compSelected.reduce((s, item) => s + (item.price || 0), 0);
                          const compDur = compSelected.reduce((s, item) => s + (item.duration || 15), 0);

                          return (
                            <div key={idx} className="p-3 bg-[#F3F1E9]/60 rounded-2xl border border-[#DCE9E3] space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-[#283B3D]">
                                  Person {idx + 2}
                                </span>
                                {compSelected.length > 0 && (
                                  <span className="text-[10px] font-bold text-[#176B65] bg-[#DCE9E3]/60 px-2 py-0.5 rounded-lg">
                                    {compSelected.length} Selected • ~{compDur}m{compTotal > 0 ? ` • ₹${compTotal}` : ''}
                                  </span>
                                )}
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  placeholder={`Person ${idx + 2} Name (Optional)`}
                                  value={comp.name}
                                  onChange={(e) => {
                                    const updated = [...companionDetails];
                                    updated[idx] = { ...updated[idx], name: e.target.value };
                                    setCompanionDetails(updated);
                                  }}
                                  className="w-full px-3 py-2 rounded-xl border border-[#DCE9E3] focus:border-[#176B65] focus:outline-none text-xs text-[#283B3D] bg-white"
                                />

                                <button
                                  type="button"
                                  onClick={() => setServicePickerTarget(idx)}
                                  className="w-full px-3 py-2 rounded-xl border border-[#DCE9E3] hover:border-[#176B65] bg-white text-left flex items-center justify-between gap-2 cursor-pointer text-xs font-bold"
                                >
                                  <span className={`truncate ${compSelected.length > 0 ? 'text-[#283B3D]' : 'text-slate-400'}`}>
                                    {compSelected.length > 0 ? `${compSelected.length} Service(s)` : 'Select Services'}
                                  </span>
                                  <span className="text-[#176B65] shrink-0">▾</span>
                                </button>
                              </div>

                              {compSelected.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 pt-0.5">
                                  {compSelected.map((item, cIdx) => (
                                    <span
                                      key={item.id || cIdx}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-[#DCE9E3] text-[11px] font-semibold text-[#283B3D]"
                                    >
                                      <span>{item.name}{item.price > 0 ? ` (₹${item.price})` : ''}</span>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveCompanionService(idx, item.id)}
                                        className="text-slate-400 hover:text-rose-600 font-bold cursor-pointer"
                                        title="Remove item"
                                      >
                                        ✕
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {(isShopClosed || isShopBreak || !isAcceptingTokens) && (
                  <p className={`text-xs font-bold p-3 rounded-2xl border ${
                    isShopClosed
                      ? 'text-rose-700 bg-rose-50 border-rose-200'
                      : 'text-amber-800 bg-amber-50 border-amber-200'
                  }`}>
                    {isShopClosed
                      ? '🔴 Shop is currently CLOSED. New tokens cannot be generated right now.'
                      : '⏸️ Shop is currently on BREAK. Token generation will resume once the shop reopens.'}
                  </p>
                )}

                {errorMsg && (
                  <p className="text-xs font-bold text-rose-600 bg-rose-50 p-3 rounded-2xl border border-rose-200">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={booking || !isAcceptingTokens || groupExceedsLeft}
                  className="w-full py-4 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-extrabold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {booking ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Issuing Token...</span>
                    </>
                  ) : isShopClosed ? (
                    <>
                      <Ticket className="w-4 h-4 text-rose-200" />
                      <span>Shop is Closed</span>
                    </>
                  ) : isShopBreak || !isAcceptingTokens ? (
                    <>
                      <Ticket className="w-4 h-4 text-amber-200" />
                      <span>Shop is on Break</span>
                    </>
                  ) : groupExceedsLeft ? (
                    <>
                      <Ticket className="w-4 h-4 text-amber-200" />
                      <span>Only {tokensLeft} Token{tokensLeft === 1 ? '' : 's'} Left</span>
                    </>
                  ) : (
                    <>
                      <Ticket className="w-4 h-4 text-[#DCE9E3]" />
                      <span>Confirm & Get Digital Token</span>
                    </>
                  )}
                </button>
              </form>
                  </>
                );
              })()}
            </>
          )}
        </div>

      </div>

      {/* OTP Verification Modal */}
      <AnimatePresence>
        {showOtpModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-6 sm:p-8 max-w-sm w-full space-y-6 shadow-2xl border border-[#DCE9E3]"
            >
              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center mx-auto mb-2">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-black text-[#283B3D]">Verify Mobile OTP</h3>
                <p className="text-xs text-[#283B3D]/70 font-medium">
                  Enter the verification code sent to <br />
                  <strong className="text-[#176B65] font-bold">+91 {customerPhone}</strong>
                </p>
              </div>

              {otpSuccessMessage && (
                <div className="text-center text-[11px] font-bold text-[#176B65] bg-[#DCE9E3]/60 p-2 rounded-xl border border-[#176B65]/20">
                  {otpSuccessMessage}
                </div>
              )}

              <form onSubmit={handleVerifyOtpAndJoin} className="space-y-4">
                <div>
                  <input
                    type="password"
                    maxLength={6}
                    autoFocus
                    placeholder="Enter 4-Digit OTP"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                    className="w-full px-4 py-3 rounded-2xl border border-[#DCE9E3] focus:border-[#176B65] focus:outline-none text-center font-token text-2xl font-bold tracking-widest text-[#283B3D] bg-[#F3F1E9]/50"
                    required
                  />
                  <span className="block text-[11px] text-center text-slate-400 font-medium mt-1.5">
                    Enter the code received on your registered phone number
                  </span>
                </div>

                {otpError && (
                  <p className="text-xs font-bold text-rose-600 bg-rose-50 p-2 rounded-xl border border-rose-200 text-center">
                    {otpError}
                  </p>
                )}

                <div className="space-y-2 pt-2">
                  <button
                    type="submit"
                    disabled={otpLoading}
                    className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-extrabold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {otpLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Verifying...</span>
                      </>
                    ) : (
                      <span>Verify & Book Token</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowOtpModal(false)}
                    className="w-full py-2.5 rounded-2xl text-xs font-bold text-[#283B3D]/70 hover:text-[#283B3D] transition-colors"
                  >
                    Change Phone Number
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Full-Page Write Review & Comment View (Direct Customer & Guest Feedback) */}
      <AnimatePresence>
        {writeReviewModalOpen && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed inset-0 z-50 bg-[#FAF8F5] overflow-y-auto overscroll-contain"
          >
            {/* Sticky Full-Page Header */}
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3] px-4 sm:px-6 py-3.5">
              <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setWriteReviewModalOpen(false)}
                    className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#176B65] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                    aria-label="Back"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="min-w-0">
                    <h3 className="font-black text-sm sm:text-base text-[#283B3D] truncate">Write Review / Comment</h3>
                    <p className="text-[11px] text-slate-500 font-medium truncate">For {shop?.name || 'this shop'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setWriteReviewModalOpen(false)}
                  className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer shrink-0 font-bold"
                  aria-label="Close"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="max-w-xl mx-auto p-4 sm:p-6">
              <form onSubmit={handleSubmitDirectReview} className="bg-white rounded-3xl p-5 sm:p-7 border border-[#DCE9E3] shadow-xs space-y-5">
                {/* 1-5 Star Rating Picker */}
                <div className="text-center space-y-1 py-1">
                  <span className="text-[11px] font-bold text-slate-400 uppercase">Rate your Experience</span>
                  <div className="flex items-center justify-center gap-2">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setNewReviewStars(star)}
                        className="text-2xl text-amber-400 hover:scale-125 transition-transform cursor-pointer"
                      >
                        {star <= newReviewStars ? '★' : '☆'}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs font-bold text-[#176B65]">{newReviewStars} Out of 5 Stars</span>
                </div>

                {/* Name */}
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#283B3D] block">Your Name</label>
                  <input
                    type="text"
                    value={newReviewName}
                    onChange={(e) => setNewReviewName(e.target.value)}
                    placeholder="e.g. Noor Mohammad"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#DCE9E3] bg-slate-50 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                  />
                </div>

                {/* Tags */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-[#283B3D] block">Experience Highlights</label>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: 'ON_TIME', label: '⏱️ On-Time Turn' },
                      { key: 'BEHAVIOUR', label: '🤝 Polite Staff' },
                      { key: 'ACCURACY', label: '✨ Fair Wait' }
                    ].map(tag => {
                      const active = newReviewTags.includes(tag.key);
                      return (
                        <button
                          key={tag.key}
                          type="button"
                          onClick={() => {
                            setNewReviewTags(prev => active ? prev.filter(t => t !== tag.key) : [...prev, tag.key]);
                          }}
                          className={`text-[10px] font-bold px-2.5 py-1 rounded-full border transition-all cursor-pointer ${active ? 'bg-[#176B65] text-white border-[#176B65]' : 'bg-slate-50 text-slate-600 border-slate-200'
                            }`}
                        >
                          {tag.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Comment Text */}
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-[#283B3D] block">Your Comment / Feedback</label>
                  <textarea
                    rows={4}
                    value={newReviewComment}
                    onChange={(e) => setNewReviewComment(e.target.value)}
                    placeholder="How was the service and wait time? Share your feedback..."
                    className="w-full p-3 rounded-xl border border-[#DCE9E3] bg-slate-50 text-xs font-medium text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                  />
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setWriteReviewModalOpen(false)}
                    className="flex-1 py-3 rounded-xl border border-[#DCE9E3] text-[#283B3D] font-bold text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={newReviewSubmitting || !newReviewComment.trim()}
                    className="flex-1 py-3 rounded-xl bg-[#176B65] hover:bg-[#135954] text-white font-bold text-xs shadow-md transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{newReviewSubmitting ? 'Posting...' : 'Post Review'}</span>
                  </button>
                </div>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-Page Service Picker (For Main Customer & Companions) */}
      <AnimatePresence>
        {servicePickerTarget !== null && (() => {
          const isMain = servicePickerTarget === 'MAIN';
          const compIdx = isMain ? -1 : Number(servicePickerTarget);
          const compObj = !isMain ? companionDetails[compIdx] : null;
          const activeSelected = isMain
            ? selectedServicesList
            : (Array.isArray(compObj?.selectedServices) ? compObj.selectedServices : []);
          const options = customServices.length > 0
            ? customServices
            : getCategoryServices(shop?.categoryName).map((name, i) => ({
                id: `cat-srv-${i}`,
                name,
                price: 0,
                duration: shop?.defaultServiceMin || 15
              }));
          const totalAmt = activeSelected.reduce((s, i) => s + (i.price || 0), 0);
          const totalDur = activeSelected.reduce((s, i) => s + (i.duration || 15), 0);

          return (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              className="fixed inset-0 z-[60] bg-[#FAF8F5] flex flex-col overflow-hidden overscroll-contain"
            >
              {/* Sticky Header */}
              <div className="bg-white/95 backdrop-blur-md border-b border-[#DCE9E3] px-4 sm:px-6 py-3.5 shrink-0">
                <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setServicePickerTarget(null)}
                      className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#176B65] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                      aria-label="Back"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <div className="min-w-0">
                      <h3 className="font-black text-sm sm:text-base text-[#283B3D] truncate">
                        {isMain ? 'Select Services' : `Services for ${compObj?.name?.trim() || `Person ${compIdx + 2}`}`}
                      </h3>
                      {activeSelected.length > 0 && (
                        <p className="text-[11px] font-bold text-[#176B65]">
                          {activeSelected.length} Selected • ~{totalDur}m{totalAmt > 0 ? ` • ₹${totalAmt}` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setServicePickerTarget(null)}
                    className="px-4 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black cursor-pointer shrink-0"
                  >
                    Done
                  </button>
                </div>
              </div>

              {/* Scrollable Services List */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
                <div className="max-w-2xl mx-auto space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {options.map((srv, idx) => {
                      const isSelected = activeSelected.some(item => item.name.toLowerCase() === srv.name.toLowerCase());
                      const dur = srv.duration || srv.durationMin || 15;
                      return (
                        <button
                          key={srv.id || idx}
                          type="button"
                          onClick={() => isMain ? handleToggleServiceSelection(srv) : handleToggleCompanionService(compIdx, srv)}
                          className={`p-3.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer active:scale-[0.98] ${isSelected
                            ? 'bg-[#176B65] text-white border-[#176B65] shadow-sm'
                            : 'bg-white text-[#283B3D] border-[#DCE9E3] hover:border-[#176B65]'
                            }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-black shrink-0 ${isSelected ? 'bg-white/20 text-white' : 'bg-[#F3F1E9] text-[#176B65]'}`}>
                              {isSelected ? '✓' : '+'}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-black truncate">{srv.name}</div>
                              <div className={`text-[10px] font-semibold ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>
                                ~{dur} min
                              </div>
                            </div>
                          </div>
                          {srv.price > 0 && (
                            <span className={`text-xs font-black px-2 py-1 rounded-lg shrink-0 ${isSelected ? 'bg-white/20 text-white' : 'bg-[#F3F1E9] text-[#176B65]'}`}>
                              ₹{srv.price}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom Service Input Inside Full-Page Picker */}
                  <div className="bg-white rounded-2xl p-3.5 border border-[#DCE9E3] space-y-2">
                    <label className="block text-xs font-bold text-[#283B3D]">Add Custom Service</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Type custom service..."
                        value={isMain ? customServiceInput : (compObj?.customInput || '')}
                        onChange={(e) => {
                          if (isMain) {
                            setCustomServiceInput(e.target.value);
                          } else {
                            const updated = [...companionDetails];
                            updated[compIdx] = { ...updated[compIdx], customInput: e.target.value };
                            setCompanionDetails(updated);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            isMain ? handleAddCustomServiceToList() : handleAddCompanionCustomService(compIdx);
                          }
                        }}
                        className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#DCE9E3] focus:border-[#176B65] focus:outline-none text-xs text-[#283B3D] bg-slate-50"
                      />
                      <button
                        type="button"
                        onClick={() => isMain ? handleAddCustomServiceToList() : handleAddCompanionCustomService(compIdx)}
                        disabled={isMain ? !customServiceInput.trim() : !(compObj?.customInput || '').trim()}
                        className="px-4 py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white font-bold text-xs disabled:opacity-40 cursor-pointer shrink-0"
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* True Full-Screen Shop Photo Viewer with Fit / Full Fill Option */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-[70] bg-black w-screen h-screen flex flex-col"
        >
          <div className="flex items-center justify-between gap-3 px-4 py-3 bg-black/75 backdrop-blur-md border-b border-white/10 text-white shrink-0">
            <span className="text-xs sm:text-sm font-bold truncate">
              {previewPhoto.caption && !/^\d+$/.test(String(previewPhoto.caption).trim())
                ? previewPhoto.caption
                : (shop?.name || 'Shop Photo')}
            </span>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPhotoFitMode(prev => prev === 'CONTAIN' ? 'COVER' : 'CONTAIN')}
                className="px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold cursor-pointer transition-colors"
              >
                {photoFitMode === 'CONTAIN' ? 'Full Screen Fill' : 'Fit Screen'}
              </button>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/35 flex items-center justify-center cursor-pointer text-white font-bold"
                aria-label="Close"
              >
                ✕
              </button>
            </div>
          </div>

          <div
            onClick={() => setPreviewPhoto(null)}
            className="flex-1 w-full h-full overflow-hidden flex items-center justify-center cursor-pointer"
          >
            <img
              src={previewPhoto.url || previewPhoto.dataUrl}
              alt="Full preview"
              onClick={(e) => e.stopPropagation()}
              className={`w-full h-full ${photoFitMode === 'COVER' ? 'object-cover' : 'object-contain'}`}
            />
          </div>
        </div>
      )}

    </div>
  );
}
