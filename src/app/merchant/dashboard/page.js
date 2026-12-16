"use client";

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  Store, Users, Clock, CheckCircle2, AlertCircle, Play, Pause,
  Power, ArrowLeft, ArrowRight, UserPlus, Phone, Volume2, VolumeX, QrCode, Printer,
  Sparkles, RefreshCw, ChevronRight, ChevronDown, X, UserCheck, ShieldCheck, Ticket, MessageCircle, MapPin,
  LogOut, PlusCircle, Lock, Megaphone, BarChart3, TrendingUp, Calendar, Download, Flame, Zap, Award, FileSpreadsheet,
  Search, Filter, IndianRupee, Receipt, CreditCard, Banknote, FileText, Check, Plus,
  Coffee, Utensils, Timer, Gauge, SlidersHorizontal, AlertTriangle, PlayCircle, PauseCircle,
  Settings, Building, Edit3, Save, Info, Bell, ToggleLeft, ToggleRight, CalendarDays, PhoneCall,
  Moon, RotateCcw, Archive, ShieldAlert,
  Star, ThumbsUp, MessageSquare, Flag, Reply, CornerDownRight,
  Radio, Siren, Send, Copy, ExternalLink, Trash2,
  BookOpen, Wallet, History,
  KeyRound, BadgeCheck, Fingerprint, Image as ImageIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import OfficialBrandLogo from '@/components/OfficialBrandLogo';
import QRCode from 'qrcode';
import { downloadStandeePoster } from '@/lib/standeeGenerator';
import { queueApi, reviewApi, shopApi } from '@/lib/api';
import { playChime } from '@/lib/audioChime';
import { enforceCleanSlate } from '@/lib/storageSync';
import { deduplicateAddress, isShopWeeklyOffToday, parseWeeklyOffDays, validatePincodeWithAddress } from '@/lib/location';
import SmartAddressPicker from '@/components/SmartAddressPicker';
import ShopPhotosUploader from '@/components/ShopPhotosUploader';

export function parseCustomerAndServices(rawName, rawService) {
  let cleanName = (rawName || 'Customer').trim();
  let servicesString = '';
  let items = [];
  let totalCost = '';
  let estTime = '';

  // 1. Handle Array or String for rawService
  if (Array.isArray(rawService)) {
    items = rawService.map(s => String(s).trim()).filter(Boolean);
    servicesString = items.join(', ');
  } else if (typeof rawService === 'string') {
    servicesString = rawService.trim();
  }

  // 2. If customerName has "(...services...)" appended:
  const parenMatch = cleanName.match(/^([^(]+?)\s*\((.+)\)$/);
  if (parenMatch && (parenMatch[2].includes('₹') || parenMatch[2].includes('•') || parenMatch[2].includes('Total:') || parenMatch[2].includes('~'))) {
    cleanName = parenMatch[1].trim() || 'Customer';
    if (!servicesString || servicesString === 'General Service') {
      servicesString = parenMatch[2].trim();
    }
  }

  // 3. Parse discrete service items, totalCost, and estTime from servicesString
  if (servicesString && servicesString !== 'General Service') {
    const parts = servicesString.split('•').map(p => p.trim());
    const servicePart = parts[0] || '';

    parts.slice(1).forEach(p => {
      const lower = p.toLowerCase();
      if (lower.startsWith('total:')) {
        totalCost = p.replace(/total:\s*/i, '').trim();
      } else if (p.startsWith('~') || p.includes('m') || p.includes('min')) {
        estTime = p.trim();
      } else if (p.startsWith('₹')) {
        totalCost = p.trim();
      }
    });

    if (servicePart) {
      // Split by comma outside parentheses: e.g. "Haircut & Styling (₹150), Beard Trim (₹100)"
      let splitItems = servicePart.split(/,(?![^()]*\))/).map(s => s.trim()).filter(Boolean);
      // Also split by '+' if comma was not used
      if (splitItems.length === 1 && servicePart.includes('+')) {
        splitItems = servicePart.split('+').map(s => s.trim()).filter(Boolean);
      }
      if (splitItems.length > 0) {
        items = splitItems;
      }
    }
  }

  // If items is empty
  if (items.length === 0) {
    if (servicesString && servicesString !== 'General Service') {
      items = [servicesString];
    } else {
      items = ['General Service'];
    }
  }

  // Auto-calculate totalCost from items if not already extracted
  if (!totalCost && items.length > 0) {
    let sum = 0;
    let foundPrice = false;
    items.forEach(it => {
      const pMatch = it.match(/₹\s*(\d+)/);
      if (pMatch) {
        sum += parseInt(pMatch[1], 10);
        foundPrice = true;
      }
    });
    if (foundPrice && sum > 0) {
      totalCost = `₹${sum.toLocaleString('en-IN')}`;
    }
  }

  return {
    cleanName: cleanName || 'Customer',
    servicesString: servicesString || 'General Service',
    items,
    totalCost,
    estTime
  };
}

export default function MerchantDashboardPage() {
  // Service Dropdown toggle states for Queue, Stations, and Next Customer
  const [expandedQueueServices, setExpandedQueueServices] = useState({});
  const [expandedStationServices, setExpandedStationServices] = useState({});
  const [stationExtraDrafts, setStationExtraDrafts] = useState({});
  const [expandedNextCustomerService, setExpandedNextCustomerService] = useState(false);

  const handleAddCustomServiceToStation = (stationId) => {
    const draft = stationExtraDrafts[stationId] || {};
    const svcName = String(draft.name || '').trim();
    if (!svcName) return;
    const priceNum = Math.max(0, Number(draft.price) || 0);
    const durNum = Math.max(1, Number(draft.duration) || 15);
    const label = priceNum > 0 ? `${svcName} (₹${priceNum})` : svcName;

    const nextStations = stations.map((st) => {
      if (st.id !== stationId || !st.currentToken) return st;
      const parsed = parseServiceDetails(st.currentToken.service || st.currentToken.customerPurpose);
      const nextItems = [...(parsed.items || []), label];
      const nextTotal = nextItems.reduce((sum, item) => {
        const m = item.match(/₹\s*(\d+(?:,\d+)*)/);
        return sum + (m ? Number(m[1].replace(/,/g, '')) || 0 : 0);
      }, 0);
      const nextServiceStr = nextTotal > 0
        ? `${nextItems.join(', ')} • Total: ₹${nextTotal}`
        : nextItems.join(', ');
      const prevDur = Number(st.currentToken.serviceDurationMin) || 15;
      return {
        ...st,
        currentToken: {
          ...st.currentToken,
          service: nextServiceStr,
          customerPurpose: nextServiceStr,
          serviceDurationMin: prevDur + durNum
        }
      };
    });

    setStations(nextStations);
    try {
      if (activeShop?.slug) {
        localStorage.setItem(`ak_shop_stations_${activeShop.slug.toLowerCase()}`, JSON.stringify(nextStations));
      }
      if (activeShop?.id && String(activeShop.id).includes('-')) {
        shopApi.updateStations(activeShop.id, nextStations).catch(() => { });
      }
    } catch (e) { }
    setStationExtraDrafts((prev) => ({ ...prev, [stationId]: { name: '', price: '', duration: '' } }));
    setAnnouncementMsg(`✅ Added ${label} (~${durNum}m)`);
    setTimeout(() => setAnnouncementMsg(''), 2000);
  };

  const toggleQueueService = (id) => {
    setExpandedQueueServices(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const toggleStationService = (stationId) => {
    setExpandedStationServices(prev => ({
      ...prev,
      [stationId]: !prev[stationId]
    }));
  };

  // Authorization Gate State
  const [isAuthorized, setIsAuthorized] = useState(null); // null = checking, true = authorized, false = blocked
  const [currentUserRole, setCurrentUserRole] = useState('GUEST');

  // Merchant Shop State
  const [activeShop, setActiveShop] = useState(null);
  const [shopStatus, setShopStatus] = useState('OPEN'); // OPEN, PAUSED, CLOSED

  // Live Queue State
  const [servingToken, setServingToken] = useState(null);
  const [readyForBillingList, setReadyForBillingList] = useState([]);
  const [waitingQueue, setWaitingQueue] = useState([]);
  const [completedList, setCompletedList] = useState([]);
  const [absentList, setAbsentList] = useState([]);
  const [counterSeconds, setCounterSeconds] = useState(145); // simulated timer elapsed

  // Walk-in Customer Modal
  const [walkinModalOpen, setWalkinModalOpen] = useState(false);
  const [walkinName, setWalkinName] = useState('');
  const [walkinPhone, setWalkinPhone] = useState('');
  const [walkinGroupSize, setWalkinGroupSize] = useState(1);
  const [tokenGenerationMode, setTokenGenerationMode] = useState('INDIVIDUAL'); // 'INDIVIDUAL' | 'GROUP'
  const [walkinService, setWalkinService] = useState('');
  const [walkinSelectedServices, setWalkinSelectedServices] = useState([]);
  const [walkinPersonServices, setWalkinPersonServices] = useState({});
  const [walkinPersonDetails, setWalkinPersonDetails] = useState({});
  const [walkinActivePersonIdx, setWalkinActivePersonIdx] = useState('ALL');
  const [walkinCustomServiceInput, setWalkinCustomServiceInput] = useState('');
  const [walkinCustomServicePrice, setWalkinCustomServicePrice] = useState('');
  const [walkinCustomServiceDuration, setWalkinCustomServiceDuration] = useState('15');
  const [walkinServicePickerOpen, setWalkinServicePickerOpen] = useState(false);
  const [walkinServiceSearch, setWalkinServiceSearch] = useState('');

  // BRD FR-605 / FR-302: Printable Counter QR Standee Generator State
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [toolsDropdownOpen, setToolsDropdownOpen] = useState(false);
  const [tabDropdownOpen, setTabDropdownOpen] = useState(false);
  const [standeeQrUrl, setStandeeQrUrl] = useState('');
  const [standeeFormat, setStandeeFormat] = useState('TABLETOP'); // 'TABLETOP' (A5) | 'POSTER' (A4) | 'STICKER' (Square)
  const [standeeTheme, setStandeeTheme] = useState('EMERALD'); // 'EMERALD' | 'MIDNIGHT' | 'MINIMAL'
  const [standeeTagline, setStandeeTagline] = useState('Skip the waiting line. Scan QR & relax until your turn is called!');
  const [showStandeeHours, setShowStandeeHours] = useState(true);
  const [showStandeeWifi, setShowStandeeWifi] = useState(false);
  const [standeeWifiName, setStandeeWifiName] = useState('');
  const [standeeWifiPass, setStandeeWifiPass] = useState('');
  const [standeeCopied, setStandeeCopied] = useState(false);

  // Sound chime notification toggle
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [announcementMsg, _setAnnouncementMsg] = useState('');
  const announcementTimerRef = useRef(null);

  // Universal auto-dismissing toast setter (strictly capped to 2.5 seconds anywhere)
  const setAnnouncementMsg = (msg) => {
    if (announcementTimerRef.current) {
      clearTimeout(announcementTimerRef.current);
      announcementTimerRef.current = null;
    }
    _setAnnouncementMsg(msg);
    if (msg) {
      announcementTimerRef.current = setTimeout(() => {
        _setAnnouncementMsg('');
      }, 2500);
    }
  };

  // View Tab: COUNTER | ANALYTICS
  const [activeTab, setActiveTab] = useState('COUNTER');
  const [analyticsDateRange, setAnalyticsDateRange] = useState('TODAY'); // 'TODAY' | 'YESTERDAY' | 'WEEK' | 'MONTH'

  // Service Billing & Hisaab Modal State (Optional post-service accounting)
  const [billingModalOpen, setBillingModalOpen] = useState(false);
  const [billingDeskModalOpen, setBillingDeskModalOpen] = useState(false);
  const [billingPage, setBillingPage] = useState(1);
  const [selectedBillingTokens, setSelectedBillingTokens] = useState([]);
  const [batchBillingModalOpen, setBatchBillingModalOpen] = useState(false);
  const [batchPaymentMode, setBatchPaymentMode] = useState('CASH'); // 'CASH' | 'UPI' | 'PENDING'
  const [batchCustomAmount, setBatchCustomAmount] = useState('');
  const [batchBillNotes, setBatchBillNotes] = useState('');
  const [activeBillingCustomer, setActiveBillingCustomer] = useState(null);
  const [customBillCount, setCustomBillCount] = useState(1);
  const [selectedPartialMemberIds, setSelectedPartialMemberIds] = useState([]);
  const readyForBillingListRef = useRef([]);
  readyForBillingListRef.current = readyForBillingList;
  const billingModalOpenRef = useRef(false);
  billingModalOpenRef.current = billingModalOpen;
  const [billServices, setBillServices] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [customExtraService, setCustomExtraService] = useState('');
  const [customExtraAmount, setCustomExtraAmount] = useState('');
  const [extraSelectedServiceIds, setExtraSelectedServiceIds] = useState([]);
  const [billPaymentMode, setBillPaymentMode] = useState('CASH'); // 'CASH' | 'UPI' | 'PENDING' | 'PARTIAL'
  const [billPaidAmount, setBillPaidAmount] = useState('');
  const [billNotes, setBillNotes] = useState('');
  const [billingScope, setBillingScope] = useState('SINGLE'); // 'SINGLE' | 'PARTIAL' | 'GROUP'
  const [billingScopeDropdownOpen, setBillingScopeDropdownOpen] = useState(false);
  const [memberExtrasMap, setMemberExtrasMap] = useState({});
  const [activeBillingMemberUid, setActiveBillingMemberUid] = useState('');
  const [customSvcEdits, setCustomSvcEdits] = useState({});
  const [queueCustomAdd, setQueueCustomAdd] = useState({});

  // BRD FR-712: Customer Khata / Udhaar & Balance Ledger State
  const [khataList, setKhataList] = useState([]);
  const [khataSearch, setKhataSearch] = useState('');
  const [khataFilter, setKhataFilter] = useState('ALL'); // 'ALL' | 'DUE' | 'SETTLED'
  const [khataModalOpen, setKhataModalOpen] = useState(false);
  const [selectedKhataCustomer, setSelectedKhataCustomer] = useState(null);
  const [khataEntryType, setKhataEntryType] = useState('PAYMENT'); // 'PAYMENT' | 'CREDIT'
  const [khataEntryAmount, setKhataEntryAmount] = useState('');
  const [khataEntryMode, setKhataEntryMode] = useState('CASH'); // 'CASH' | 'UPI'
  const [khataEntryNotes, setKhataEntryNotes] = useState('');
  const [khataFeedbackMsg, setKhataFeedbackMsg] = useState('');
  const [statementCustomer, setStatementCustomer] = useState(null);
  const [statementModalOpen, setStatementModalOpen] = useState(false);
  const [newCustomerKhataModalOpen, setNewCustomerKhataModalOpen] = useState(false);
  const [newKhataName, setNewKhataName] = useState('');
  const [newKhataPhone, setNewKhataPhone] = useState('');
  const [newKhataInitialDue, setNewKhataInitialDue] = useState('');
  const [newKhataNotes, setNewKhataNotes] = useState('');

  // BRD FR-711: Staff Attendance & Multi-Operator Login with PIN State
  const [staffList, setStaffList] = useState([]);
  const [activeOperator, setActiveOperator] = useState(null);
  const [staffPinModalOpen, setStaffPinModalOpen] = useState(false);
  const [staffManageModalOpen, setStaffManageModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinTargetStaff, setPinTargetStaff] = useState(null);
  const [pinAction, setPinAction] = useState('SWITCH'); // 'SWITCH' | 'CLOCK_IN' | 'CLOCK_OUT' | 'BREAK' | 'OWNER_SETTINGS'
  const [pinError, setPinError] = useState('');
  const [profileAddressValid, setProfileAddressValid] = useState(true);
  const [profileAddressError, setProfileAddressError] = useState('');
  const [staffFeedbackMsg, setStaffFeedbackMsg] = useState('');
  const [ownerMasterPin, setOwnerMasterPin] = useState('9999');
  const [isOwnerUnlocked, setIsOwnerUnlocked] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [newStaffStationId, setNewStaffStationId] = useState('AUTO');
  const [currentLiveClock, setCurrentLiveClock] = useState('');

  // Persistent Real Records for Analytics & Customer Logs
  const [shopRecords, setShopRecords] = useState([]);
  const [customerTableSearch, setCustomerTableSearch] = useState('');
  const [rushChartType, setRushChartType] = useState('LINE'); // 'LINE' | 'BAR' | 'PIE'
  const [selectedRushHour, setSelectedRushHour] = useState(null);
  const [customerStatusFilter, setCustomerStatusFilter] = useState('ALL'); // ALL, COMPLETED, SERVING, WAITING, NO_SHOW

  // BRD FR-707: Quick Break / Pause Timer State
  const [breakModalOpen, setBreakModalOpen] = useState(false);
  const [breakType, setBreakType] = useState('CUSTOM'); // 'TEA' | 'LUNCH' | 'EXTENDED' | 'CUSTOM' | 'INDEFINITE'
  const [breakTotalSeconds, setBreakTotalSeconds] = useState(0);
  const [breakRemainingSeconds, setBreakRemainingSeconds] = useState(0);
  const [breakReason, setBreakReason] = useState('');
  const [customBreakMinutes, setCustomBreakMinutes] = useState(15);
  const [breakResumeTimeDisplay, setBreakResumeTimeDisplay] = useState('');

  // BRD FR-314: Daily Token Cap Limit State
  const [capModalOpen, setCapModalOpen] = useState(false);
  const [isCapEnabled, setIsCapEnabled] = useState(true);
  const [dailyTokenCap, setDailyTokenCap] = useState(50); // Default 50 tokens
  const [tempCapInput, setTempCapInput] = useState(50);

  // BRD FR-602: Shop Profile & Operating Hours Editor State
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editShopName, setEditShopName] = useState('');
  const [editOwnerName, setEditOwnerName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editZone, setEditZone] = useState('');
  const [editState, setEditState] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editPincode, setEditPincode] = useState('');
  const [editLocality, setEditLocality] = useState('');
  const [editLat, setEditLat] = useState(null);
  const [editLng, setEditLng] = useState(null);
  const [editAddress, setEditAddress] = useState('');
  const [editOpenTime, setEditOpenTime] = useState('09:30 AM');
  const [editCloseTime, setEditCloseTime] = useState('08:30 PM');
  const [editWeeklyOff, setEditWeeklyOff] = useState('None');
  const [editLunchBreak, setEditLunchBreak] = useState('');
  const [editAvgWaitMin, setEditAvgWaitMin] = useState(12);
  const [editTokenPrefix, setEditTokenPrefix] = useState('AK');
  const [editEnableWhatsapp, setEditEnableWhatsapp] = useState(true);
  const [profileSavedFeedback, setProfileSavedFeedback] = useState(false);

  // BRD FR-708: Day-End Queue Close & Reset State
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [unservedResolution, setUnservedResolution] = useState('EXPIRE'); // 'EXPIRE' | 'NO_SHOW'
  const [lastDayCloseTimestamp, setLastDayCloseTimestamp] = useState(null);

  // BRD FR-1105: Customer Reviews & Ratings Console State
  const [reviewsList, setReviewsList] = useState([]);
  const [reviewFilterRating, setReviewFilterRating] = useState('ALL'); // 'ALL' | 5 | 4 | 3 | 'LOW' | 'AWAITING_REPLY'
  const [reviewSearchQuery, setReviewSearchQuery] = useState('');
  const [replyModalOpen, setReplyModalOpen] = useState(false);
  const [replyingToReview, setReplyingToReview] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [flagModalOpen, setFlagModalOpen] = useState(false);
  const [flaggingReview, setFlaggingReview] = useState(null);
  const [flagReason, setFlagReason] = useState('Not a real customer visit');

  // Customer Click Review & Feedback Drawer State
  const [customerReviewModalOpen, setCustomerReviewModalOpen] = useState(false);
  const [selectedCustomerForReview, setSelectedCustomerForReview] = useState(null);
  const [customerReviewReplyText, setCustomerReviewReplyText] = useState('');
  const [customerReviewReplySubmitting, setCustomerReviewReplySubmitting] = useState(false);

  // BRD FR-708 / FR-405: Emergency Flash Queue Broadcast Alert State
  const [broadcastModalOpen, setBroadcastModalOpen] = useState(false);
  const [activeBroadcast, setActiveBroadcast] = useState(null);
  const [broadcastReason, setBroadcastReason] = useState('Power Outage / Generator Delay');
  const [broadcastMessage, setBroadcastMessage] = useState('Market power cut in progress. Generator running, queue moving with ~15 min delay.');
  const [broadcastSeverity, setBroadcastSeverity] = useState('WARNING'); // 'WARNING' | 'CRITICAL' | 'INFO'
  const [broadcastDelayMinutes, setBroadcastDelayMinutes] = useState(15);

  // BRD FR-604 / FR-1201: Universal Service Menu & Rate Card State
  const [servicesModalOpen, setServicesModalOpen] = useState(false);
  const [shopServicesList, setShopServicesList] = useState([]);
  const [newServiceName, setNewServiceName] = useState('');
  const [newServicePrice, setNewServicePrice] = useState('');
  const [newServiceDuration, setNewServiceDuration] = useState('15');
  const [serviceFeedbackMsg, setServiceFeedbackMsg] = useState('');

  // Shop Photos & Work Showcase State
  const [photosModalOpen, setPhotosModalOpen] = useState(false);
  const [selectedChairDetailId, setSelectedChairDetailId] = useState(null);
  const [chairDetailPage, setChairDetailPage] = useState(1);
  const [analyticsPage, setAnalyticsPage] = useState(1);
  const [servicesPage, setServicesPage] = useState(1);
  const [merchantReviewsPage, setMerchantReviewsPage] = useState(1);
  const [shopPhotosList, setShopPhotosList] = useState([]);
  const [photoFeedbackMsg, setPhotoFeedbackMsg] = useState('');
  const [photoUploading, setPhotoUploading] = useState(false);
  const shopPhotosListRef = useRef([]);
  shopPhotosListRef.current = shopPhotosList;

  // BRD FR-704 / FR-402: 1-Tap Customer WhatsApp Call & Turn Reminder State
  const [whatsappSentMap, setWhatsappSentMap] = useState({});
  const [whatsappModalOpen, setWhatsappModalOpen] = useState(false);
  const [whatsappTargetCustomer, setWhatsappTargetCustomer] = useState(null);
  const [whatsappMessagePreset, setWhatsappMessagePreset] = useState('CALLING_SOON');
  const [whatsappCustomText, setWhatsappCustomText] = useState('');

  // BRD FR-709: Multi-Counter / Multi-Station State
  const [stationsList, setStationsList] = useState([]);
  const lastStationEditRef = useRef(0);
  const editingStationInputRef = useRef(false);
  const [stationModalOpen, setStationModalOpen] = useState(false);
  const [newStationName, setNewStationName] = useState('');
  const [newStationStaff, setNewStationStaff] = useState('');
  const [newStationRole, setNewStationRole] = useState('');
  const [stationFeedbackMsg, setStationFeedbackMsg] = useState('');
  const [billingStationId, setBillingStationId] = useState(null);
  const [chairSaveToast, setChairSaveToast] = useState('');
  const [savedChairMap, setSavedChairMap] = useState({});
  const [stationStatsTargetId, setStationStatsTargetId] = useState(null);
  const [stationStatsRange, setStationStatsRange] = useState('TODAY'); // TODAY | YESTERDAY | 7D | 30D
  const [stationStatsSearch, setStationStatsSearch] = useState('');

  // Industry Archetypes for Multi-Counter Stations (BRD FR-709)
  const CATEGORY_DEFAULT_STATIONS = {
    SALON: [
      { id: 'st-1', name: 'Chair 1', staffName: '', role: 'Hair & Styling', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 },
      { id: 'st-2', name: 'Chair 2', staffName: '', role: 'Beard & Shave', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 },
      { id: 'st-3', name: 'Chair 3', staffName: '', role: 'Facial & Spa', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 }
    ],
    CLINIC: [
      { id: 'st-1', name: 'Chamber 1', staffName: '', role: 'General Consultation', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 },
      { id: 'st-2', name: 'Procedure Room', staffName: '', role: 'Dressing & Injection', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 },
      { id: 'st-3', name: 'Dental Chair', staffName: '', role: 'Dental Scaling & Care', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 }
    ],
    PHARMACY: [
      { id: 'st-1', name: 'Counter 1', staffName: '', role: 'Prescription Medicines', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 },
      { id: 'st-2', name: 'Counter 2', staffName: '', role: 'Express OTC & Billing', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 }
    ],
    DIAGNOSTIC: [
      { id: 'st-1', name: 'Phlebotomy Chair 1', staffName: '', role: 'Blood Sample Draw', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 },
      { id: 'st-2', name: 'Collection Room 2', staffName: '', role: 'Urine & Report Delivery', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 }
    ],
    FOOD: [
      { id: 'st-1', name: 'Counter 1', staffName: '', role: 'Table Seating & Order', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 },
      { id: 'st-2', name: 'Counter 2', staffName: '', role: 'Takeaway Delivery', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 }
    ],
    AUTO: [
      { id: 'st-1', name: 'Bay 1', staffName: '', role: 'Engine & Oil Servicing', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 },
      { id: 'st-2', name: 'Bay 2', staffName: '', role: 'Brakes, Chain & Wash', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 }
    ],
    RETAIL: [
      { id: 'st-1', name: 'Billing Desk 1', staffName: '', role: 'Main Checkout', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 },
      { id: 'st-2', name: 'Express Desk 2', staffName: '', role: 'Quick Items (<5 items)', active: true, currentToken: null, timerSeconds: 0, totalServedToday: 0 }
    ]
  };

  const getStationsStorageKey = (shop) => `ak_shop_stations_${(shop?.slug || 'shop').toLowerCase()}`;

  const loadShopStations = (shop) => {
    if (!shop || typeof window === 'undefined') return [];
    const key = getStationsStorageKey(shop);
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const sanitized = parsed.map(s => {
            const cleanName = typeof s.name === 'string' ? s.name.replace(/#(\d+)/g, '$1') : s.name;
            return { ...s, name: cleanName };
          });
          return sanitized;
        }
      }
    } catch (e) { }

    const catKey = detectCategoryKey(shop);
    const defaults = CATEGORY_DEFAULT_STATIONS[catKey] || CATEGORY_DEFAULT_STATIONS.SALON;
    try {
      localStorage.setItem(key, JSON.stringify(defaults));
    } catch (e) { }
    return defaults;
  };

  // BRD FR-712: Khata / Udhaar Storage Key & Loader
  const getKhataStorageKey = (shop) => `ak_shop_khata_${(shop?.slug || 'shop').toLowerCase()}`;

  const loadShopKhata = (shop) => {
    if (!shop || typeof window === 'undefined') return [];
    const key = getKhataStorageKey(shop);
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Clean any customerName that had entire services concatenated in parentheses
          return parsed.map(c => {
            let cName = c.customerName || '';
            if (cName.includes('(')) {
              const m = cName.match(/^(.*?)\s*\(.*\)$/);
              if (m && m[1].trim()) {
                return { ...c, customerName: m[1].trim() };
              }
            }
            return c;
          });
        }
      }
    } catch (e) { }
    return [];
  };

  // Ready for Cashier Billing Queue Storage Key & Loader
  const getBillingQueueStorageKey = (shop) => `ak_shop_billing_queue_${(shop?.slug || 'shop').toLowerCase()}`;

  const loadShopBillingQueue = (shop) => {
    if (!shop || typeof window === 'undefined') return [];
    const key = getBillingQueueStorageKey(shop);
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) { }
    return [];
  };

  // Persistent Shop Completed Tokens Storage (so billed/completed tokens are never revived on refresh)
  const getShopCompletedStorageKey = (shop) => `ak_shop_completed_${(shop?.slug || 'shop').toLowerCase()}`;

  const loadShopCompleted = (shop) => {
    if (!shop || typeof window === 'undefined') return [];
    const key = getShopCompletedStorageKey(shop);
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) { }
    return [];
  };

  const saveShopCompleted = (shop, list) => {
    if (!shop || typeof window === 'undefined') return;
    const key = getShopCompletedStorageKey(shop);
    try {
      localStorage.setItem(key, JSON.stringify(list || []));
      window.dispatchEvent(new Event('storage'));
    } catch (e) { }
  };

  // Helper to fetch live real-time formatted in Indian Standard 12-hour AM/PM
  const getNowTimeStr = () => {
    return new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  };

  // BRD FR-711: Staff Attendance & Multi-Operator Storage Keys
  const CATEGORY_DEFAULT_STAFF = {
    SALON: [],
    CLINIC: [],
    PHARMACY: [],
    DIAGNOSTIC: [],
    FOOD: [],
    AUTO: [],
    RETAIL: []
  };

  const getStaffStorageKey = (shop) => `ak_shop_staff_${(shop?.slug || 'shop').toLowerCase()}`;
  const getOwnerPinStorageKey = (shop) => `ak_shop_owner_pin_${(shop?.slug || 'shop').toLowerCase()}`;

  const loadShopStaff = (shop) => {
    if (!shop || typeof window === 'undefined') return [];
    const key = getStaffStorageKey(shop);
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch (e) { }
    return [];
  };

  const loadOwnerPin = (shop) => {
    if (!shop || typeof window === 'undefined') return '9999';
    const key = getOwnerPinStorageKey(shop);
    try {
      const saved = localStorage.getItem(key);
      if (saved && saved.trim()) return saved.trim();
    } catch (e) { }
    return '9999';
  };

  // Universal Industry Category Default Catalogs (BRD FR-604 / FR-1201)
  const CATEGORY_DEFAULT_SERVICES = {
    PHARMACY: [
      { id: 'srv-rx', name: 'Prescription Medicines Dispensing', price: 350, duration: 8, active: true },
      { id: 'srv-otc', name: 'OTC Medicines & First Aid Kit', price: 120, duration: 5, active: true },
      { id: 'srv-baby', name: 'Baby Care & Diapers Pack', price: 450, duration: 6, active: true },
      { id: 'srv-supp', name: 'Health Supplements & Multivitamins', price: 600, duration: 8, active: true },
      { id: 'srv-surg', name: 'Surgical Disposables & Syringes', price: 180, duration: 5, active: true },
      { id: 'srv-diag', name: 'Blood Pressure & Sugar Strip Test', price: 80, duration: 5, active: true }
    ],
    CLINIC: [
      { id: 'srv-opd', name: 'General Physician OPD Consultation', price: 500, duration: 15, active: true },
      { id: 'srv-dent-chk', name: 'Dental Checkup & Scaling', price: 400, duration: 20, active: true },
      { id: 'srv-follow', name: 'Routine Follow-up Visit', price: 200, duration: 10, active: true },
      { id: 'srv-cavity', name: 'Cavity Filling & Tooth Care', price: 800, duration: 30, active: true },
      { id: 'srv-wound', name: 'Wound Dressing & Injection', price: 150, duration: 10, active: true },
      { id: 'srv-vacc', name: 'Child Immunization & Wellness', price: 300, duration: 15, active: true }
    ],
    DIAGNOSTIC: [
      { id: 'srv-cbc', name: 'Complete Blood Count (CBC)', price: 350, duration: 10, active: true },
      { id: 'srv-sugar', name: 'Fasting Sugar & HbA1c Panel', price: 400, duration: 10, active: true },
      { id: 'srv-thyroid', name: 'Thyroid Profile (T3, T4, TSH)', price: 550, duration: 12, active: true },
      { id: 'srv-lft', name: 'Lipid & Liver Function Test (LFT)', price: 750, duration: 15, active: true },
      { id: 'srv-urine', name: 'Urine Routine & Microscopic', price: 150, duration: 8, active: true },
      { id: 'srv-report', name: 'Report Collection & Doctor Brief', price: 0, duration: 5, active: true }
    ],
    SALON: [
      { id: 'srv-haircut', name: 'Haircut & Styling', price: 150, duration: 20, active: true },
      { id: 'srv-beard', name: 'Beard Trim & Clean Shave', price: 100, duration: 15, active: true },
      { id: 'srv-detan', name: 'De-Tan Skin Glow & Cleanup', price: 350, duration: 25, active: true },
      { id: 'srv-spa', name: 'Anti-Dandruff / Hair Spa', price: 450, duration: 30, active: true },
      { id: 'srv-massage', name: 'Head & Shoulder Oil Massage', price: 200, duration: 15, active: true },
      { id: 'srv-facial', name: 'Herbal Glow Facial', price: 600, duration: 40, active: true }
    ],
    FOOD: [
      { id: 'srv-table', name: 'Dine-in Table Booking', price: 0, duration: 35, active: true },
      { id: 'srv-takeaway', name: 'Takeaway Food & Parcel', price: 250, duration: 15, active: true },
      { id: 'srv-thali', name: 'Executive Special Lunch Thali', price: 220, duration: 20, active: true },
      { id: 'srv-chaat', name: 'Evening Snacks & Hot Chaat', price: 120, duration: 12, active: true },
      { id: 'srv-sweets', name: 'Fresh Sweets Box (1kg/500g)', price: 380, duration: 10, active: true }
    ],
    AUTO: [
      { id: 'srv-oil', name: 'Engine Oil Change & Filter', price: 350, duration: 20, active: true },
      { id: 'srv-service', name: 'Periodic Bike Maintenance & Wash', price: 650, duration: 45, active: true },
      { id: 'srv-brake', name: 'Disc Brake & Chain Tune-up', price: 200, duration: 20, active: true },
      { id: 'srv-tyre', name: 'Tubeless Puncture & Nitrogen Check', price: 80, duration: 10, active: true },
      { id: 'srv-battery', name: 'Battery Health & Electrical Diagnosis', price: 150, duration: 15, active: true }
    ],
    RETAIL: [
      { id: 'srv-ration', name: 'Monthly Ration Packing List', price: 1500, duration: 25, active: true },
      { id: 'srv-express', name: 'Quick Grocery Checkout Pass', price: 150, duration: 10, active: true },
      { id: 'srv-dairy', name: 'Daily Fresh Dairy & Bread Pack', price: 100, duration: 5, active: true },
      { id: 'srv-print', name: 'Document Printing & Photocopy', price: 50, duration: 5, active: true }
    ]
  };

  const detectCategoryKey = (shop) => {
    const cat = ((shop?.categoryName || '') + ' ' + (shop?.name || '') + ' ' + (shop?.slug || '')).toLowerCase();
    if (cat.includes('pharmacy') || cat.includes('medical') || cat.includes('chemist') || cat.includes('medicine')) return 'PHARMACY';
    if (cat.includes('clinic') || cat.includes('doctor') || cat.includes('dental') || cat.includes('dentist') || cat.includes('hospital')) return 'CLINIC';
    if (cat.includes('diagnostic') || cat.includes('pathology') || cat.includes('lab') || cat.includes('blood') || cat.includes('scan')) return 'DIAGNOSTIC';
    if (cat.includes('salon') || cat.includes('barber') || cat.includes('parlour') || cat.includes('spa') || cat.includes('grooming')) return 'SALON';
    if (cat.includes('food') || cat.includes('restaurant') || cat.includes('cafe') || cat.includes('chaat') || cat.includes('sweets') || cat.includes('snack')) return 'FOOD';
    if (cat.includes('auto') || cat.includes('bike') || cat.includes('garage') || cat.includes('puncture') || cat.includes('motor')) return 'AUTO';
    return 'RETAIL';
  };

  const getServicesStorageKey = (shop) => `ak_shop_services_${(shop?.slug || 'shop').toLowerCase()}`;

  const loadShopServices = (shop) => {
    if (!shop || typeof window === 'undefined') return [];
    const key = getServicesStorageKey(shop);
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) { }

    const catKey = detectCategoryKey(shop);
    const defaults = CATEGORY_DEFAULT_SERVICES[catKey] || CATEGORY_DEFAULT_SERVICES.SALON;
    try {
      localStorage.setItem(key, JSON.stringify(defaults));
    } catch (e) { }
    return defaults;
  };

  const getPhotosStorageKey = (shop) => `ak_shop_photos_${(shop?.slug || 'shop').toLowerCase()}`;

  const loadShopPhotos = (shop) => {
    if (!shop || typeof window === 'undefined') return [];
    try {
      const key = getPhotosStorageKey(shop);
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const realPhotos = parsed.filter(p => p && p.id !== 'def-1' && p.id !== 'def-2');
          if (realPhotos.length !== parsed.length) {
            localStorage.setItem(key, JSON.stringify(realPhotos));
          }
          return realPhotos;
        }
      }
    } catch (e) { }
    return [];
  };

  const persistPhotosState = async (next) => {
    let storageSaved = false;
    let apiSaved = true;
    if (activeShop) {
      try {
        localStorage.setItem(getPhotosStorageKey(activeShop), JSON.stringify(next));
        window.dispatchEvent(new Event('storage'));
        storageSaved = true;
      } catch (err) {
        storageSaved = false;
      }
      if (activeShop.id && String(activeShop.id).includes('-')) {
        try {
          await shopApi.updatePhotos(activeShop.id, next);
          apiSaved = true;
        } catch (err) {
          apiSaved = false;
        }
      }
    }
    return { storageSaved, apiSaved };
  };

  const showPhotoToast = (msg, ms = 4000) => {
    setPhotoFeedbackMsg(msg);
    setTimeout(() => setPhotoFeedbackMsg(prev => (prev === msg ? '' : prev)), ms);
  };

  const handlePhotosUpdated = async (next, meta = {}) => {
    setPhotoUploading(true);
    try {
      shopPhotosListRef.current = next;
      setShopPhotosList(next);
      const { apiSaved } = await persistPhotosState(next);
      if (!apiSaved) {
        showPhotoToast('⚠️ Photo updated in preview, but server sync failed. Please try again.', 5000);
        return;
      }
      if (meta.action === 'PROFILE_UPDATED') {
        showPhotoToast('✅ Shop Profile Photo updated!');
      } else if (meta.action === 'WORK_ADDED') {
        showPhotoToast(`✅ ${meta.addedCount || 1} Work Photo(s) uploaded successfully!`);
      } else if (meta.action === 'REMOVED') {
        showPhotoToast('🗑️ Photo removed.', 3000);
      }
    } finally {
      setPhotoUploading(false);
    }
  };

  const getStorageKey = (shop) => `ak_merchant_history_${(shop?.slug || 'shop').toLowerCase()}`;

  const loadShopRecords = (shop) => {
    if (!shop || typeof window === 'undefined') return [];
    try {
      const key = getStorageKey(shop);
      const savedStr = localStorage.getItem(key);
      if (savedStr) {
        const parsed = JSON.parse(savedStr);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) { }
    return [];
  };

  const getReviewsStorageKey = (shop) => `ak_merchant_reviews_${(shop?.slug || 'shop').toLowerCase()}`;

  const loadShopReviews = (shop) => {
    if (!shop || typeof window === 'undefined') return [];
    try {
      const slug = (shop?.slug || 'shop').toLowerCase();
      const key = getReviewsStorageKey(shop);
      const saved = localStorage.getItem(key);
      const list = saved ? JSON.parse(saved) : [];

      // Also read any reviews from customer history on this machine
      const customerHist = localStorage.getItem('ak_customer_history');
      if (customerHist) {
        const histParsed = JSON.parse(customerHist);
        if (Array.isArray(histParsed)) {
          histParsed.forEach(h => {
            const hSlug = (h.shopSlug || (h.shopName || '').toLowerCase().replace(/[^a-z0-9]+/g, '-')).toLowerCase();
            if (h.reviewed && (hSlug === slug || (shop.id && h.shopId === shop.id))) {
              if (!list.some(r => String(r.tokenId) === String(h.id) || String(r.id) === String(h.id))) {
                list.push({
                  id: `cust-rev-${h.id}`,
                  tokenId: h.id,
                  customerName: h.customerName || 'Verified Customer',
                  tokenNumber: h.displayToken || `#${h.tokenNumber || '1'}`,
                  customerPhone: h.customerPhone || 'Verified',
                  rating: Number(h.reviewStars) || 0,
                  comment: h.reviewText || 'Service completed smoothly.',
                  tags: (h.reviewTags || []).map(t => {
                    if (t === 'ON_TIME') return '⏱️ On-Time Turn';
                    if (t === 'BEHAVIOUR') return '🤝 Polite Staff';
                    if (t === 'FAIR_WAIT') return '✨ Fair Queue Wait';
                    return t;
                  }),
                  date: h.reviewedAt ? new Date(h.reviewedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Recently',
                  verifiedVisit: true,
                  merchantReply: null,
                  replyDate: null,
                  flagged: false
                });
              }
            }
          });
        }
      }

      return Array.isArray(list) ? list : [];
    } catch (e) { }
    return [];
  };

  const fetchShopReviewsFromCloud = async (shop) => {
    if (!shop) return;
    try {
      let cloudReviews = [];
      if (shop.id) {
        const res = await reviewApi.getShopReviews(shop.id);
        if (res?.data?.data?.reviews && Array.isArray(res.data.data.reviews)) {
          cloudReviews = res.data.data.reviews.map(r => ({
            id: r.id,
            tokenId: r.tokenId,
            customerName: r.customerName || 'Verified Customer',
            tokenNumber: r.displayToken || 'Token',
            rating: Number(r.stars) || 0,
            comment: r.text || 'Service completed smoothly.',
            tags: (r.tags || []).map(t => {
              if (typeof t === 'string') {
                if (t === 'ON_TIME') return '⏱️ On-Time Turn';
                if (t === 'BEHAVIOUR') return '🤝 Polite Staff';
                if (t === 'FAIR_WAIT') return '✨ Fair Queue Wait';
              }
              return t?.label || t;
            }),
            date: r.createdAt ? new Date(r.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Recently',
            verifiedVisit: Boolean(r.verifiedToken ?? true),
            merchantReply: r.reply || null,
            replyDate: r.replyAt ? new Date(r.replyAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null,
            flagged: Boolean(r.abuseReported)
          }));
        }
      }

      const localReviews = loadShopReviews(shop);

      const map = new Map();
      cloudReviews.forEach(r => map.set(String(r.id || r.tokenId), r));
      localReviews.forEach(r => {
        const key = String(r.id || r.tokenId);
        if (!map.has(key)) {
          map.set(key, r);
        } else {
          const existing = map.get(key);
          if (r.merchantReply && !existing.merchantReply) {
            map.set(key, { ...existing, merchantReply: r.merchantReply, replyDate: r.replyDate });
          }
        }
      });

      const merged = Array.from(map.values());
      setReviewsList(merged);
      if (typeof window !== 'undefined') {
        localStorage.setItem(getReviewsStorageKey(shop), JSON.stringify(merged));
      }
    } catch (e) {
      console.warn("fetchShopReviewsFromCloud fallback:", e?.message);
    }
  };

  const findCustomerReview = (customer) => {
    if (!customer || !reviewsList || reviewsList.length === 0) return null;
    const cleanCustToken = String(customer.tokenNumber || customer.displayToken || '').replace(/\D/g, '');
    const cleanCustPhone = (customer.customerPhone || '').replace(/\D/g, '').slice(-10);
    const custId = customer.id ? String(customer.id) : null;
    const custName = (customer.customerName || '').toLowerCase().trim();

    return reviewsList.find(r => {
      if (custId && r.tokenId && String(r.tokenId) === custId) return true;
      if (r.id && custId && String(r.id) === custId) return true;
      const cleanRToken = String(r.tokenNumber || '').replace(/\D/g, '');
      if (cleanCustToken && cleanRToken && cleanCustToken === cleanRToken) return true;
      if (cleanCustPhone && r.customerPhone) {
        const cleanRPhone = String(r.customerPhone).replace(/\D/g, '').slice(-10);
        if (cleanCustPhone === cleanRPhone) return true;
      }
      if (custName && custName !== 'customer' && (r.customerName || '').toLowerCase().trim() === custName) {
        return true;
      }
      return false;
    }) || null;
  };

  const getBroadcastStorageKey = (shop) => `ak_shop_broadcast_${(shop?.slug || 'shop').toLowerCase()}`;

  const loadShopBroadcast = (shop) => {
    if (!shop || typeof window === 'undefined') return null;
    try {
      const key = getBroadcastStorageKey(shop);
      const saved = localStorage.getItem(key);
      if (saved) {
        const obj = JSON.parse(saved);
        if (obj && obj.active) {
          if (!obj.expiresAt || new Date(obj.expiresAt).getTime() > Date.now()) {
            return obj;
          } else {
            localStorage.removeItem(key);
          }
        }
      }
      return null;
    } catch (e) {
      return null;
    }
  };

  const updateRecordInHistory = (shop, updatedRecord) => {
    if (!shop || !updatedRecord) return;
    setShopRecords(prev => {
      const idx = prev.findIndex(r => r.id === updatedRecord.id || (r.tokenNumber && r.tokenNumber === updatedRecord.tokenNumber && r.date === updatedRecord.date));
      let nextRecords;
      if (idx >= 0) {
        nextRecords = [...prev];
        nextRecords[idx] = { ...nextRecords[idx], ...updatedRecord };
      } else {
        nextRecords = [updatedRecord, ...prev];
      }
      try {
        localStorage.setItem(getStorageKey(shop), JSON.stringify(nextRecords));
      } catch (e) { }
      return nextRecords;
    });
  };

  const addRecordsToHistory = (shop, newRecords) => {
    if (!shop || !Array.isArray(newRecords) || newRecords.length === 0) return;
    setShopRecords(prev => {
      const nextRecords = [...newRecords, ...prev];
      try {
        localStorage.setItem(getStorageKey(shop), JSON.stringify(nextRecords));
      } catch (e) { }
      return nextRecords;
    });
  };

  const getFilteredRecords = () => {
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000);
    const yesterdayStr = yesterday.toISOString().slice(0, 10);
    const sevenDaysAgo = Date.now() - 7 * 86400000;
    const thirtyDaysAgo = Date.now() - 30 * 86400000;

    let list = shopRecords.filter(t => {
      const tDate = t.date || (t.createdAt ? t.createdAt.slice(0, 10) : todayStr);
      const tTime = t.createdAt ? Date.parse(t.createdAt) : Date.now();

      if (analyticsDateRange === 'TODAY') {
        return tDate === todayStr;
      }
      if (analyticsDateRange === 'YESTERDAY') {
        return tDate === yesterdayStr;
      }
      if (analyticsDateRange === 'WEEK') {
        return tTime >= sevenDaysAgo;
      }
      if (analyticsDateRange === 'MONTH') {
        return tTime >= thirtyDaysAgo;
      }
      return true;
    });

    // For TODAY, merge live serving & waiting tokens so they are visible in real-time
    if (analyticsDateRange === 'TODAY') {
      const liveTokens = [];
      if (servingToken && !list.some(r => r.tokenNumber === servingToken.tokenNumber)) {
        liveTokens.push({
          id: servingToken.id || `live-${servingToken.tokenNumber}`,
          tokenNumber: servingToken.tokenNumber,
          customerName: servingToken.customerName,
          customerPhone: servingToken.customerPhone || 'Online',
          groupSize: servingToken.groupSize || 1,
          service: servingToken.service || 'General Service',
          status: 'SERVING',
          createdAt: new Date().toISOString(),
          date: todayStr,
          hour: new Date().getHours(),
          waitMin: 0,
          durationMin: Math.max(1, Math.floor(counterSeconds / 60))
        });
      }
      waitingQueue.forEach(w => {
        if (!list.some(r => r.tokenNumber === w.tokenNumber)) {
          liveTokens.push({
            id: w.id || `live-${w.tokenNumber}`,
            tokenNumber: w.tokenNumber,
            customerName: w.customerName,
            customerPhone: w.customerPhone || 'Online',
            groupSize: w.groupSize || 1,
            service: w.service || 'General Service',
            status: 'WAITING',
            createdAt: new Date().toISOString(),
            date: todayStr,
            hour: new Date().getHours(),
            waitMin: w.estWaitMin || 10,
            durationMin: 0
          });
        }
      });
      list = [...liveTokens, ...list];
    }

    return list;
  };

  // Export Daily CSV report with Billing & Hisaab (BRD FR-1203)
  const handleDownloadCsv = () => {
    const recordsToExport = getFilteredRecords();
    const rows = [
      ['Token Number', 'Customer Name', 'Phone', 'Party Size', 'Services Availed', 'Bill Amount (INR)', 'Payment Mode', 'Status', 'Date', 'Time', 'Duration (min)'],
      ...recordsToExport.map(t => [
        t.tokenNumber,
        `"${(t.customerName || 'Customer').replace(/"/g, '""')}"`,
        t.customerPhone || 'Offline',
        t.groupSize || 1,
        `"${(t.serviceBreakdown || t.service || 'General Service').replace(/"/g, '""')}"`,
        t.amount !== undefined ? t.amount : 0,
        `"${t.paymentMode || '-'}"`,
        t.status || 'COMPLETED',
        t.date || (t.createdAt ? t.createdAt.slice(0, 10) : 'Today'),
        t.completedAt || (t.createdAt ? new Date(t.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Today'),
        t.durationMin || (t.duration ? parseInt(t.duration) : 0)
      ])
    ];

    const csvText = rows.map(e => e.join(',')).join('\n');
    const fileName = `${activeShop?.slug || 'shop'}-${analyticsDateRange.toLowerCase()}-report-${new Date().toISOString().slice(0, 10)}.csv`;
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const file = new File([blob], fileName, { type: 'text/csv' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator.share({
            title: `${activeShop?.name || 'SkipQ'} Report`,
            files: [file]
          }).catch(() => { });
        }
      } catch (e) { }
    }

    setAnnouncementMsg(`📥 Downloaded ${recordsToExport.length} customer records.`);
    setTimeout(() => setAnnouncementMsg(''), 4000);
  };

  // Logout from merchant account -> returns 100% to GUEST state
  const handleMerchantLogout = () => {
    if (confirm('Are you sure you want to log out from this shop? You can log back in anytime using your registered mobile number.')) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('ak_active_merchant_shop');
        localStorage.removeItem('ak_role');
        localStorage.removeItem('ak_phone');
        localStorage.removeItem('ak_token');
        localStorage.removeItem('ak_customer_name');
        localStorage.removeItem('ak_customer_age');
        window.dispatchEvent(new Event('storage'));
        window.location.href = '/';
      }
    }
  };

  // Tracks last known token count to detect newly arrived tokens and ring audio chime
  const lastKnownTokenCountRef = useRef(-1);
  const servingTokenRef = useRef(null);
  const completedListRef = useRef([]);
  const absentListRef = useRef([]);
  const stationsListRef = useRef([]);

  useEffect(() => {
    servingTokenRef.current = servingToken;
  }, [servingToken]);

  useEffect(() => {
    completedListRef.current = completedList;
  }, [completedList]);

  useEffect(() => {
    absentListRef.current = absentList;
  }, [absentList]);

  useEffect(() => {
    stationsListRef.current = stationsList;
  }, [stationsList]);

  // Live real-time digital clock (ticking every second)
  useEffect(() => {
    const updateLiveClock = () => {
      const now = new Date();
      setCurrentLiveClock(now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }));
    };
    updateLiveClock();
    const clockTimer = setInterval(updateLiveClock, 1000);
    return () => clearInterval(clockTimer);
  }, []);

  // Auto-dismiss all announcement / notification toasts after exactly 2.5 seconds
  useEffect(() => {
    if (!announcementMsg) return;
    const hideTimer = setTimeout(() => setAnnouncementMsg(''), 2500);
    return () => clearTimeout(hideTimer);
  }, [announcementMsg]);

  // Token matching helper for consistent comparison across UUIDs and numbers
  const isTokenMatch = (a, b) => {
    if (!a || !b) return false;
    if (a.id && b.id && String(a.id) === String(b.id)) return true;
    const ca = String(a.displayToken || a.tokenNumber || '').replace(/\D/g, '');
    const cb = String(b.displayToken || b.tokenNumber || '').replace(/\D/g, '');
    if (ca && cb) {
      if (ca === cb) return true;
      const na = parseInt(ca, 10);
      const nb = parseInt(cb, 10);
      if (!isNaN(na) && !isNaN(nb) && na === nb) return true;
    }
    return false;
  };

  // Helper to check if a customer token is actively seated / serving at any station / chair
  const isCustomerSeatedAtStation = (token, stations = stationsList) => {
    if (!token || !stations || !Array.isArray(stations)) return false;
    const cleanT = String(token.displayToken || token.tokenNumber || '').replace(/\D/g, '');
    return stations.some(st => {
      if (!st.active || !st.currentToken) return false;
      if (token.id && st.currentToken.id && String(token.id) === String(st.currentToken.id)) return true;
      const cleanSt = String(st.currentToken.displayToken || st.currentToken.tokenNumber || '').replace(/\D/g, '');
      return cleanT && cleanSt && cleanT === cleanSt;
    });
  };

  // Persistent check helper to ensure completed/billed tokens are NEVER revived or displayed on desk
  const isCompletedToken = (t) => {
    if (!t) return false;
    if (t.status === 'COMPLETED') return true;
    if (t.status === 'WAITING') return false;
    if (completedListRef.current && completedListRef.current.some(c => isTokenMatch(c, t))) return true;
    if (completedList && completedList.some(c => isTokenMatch(c, t))) return true;
    if (activeShop && loadShopCompleted(activeShop).some(c => isTokenMatch(c, t))) return true;
    try {
      const hStr = typeof window !== 'undefined' ? localStorage.getItem('ak_customer_history') : null;
      if (hStr) {
        const hist = JSON.parse(hStr);
        if (Array.isArray(hist) && hist.some(h => isTokenMatch(h, t) && (h.status === 'COMPLETED' || h.completedAt))) return true;
      }
    } catch (e) { }
    return false;
  };

  // Format token number cleanly without '#' prefix
  const formatTokenNum = (num) => {
    if (num === null || num === undefined) return '-';
    const clean = String(num).replace(/^#+/, '').trim();
    if (!clean) return '-';
    return /^\d+$/.test(clean) ? clean.padStart(2, '0') : clean;
  };

  // Sync real customer tokens booked for this specific shop from Cloud Backend & Local Fallback
  const syncCustomerQueueForShop = async (shop) => {
    if (!shop || typeof window === 'undefined') return;

    let backendTokens = [];
    if (shop.id) {
      try {
        const res = await queueApi.getShopTokens(shop.id);
        if (res?.data?.data && Array.isArray(res.data.data)) {
          backendTokens = res.data.data;
        }
      } catch (e) {
        // Fallback gracefully if network glitch
      }
    }

    try {
      const allTokensStr = localStorage.getItem('ak_customer_tokens');
      const allTokens = allTokensStr ? JSON.parse(allTokensStr) : [];

      const sSlug = (shop.slug || '').toLowerCase();
      const sName = (shop.name || '').toLowerCase();

      // Find local tokens strictly for this shop (by slug or shopId, never by generic shop name)
      const shopLocalTokens = allTokens.filter(t => {
        const tSlug = (t.shopSlug || '').toLowerCase();
        const matchesId = shop.id && t.shopId && String(t.shopId) === String(shop.id);
        return Boolean(matchesId || (tSlug && sSlug && tSlug === sSlug));
      });

      // Unified map of tokens: backend cloud tokens + local walk-ins
      const tokenMap = new Map();

      // 1. Local tokens first
      shopLocalTokens.forEach(t => {
        const key = String(t.id || t.displayToken || t.tokenNumber);
        tokenMap.set(key, t);
      });

      const currentStations = (stationsListRef.current && stationsListRef.current.length > 0)
        ? stationsListRef.current
        : loadShopStations(shop);

      // Persistent check helper to ensure completed/billed tokens are NEVER revived
      const savedCompleted = loadShopCompleted(shop);
      let customerHistory = [];
      try {
        const hStr = localStorage.getItem('ak_customer_history');
        if (hStr) customerHistory = JSON.parse(hStr);
      } catch (e) { }

      const isCompletedToken = (t) => {
        if (!t) return false;
        if (t.status === 'COMPLETED') return true;
        // Brand new / active WAITING tokens are definitely NOT completed
        if (t.status === 'WAITING') return false;
        if (completedListRef.current.some(c => isTokenMatch(c, t))) return true;
        if (savedCompleted.some(c => isTokenMatch(c, t))) return true;
        if (customerHistory.some(h => isTokenMatch(h, t) && (h.status === 'COMPLETED' || h.completedAt))) return true;
        return false;
      };

      // 2. Overlay backend cloud tokens (Ground Truth from Cloud DB)
      backendTokens.forEach(bt => {
        const key = String(bt.id || bt.displayToken || bt.tokenNumber);
        const normNum = (v) => Number(String(v || '').replace(/\D/g, '')) || 0;
        const btNum = normNum(bt.tokenNumber || bt.displayToken);
        let existingKey = tokenMap.has(key) ? key : null;
        if (!existingKey) {
          for (const [k, et] of tokenMap.entries()) {
            if (isTokenMatch(et, bt) || (btNum > 0 && normNum(et.tokenNumber || et.displayToken) === btNum)) {
              existingKey = k;
              break;
            }
          }
        }
        const existing = existingKey ? tokenMap.get(existingKey) : null;
        if (existingKey && existingKey !== key) {
          tokenMap.delete(existingKey);
        }

        const isLocallyCompleted = isCompletedToken(bt) || isCompletedToken(existing);
        const isLocallyAbsent = absentListRef.current.some(a => isTokenMatch(a, bt));
        const isLocallyServing = isTokenMatch(servingTokenRef.current, bt) ||
          currentStations.some(st => st.active && st.currentToken && isTokenMatch(st.currentToken, bt));

        // Maintain terminal state if locally completed/absent or if backend says completed
        let effectiveStatus = 'WAITING';
        if (isLocallyCompleted || existing?.status === 'COMPLETED' || bt.status === 'COMPLETED') {
          effectiveStatus = 'COMPLETED';
        } else if (isLocallyAbsent || existing?.status === 'NO_SHOW' || bt.status === 'NO_SHOW' || bt.status === 'SKIPPED') {
          effectiveStatus = 'NO_SHOW';
        } else if (isLocallyServing) {
          effectiveStatus = 'SERVING';
        } else {
          // If customer is not seated at any active chair/station and not at main cashier desk,
          // and not completed/absent, they MUST remain in WAITING queue!
          effectiveStatus = 'WAITING';
        }

        const hasRealSvc = (val) => {
          if (Array.isArray(val)) return val.some(v => String(v || '').trim() && String(v).trim() !== 'General Service');
          if (typeof val === 'string') return val.trim().length > 0 && val.trim() !== 'General Service';
          return false;
        };
        const pickServiceVal = (...vals) => vals.find(hasRealSvc) || 'General Service';

        const rawServices = pickServiceVal(
          bt.selectedServices,
          existing?.selectedServices,
          existing?.customerPurpose,
          existing?.service,
          bt.customerPurpose,
          bt.purpose,
          bt.notes,
          bt.services,
          bt.serviceName,
          bt.service
        );
        tokenMap.set(key, {
          id: bt.id,
          groupId: bt.groupId || existing?.groupId,
          totalGroupSize: bt.totalGroupSize || bt.groupSize || existing?.totalGroupSize,
          groupIndex: bt.groupIndex || bt.groupMemberIndex || existing?.groupIndex,
          displayToken: formatTokenNum(bt.displayToken || bt.tokenNumber),
          tokenNumber: formatTokenNum(bt.tokenNumber || bt.displayToken),
          customerName: (() => {
            const rawName = bt.customerName || existing?.customerName || (bt.user?.name) || 'Customer';
            const gTotal = bt.totalGroupSize || bt.groupSize || existing?.totalGroupSize || 1;
            const gIdx = bt.groupMemberIndex || bt.groupIndex || existing?.groupIndex;
            if (gTotal > 1 && gIdx && !/\(\d+\/\d+\)/.test(rawName)) {
              return `${rawName} (${gIdx}/${gTotal})`;
            }
            return rawName;
          })(),
          customerPhone: bt.customerPhone || existing?.customerPhone || (bt.user?.phone) || 'Online',
          groupSize: bt.groupSize || existing?.groupSize || 1,
          selectedServices: rawServices,
          service: rawServices,
          customerPurpose: rawServices,
          serviceDurationMin: bt.serviceDurationMin || existing?.serviceDurationMin || (shop.avgWaitMin || 15),
          status: effectiveStatus,
          joinedAt: bt.joinedAt || existing?.joinedAt,
          completedAt: bt.completedAt || existing?.completedAt
        });
      });

      const shopTokens = Array.from(tokenMap.values());
      const pickTokenSvc = (t) => {
        for (const c of [t?.selectedServices, t?.customerPurpose, t?.service]) {
          if (Array.isArray(c) && c.length > 0) return c;
          if (typeof c === 'string' && c.trim() && c.trim() !== 'General Service') return c;
        }
        return 'General Service';
      };

      // 1. Waiting tokens only (status is 'WAITING' or undefined, excluding serving, completed, and absent)
      const defaultDurMin = Number(shop.avgWaitMin) || 15;
      const presentChairs = currentStations.filter(
        (st) => st.active !== false && (st.attendanceStatus || (st.paused ? 'BREAK' : 'PRESENT')) === 'PRESENT'
      );
      const simChairs = presentChairs.length > 0
        ? presentChairs.map((ch) => {
            if (!ch.currentToken) return 0;
            const totSec = (Number(ch.currentToken.serviceDurationMin) || defaultDurMin) * 60;
            const elapsed = Number(ch.timerSeconds) || 0;
            return Math.max(60, totSec - elapsed);
          })
        : [0];

      const waitingOnly = shopTokens.filter(t => {
        if (t.status && t.status !== 'WAITING') return false;
        if (isTokenMatch(servingTokenRef.current, t)) return false;
        if (currentStations.some(st => st.active && st.currentToken && isTokenMatch(st.currentToken, t))) return false;
        if (isCompletedToken(t)) return false;
        if (absentListRef.current.some(a => isTokenMatch(a, t))) return false;
        return true;
      }).map((t, index) => {
        const svc = pickTokenSvc(t);
        const svcDurMin = Number(t.serviceDurationMin) || defaultDurMin;
        let minChairIdx = 0;
        for (let ci = 1; ci < simChairs.length; ci++) {
          if (simChairs[ci] < simChairs[minChairIdx]) minChairIdx = ci;
        }
        const waitSecForThis = simChairs[minChairIdx];
        const dynamicWaitMin = waitSecForThis <= 0 ? 0 : Math.ceil(waitSecForThis / 60);
        simChairs[minChairIdx] += svcDurMin * 60;

        return {
          id: t.id || `token-${index}`,
          groupId: t.groupId,
          totalGroupSize: t.totalGroupSize,
          groupIndex: t.groupIndex,
          tokenNumber: t.displayToken || t.tokenNumber || `${shop.tokenPrefix || 'AK'}-${String(index + 1).padStart(3, '0')}`,
          customerName: t.customerName || 'Customer',
          customerPhone: t.customerPhone || 'Online',
          groupSize: t.groupSize || 1,
          selectedServices: svc,
          service: svc,
          customerPurpose: svc,
          serviceDurationMin: svcDurMin,
          estWaitMin: dynamicWaitMin,
          waitAhead: index
        };
      });

      // Play chime / ring alert when a new customer token arrives!
      if (lastKnownTokenCountRef.current !== -1 && waitingOnly.length > lastKnownTokenCountRef.current) {
        if (soundEnabled) {
          playChime('turn');
        }
        const newest = waitingOnly[waitingOnly.length - 1];
        setAnnouncementMsg(`🔔 New Token Arrived! Token #${newest?.tokenNumber || ''} (${newest?.customerName || 'Customer'}) joined the queue.`);
        setTimeout(() => setAnnouncementMsg(''), 6000);
      }
      lastKnownTokenCountRef.current = waitingOnly.length;

      setWaitingQueue(waitingOnly);

      // 2. Currently Serving Token: only if there is an unassigned serving customer not seated at a station
      const isShopIdle = waitingOnly.length === 0 && currentStations.every(st => !st.currentToken) && (!readyForBillingListRef.current || readyForBillingListRef.current.length === 0);
      const servingItem = shopTokens.find(t => (t.status === 'SERVING' || t.status === 'CALLED') && !isCompletedToken(t));
      const isServingAtStation = servingItem && isCustomerSeatedAtStation(servingItem, currentStations);

      if (isShopIdle) {
        // When queue has 0 customers and all chairs are free and no billing is pending:
        // Shop is completely clear! Auto-complete any orphan backend token so it never haunts the screen.
        if (servingItem && shop.id) {
          queueApi.completeToken(shop.id, servingItem.id).catch(() => { });
          const currentCompleted = loadShopCompleted(shop);
          saveShopCompleted(shop, [{ ...servingItem, status: 'COMPLETED' }, ...currentCompleted]);
        }
        setServingToken(null);
      } else if (servingItem && !isServingAtStation && !isCompletedToken(servingItem)) {
        const isAlreadyBilling = readyForBillingListRef.current?.some(rb => isTokenMatch(rb, servingItem));
        if (!isAlreadyBilling) {
          setServingToken({
            id: servingItem.id,
            tokenNumber: servingItem.displayToken || servingItem.tokenNumber,
            customerName: servingItem.customerName || 'Customer',
            customerPhone: servingItem.customerPhone || 'Online',
            groupSize: servingItem.groupSize || 1,
            service: servingItem.customerPurpose || servingItem.service || 'General Service',
            assignedStation: servingItem.assignedStation || null
          });
        }
      } else {
        // Clear serving token if customer is seated at a station or completed
        setServingToken(prev => {
          if (!prev) return null;
          if (isCompletedToken(prev)) return null;
          if (isCustomerSeatedAtStation(prev, stationsList)) return null;
          if (readyForBillingListRef.current?.some(rb => isTokenMatch(rb, prev))) return prev;
          if (billingModalOpenRef.current) return prev;
          if (waitingOnly.length === 0 && (!readyForBillingListRef.current || readyForBillingListRef.current.length === 0)) return null;
          return null;
        });
      }

      // 3. Completed Tokens
      const completedOnly = shopTokens.filter(t => t.status === 'COMPLETED').map(t => ({
        id: t.id,
        tokenNumber: t.displayToken || t.tokenNumber,
        customerName: t.customerName,
        customerPhone: t.customerPhone,
        groupSize: t.groupSize || 1,
        service: t.customerPurpose || t.service || 'General Service',
        completedAt: t.completedAt || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        duration: t.duration || `${shop.avgWaitMin || 12} min`
      }));
      if (completedOnly.length > 0) {
        setCompletedList(prev => {
          const map = new Map();
          prev.forEach(item => map.set(String(item.tokenNumber), item));
          completedOnly.forEach(item => map.set(String(item.tokenNumber), item));
          return Array.from(map.values());
        });
      }

      // 4. Absent / Skipped Tokens
      const absentOnly = shopTokens.filter(t => t.status === 'NO_SHOW' || t.status === 'SKIPPED').map(t => ({
        tokenNumber: t.displayToken || t.tokenNumber,
        customerName: t.customerName,
        customerPhone: t.customerPhone,
        groupSize: t.groupSize || 1,
        service: t.customerPurpose || t.service || 'General Service',
        skippedAt: t.skippedAt || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }));
      if (absentOnly.length > 0) {
        setAbsentList(absentOnly);
      }
    } catch (e) { }
  };

  // Initial Load & Strict Role Authorization Check
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const didPurge = enforceCleanSlate();
      if (didPurge) {
        setIsAuthorized(false);
        setActiveShop(null);
        window.location.href = '/merchant/register';
        return;
      }

      const role = localStorage.getItem('ak_role');
      const savedShopStr = localStorage.getItem('ak_active_merchant_shop');
      const savedSound = localStorage.getItem('ak_merchant_sound_enabled');
      if (savedSound !== null) {
        setSoundEnabled(savedSound === 'true');
      }
      setCurrentUserRole(role || 'GUEST');

      if (savedShopStr) {
        try {
          const parsed = JSON.parse(savedShopStr);
          setActiveShop(parsed);
          try {
            localStorage.setItem('ak_logged_in', 'true');
            localStorage.setItem('ak_role', 'MERCHANT');
          } catch (storageErr) {
            try {
              localStorage.removeItem('ak_customer_tokens');
              localStorage.setItem('ak_logged_in', 'true');
              localStorage.setItem('ak_role', 'MERCHANT');
            } catch (e2) { }
          }
          setShopStatus(parsed.status || 'OPEN');
          setIsAuthorized(true);

          // Verify with database that shop still exists in backend
          const cleanPhone = (parsed.phone || localStorage.getItem('ak_phone') || '').replace(/\D/g, '').slice(-10);
          if (cleanPhone) {
            shopApi.getShopsByPhone(cleanPhone).then(res => {
              if (!res?.data?.data || res.data.data.length === 0) {
                // Shop was purged/deleted from backend database
                localStorage.removeItem('ak_active_merchant_shop');
                localStorage.removeItem('ak_role');
                setActiveShop(null);
                setIsAuthorized(false);
                window.location.href = '/merchant/register';
              }
            }).catch(() => { });
          }

          syncCustomerQueueForShop(parsed);
          const recs = loadShopRecords(parsed);
          setShopRecords(recs);
          const revs = loadShopReviews(parsed);
          setReviewsList(revs);
          fetchShopReviewsFromCloud(parsed);

          // Load Emergency Flash Broadcast if active (BRD FR-708 / FR-405)
          const bcast = loadShopBroadcast(parsed);
          setActiveBroadcast(bcast);

          // Load Category Services & Rate Card (BRD FR-604 / FR-1201)
          const servs = loadShopServices(parsed);
          setShopServicesList(servs);

          // Sync Rate Card & Photos bidirectionally with Cloud Database
          if (parsed.slug) {
            shopApi.getShopBySlug(parsed.slug).then(sRes => {
              const cloudShop = sRes?.data?.data;
              if (!cloudShop) return;
              if (cloudShop.servicesJson) {
                try {
                  const cloudServs = JSON.parse(cloudShop.servicesJson);
                  if (Array.isArray(cloudServs) && cloudServs.length > 0) {
                    setShopServicesList(cloudServs);
                    localStorage.setItem(getServicesStorageKey(parsed), JSON.stringify(cloudServs));
                  }
                } catch (e) { }
              } else if (cloudShop.id && Array.isArray(servs) && servs.length > 0) {
                shopApi.updateServices(cloudShop.id, servs).catch(() => { });
              }

              if (cloudShop.photosJson) {
                try {
                  const cloudPhotos = JSON.parse(cloudShop.photosJson);
                  if (Array.isArray(cloudPhotos)) {
                    const realPhotos = cloudPhotos.filter(p => p && p.id !== 'def-1' && p.id !== 'def-2');
                    setShopPhotosList(realPhotos);
                    localStorage.setItem(getPhotosStorageKey(parsed), JSON.stringify(realPhotos));
                  }
                } catch (e) { }
              } else if (cloudShop.id && Array.isArray(photos) && photos.length > 0) {
                shopApi.updatePhotos(cloudShop.id, photos).catch(() => { });
              }
            }).catch(() => { });
          }

          // Load Shop & Work Photos
          const photos = loadShopPhotos(parsed);
          setShopPhotosList(photos);

          // Load Multi-Counter Stations (BRD FR-709)
          const stns = loadShopStations(parsed);
          setStationsList(stns);

          // Load Customer Khata / Udhaar Ledger (BRD FR-712)
          const kList = loadShopKhata(parsed);
          setKhataList(kList);

          // Load Ready for Cashier Billing Queue
          const bQueue = loadShopBillingQueue(parsed);
          setReadyForBillingList(bQueue);

          // Load Persistent Completed Tokens
          const cList = loadShopCompleted(parsed);
          setCompletedList(cList);

          // Load Staff Attendance & Multi-Operator Roster (BRD FR-711)
          const sList = loadShopStaff(parsed);
          setStaffList(sList);
          const firstOnDuty = sList.find(s => s.status === 'ON_DUTY') || sList[0] || null;
          setActiveOperator(firstOnDuty);
          const oPin = loadOwnerPin(parsed);
          setOwnerMasterPin(oPin);

          // Load Daily Token Cap (BRD FR-314) & keep synced with backend shop.tokenCap
          try {
            const capKey = `ak_merchant_cap_${(parsed.slug || 'shop').toLowerCase()}`;
            const savedCapStr = localStorage.getItem(capKey);
            if (savedCapStr) {
              const capObj = JSON.parse(savedCapStr);
              if (capObj.cap !== undefined) {
                const localCapNum = Number(capObj.cap);
                setDailyTokenCap(localCapNum);
                setTempCapInput(localCapNum || 50);
                if (parsed.id && String(parsed.id).includes('-') && parsed.tokenCap !== localCapNum) {
                  shopApi.updateShop(parsed.id, { tokenCap: localCapNum }).catch(() => { });
                }
              }
              if (capObj.enabled !== undefined) setIsCapEnabled(Boolean(capObj.enabled));
            } else if (parsed.tokenCap) {
              setDailyTokenCap(Number(parsed.tokenCap));
              setTempCapInput(Number(parsed.tokenCap));
            }
          } catch (e) { }

          // Load Active Break if any (BRD FR-707)
          try {
            const breakKey = `ak_shop_break_${(parsed.slug || 'shop').toLowerCase()}`;
            const savedBreakStr = localStorage.getItem(breakKey);
            if (savedBreakStr) {
              const breakObj = JSON.parse(savedBreakStr);
              if (breakObj.active) {
                const nowMs = Date.now();
                if (breakObj.resumeTimestamp && breakObj.resumeTimestamp > nowMs) {
                  const remSec = Math.round((breakObj.resumeTimestamp - nowMs) / 1000);
                  setBreakRemainingSeconds(remSec);
                  setBreakTotalSeconds(breakObj.totalSeconds || remSec);
                  setBreakReason(breakObj.reason || 'Break in Progress');
                  setBreakType(breakObj.type || 'CUSTOM');
                  setBreakResumeTimeDisplay(breakObj.resumeTimeDisplay || '');
                  setShopStatus('PAUSED');
                } else if (!breakObj.resumeTimestamp && breakObj.type === 'INDEFINITE') {
                  setBreakReason(breakObj.reason || 'Counter paused indefinitely');
                  setBreakType('INDEFINITE');
                  setShopStatus('PAUSED');
                } else {
                  localStorage.removeItem(breakKey);
                }
              }
            }
          } catch (e) { }
        } catch (e) {
          setIsAuthorized(false);
        }
      } else {
        // Fallback: If ak_active_merchant_shop was missing, restore from cloud DB via JWT (getMyShops) first, then phone
        const token = localStorage.getItem('ak_token');
        const phone = (localStorage.getItem('ak_phone') || '').replace(/\D/g, '').slice(-10);
        (async () => {
          let restoredShop = null;
          if (token) {
            try {
              const myRes = await shopApi.getMyShops();
              if (Array.isArray(myRes?.data?.data) && myRes.data.data.length > 0) {
                restoredShop = myRes.data.data[0];
              }
            } catch (e) { }
          }
          if (!restoredShop && phone) {
            try {
              const phRes = await shopApi.getShopsByPhone(phone);
              if (Array.isArray(phRes?.data?.data) && phRes.data.data.length > 0) {
                restoredShop = phRes.data.data[0];
              }
            } catch (e) { }
          }
          if (restoredShop) {
            try {
              localStorage.setItem('ak_active_merchant_shop', JSON.stringify(restoredShop));
              localStorage.setItem('ak_role', 'MERCHANT');
              localStorage.setItem('ak_logged_in', 'true');
            } catch (storageErr) {
              try {
                localStorage.removeItem('ak_customer_tokens');
                localStorage.setItem('ak_active_merchant_shop', JSON.stringify(restoredShop));
                localStorage.setItem('ak_role', 'MERCHANT');
              } catch (e2) { }
            }
            setActiveShop(restoredShop);
            setShopStatus(restoredShop.status || 'OPEN');
            setIsAuthorized(true);
            syncCustomerQueueForShop(restoredShop);
          } else {
            setIsAuthorized(false);
          }
        })();
      }
    }

    // Start with 0 / Clean Queue (Shopkeeper does not generate tokens for self)
    setServingToken(null);
    setCompletedList([]);
    setAbsentList([]);
  }, []);

  // Listen to storage events so when a real customer takes a token, it appears in real-time
  useEffect(() => {
    const handleStorageUpdate = () => {
      if (activeShop) {
        syncCustomerQueueForShop(activeShop);
        const bcast = loadShopBroadcast(activeShop);
        setActiveBroadcast(bcast);
        const servs = loadShopServices(activeShop);
        setShopServicesList(servs);
        const stns = loadShopStations(activeShop);
        stationsListRef.current = stns;
        setStationsList(stns);
        const kList = loadShopKhata(activeShop);
        setKhataList(kList);
        const bQueue = loadShopBillingQueue(activeShop);
        setReadyForBillingList(bQueue);
        const cList = loadShopCompleted(activeShop);
        setCompletedList(cList);
        const sList = loadShopStaff(activeShop);
        setStaffList(sList);
        const oPin = loadOwnerPin(activeShop);
        setOwnerMasterPin(oPin);
        const revs = loadShopReviews(activeShop);
        setReviewsList(revs);
        const photos = loadShopPhotos(activeShop);
        setShopPhotosList(photos);
      }
    };
    window.addEventListener('storage', handleStorageUpdate);
    return () => window.removeEventListener('storage', handleStorageUpdate);
  }, [activeShop]);

  // Live Cloud Queue Polling: syncs tokens and reviews from Render Cloud Database
  useEffect(() => {
    if (!activeShop) return;
    let pollCount = 0;
    const pollTimer = setInterval(() => {
      syncCustomerQueueForShop(activeShop);
      pollCount++;
      if (pollCount % 2 === 0) {
        fetchShopReviewsFromCloud(activeShop);
        if (activeShop.id && String(activeShop.id).includes('-')) {
          const recentlyEditedStation = editingStationInputRef.current || (Date.now() - lastStationEditRef.current < 8000);
          if (!recentlyEditedStation) {
            shopApi.getShopById(activeShop.id).then((res) => {
              if (editingStationInputRef.current || (Date.now() - lastStationEditRef.current < 8000)) return;
              const rawStations = res?.data?.data?.stationsJson;
              if (!rawStations) return;
              try {
                const cloudStations = JSON.parse(rawStations);
                if (Array.isArray(cloudStations) && cloudStations.length > 0) {
                  const localStr = localStorage.getItem(getStationsStorageKey(activeShop)) || '';
                  if (localStr !== rawStations) {
                    stationsListRef.current = cloudStations;
                    setStationsList(cloudStations);
                    localStorage.setItem(getStationsStorageKey(activeShop), rawStations);
                  }
                }
              } catch (e) { }
            }).catch(() => { });
          }
        }
      }
    }, 3000);
    return () => clearInterval(pollTimer);
  }, [activeShop, soundEnabled]);

  // Counter Timer
  useEffect(() => {
    const timer = setInterval(() => {
      setCounterSeconds(prev => prev + 1);
      setStationsList(prev => prev.map(s => s.currentToken ? { ...s, timerSeconds: (s.timerSeconds || 0) + 1 } : s));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // BRD FR-605 / FR-302: Generate high-resolution QR Code when shop or theme changes
  useEffect(() => {
    if (!activeShop || typeof window === 'undefined') return;
    const origin = window.location.origin || 'https://skipq.in';
    const bookingUrl = `${origin}/book/${(activeShop.slug || 'shop').toLowerCase()}`;
    const darkColor = standeeTheme === 'MIDNIGHT' ? '#283B3D' : standeeTheme === 'EMERALD' ? '#176B65' : '#111827';

    QRCode.toDataURL(bookingUrl, {
      width: 600,
      margin: 1,
      color: {
        dark: darkColor,
        light: '#FFFFFF'
      }
    })
      .then(url => setStandeeQrUrl(url))
      .catch(err => console.error('Failed to generate QR', err));
  }, [activeShop, standeeTheme, qrModalOpen]);

  // Copy Booking Link to Clipboard
  const handleCopyBookingLink = () => {
    if (typeof window === 'undefined' || !activeShop) return;
    const origin = window.location.origin || 'https://skipq.in';
    const bookingUrl = `${origin}/book/${(activeShop.slug || 'shop').toLowerCase()}`;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(bookingUrl);
    }
    setStandeeCopied(true);
    setAnnouncementMsg('📋 Booking link copied to clipboard!');
    setTimeout(() => setStandeeCopied(false), 3000);
  };

  // Download Full Standee Poster Card Image (BRD FR-605 / FR-302)
  const [isDownloadingStandee, setIsDownloadingStandee] = useState(false);
  const handleDownloadQrPng = async () => {
    if (!activeShop || typeof window === 'undefined') return;
    setIsDownloadingStandee(true);
    try {
      const origin = window.location.origin;
      const bookingUrl = `${origin}/book/${(activeShop.slug || 'shop').toLowerCase()}`;
      let qrUrlToUse = standeeQrUrl;
      if (!qrUrlToUse) {
        const qrColor = standeeTheme === 'MIDNIGHT' ? '#1F2937' : standeeTheme === 'MINIMAL' ? '#0F172A' : '#176B65';
        qrUrlToUse = await QRCode.toDataURL(bookingUrl, {
          width: 600,
          margin: 1,
          color: { dark: qrColor, light: '#FFFFFF' }
        });
      }
      await downloadStandeePoster({
        shopName: activeShop.name || 'Partner Store',
        categoryName: activeShop.categoryName || 'Store',
        address: activeShop.address || 'Address not set',
        bookingUrl,
        qrDataUrl: qrUrlToUse,
        theme: standeeTheme || 'EMERALD',
        tagline: standeeTagline || 'Skip the waiting line. Scan QR & relax until your turn is called!',
        openTime: activeShop.openTime || '09:30 AM',
        closeTime: activeShop.closeTime || '08:30 PM',
        weeklyOff: activeShop.weeklyOff || 'None',
        avgWaitMin: activeShop.avgWaitMin || 12,
        tokenPrefix: activeShop.tokenPrefix || 'AK',
        wifiName: standeeWifiName,
        wifiPass: standeeWifiPass,
        showHours: showStandeeHours,
        showWifi: showStandeeWifi,
        slug: activeShop.slug || 'shop'
      });
      setAnnouncementMsg('📥 Full Standee Poster downloaded in high resolution!');
    } catch (err) {
      console.error('Failed to export standee poster image:', err);
      alert('Failed to download image directly. Please try Print Standee Now -> Save as PDF.');
    } finally {
      setIsDownloadingStandee(false);
    }
  };

  // 1-Page Isolated Standee Print Function
  const handlePrintStandee = () => {
    if (typeof window === 'undefined') return;
    const cardEl = document.getElementById('printable-standee-card');
    if (!cardEl) {
      window.print();
      return;
    }

    try {
      let iframe = document.getElementById('standee-print-frame');
      if (!iframe) {
        iframe = document.createElement('iframe');
        iframe.id = 'standee-print-frame';
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);
      }

      const doc = iframe.contentWindow.document;
      doc.open();
      doc.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>SkipQ Standee - ${activeShop?.name || 'Poster'}</title>
            <style>
              @page {
                size: A4 portrait;
                margin: 10mm;
              }
              * {
                box-sizing: border-box;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              body {
                margin: 0;
                padding: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                min-height: 100vh;
                font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                background: #ffffff;
              }
              .standee-wrapper {
                width: 100%;
                max-width: 440px;
                margin: 0 auto;
                page-break-inside: avoid;
                page-break-after: avoid;
              }
            </style>
            <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css">
          </head>
          <body>
            <div class="standee-wrapper">
              ${cardEl.outerHTML}
            </div>
            <script>
              window.onload = function() {
                setTimeout(function() {
                  window.focus();
                  window.print();
                }, 250);
              };
            </script>
          </body>
        </html>
      `);
      doc.close();
    } catch (e) {
      console.warn('Iframe print fallback to window.print:', e);
      window.print();
    }
  };

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Lock background page scroll whenever any full-page overlay is open
  useEffect(() => {
    const anyFullPageOpen = Boolean(
      toolsDropdownOpen ||
      breakModalOpen ||
      walkinModalOpen ||
      billingModalOpen ||
      billingDeskModalOpen ||
      servicesModalOpen ||
      photosModalOpen ||
      qrModalOpen ||
      stationModalOpen ||
      broadcastModalOpen ||
      resetModalOpen ||
      selectedChairDetailId
    );
    if (typeof document !== 'undefined') {
      document.body.style.overflow = anyFullPageOpen ? 'hidden' : '';
      document.documentElement.style.overflow = anyFullPageOpen ? 'hidden' : '';
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.body.style.overflow = '';
        document.documentElement.style.overflow = '';
      }
    };
  }, [
    toolsDropdownOpen,
    breakModalOpen,
    walkinModalOpen,
    billingModalOpen,
    billingDeskModalOpen,
    servicesModalOpen,
    photosModalOpen,
    qrModalOpen,
    stationModalOpen,
    broadcastModalOpen,
    resetModalOpen,
    selectedChairDetailId
  ]);

  // Countdown Timer for Quick Break (BRD FR-707)
  useEffect(() => {
    if (breakRemainingSeconds <= 0) return;
    const interval = setInterval(() => {
      setBreakRemainingSeconds(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          setShopStatus('OPEN');
          if (activeShop) {
            const breakKey = `ak_shop_break_${(activeShop.slug || 'shop').toLowerCase()}`;
            try {
              localStorage.removeItem(breakKey);
              window.dispatchEvent(new Event('storage'));
            } catch (e) { }
          }
          playChime();
          setAnnouncementMsg('🔔 Break over! Counter is now OPEN for serving.');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [breakRemainingSeconds, activeShop]);

  // Sync live OPEN / PAUSED / CLOSED status to PostgreSQL backend so customers see it in real time
  const syncShopStatusToBackend = async (nextStatus, note = '') => {
    if (!activeShop) return;
    const updated = { ...activeShop, status: nextStatus };
    setActiveShop(updated);
    try {
      localStorage.setItem('ak_active_merchant_shop', JSON.stringify(updated));
      const listStr = localStorage.getItem('ak_merchant_shops');
      if (listStr) {
        const list = JSON.parse(listStr);
        if (Array.isArray(list)) {
          localStorage.setItem('ak_merchant_shops', JSON.stringify(
            list.map((s) => (s.id === updated.id || s.slug === updated.slug ? { ...s, status: nextStatus } : s))
          ));
        }
      }
    } catch (e) { }

    if (activeShop.id && !String(activeShop.id).startsWith('shop-')) {
      try {
        const computedCrowd = waitingQueue.length >= 6 ? 4 : waitingQueue.length >= 3 ? 3 : waitingQueue.length >= 1 ? 2 : 1;
        await shopApi.updateStatus(activeShop.id, {
          status: nextStatus,
          crowdLevel: computedCrowd,
          note: note || `Counter set to ${nextStatus}`,
          source: 'OWNER_APP'
        });
      } catch (err) {
        console.warn('Status sync error:', err?.response?.data || err?.message);
      }
    }
  };

  // Break Handlers (BRD FR-707)
  const handleStartBreak = (type, minutes, reason) => {
    const totalSec = minutes * 60;
    const now = new Date();
    const resumeDate = minutes > 0 ? new Date(now.getTime() + totalSec * 1000) : null;
    const resumeDisplay = resumeDate ? resumeDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Manual Resume';
    const finalReason = reason || (type === 'TEA' ? 'Tea Break' : type === 'LUNCH' ? 'Lunch Break' : 'Rest Break');

    setBreakType(type);
    setBreakTotalSeconds(totalSec);
    setBreakRemainingSeconds(totalSec);
    setBreakReason(finalReason);
    setBreakResumeTimeDisplay(resumeDisplay);
    setShopStatus('PAUSED');
    setBreakModalOpen(false);
    syncShopStatusToBackend('PAUSED', finalReason);

    if (activeShop) {
      const breakKey = `ak_shop_break_${(activeShop.slug || 'shop').toLowerCase()}`;
      try {
        localStorage.setItem(breakKey, JSON.stringify({
          active: true,
          type,
          reason: finalReason,
          totalSeconds: totalSec,
          resumeTimestamp: resumeDate ? resumeDate.getTime() : null,
          resumeTimeDisplay: resumeDisplay,
          startedAt: now.toISOString()
        }));
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }
    }
  };

  const handleEndBreak = (skipStatusSync = false) => {
    setBreakRemainingSeconds(0);
    setBreakTotalSeconds(0);
    setBreakReason('');
    setBreakResumeTimeDisplay('');
    if (!skipStatusSync) {
      setShopStatus('OPEN');
      syncShopStatusToBackend('OPEN', 'Resumed from break');
    }

    if (activeShop) {
      const breakKey = `ak_shop_break_${(activeShop.slug || 'shop').toLowerCase()}`;
      try {
        localStorage.removeItem(breakKey);
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }
    }
    if (!skipStatusSync) {
      playChime();
      setAnnouncementMsg('Counter resumed to OPEN status.');
    }
  };

  // Daily Token Cap Limit Handlers (BRD FR-314)
  const handleSaveCap = async (newCap, enabled) => {
    const validCap = Math.max(5, Number(newCap) || 50);
    setDailyTokenCap(validCap);
    setIsCapEnabled(enabled);
    setCapModalOpen(false);

    if (activeShop) {
      const capKey = `ak_merchant_cap_${(activeShop.slug || 'shop').toLowerCase()}`;
      try {
        localStorage.setItem(capKey, JSON.stringify({
          cap: validCap,
          enabled: Boolean(enabled),
          updatedAt: new Date().toISOString()
        }));
        const updatedShop = { ...activeShop, tokenCap: validCap };
        setActiveShop(updatedShop);
        localStorage.setItem('ak_active_merchant_shop', JSON.stringify(updatedShop));
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }

      if (activeShop.id && String(activeShop.id).includes('-')) {
        try {
          await shopApi.updateShop(activeShop.id, { tokenCap: validCap });
        } catch (e) { }
      }
    }
    setAnnouncementMsg(`Daily capacity cap updated to ${validCap} tokens (${enabled ? 'Active' : 'Disabled'}).`);
  };

  const handleQuickExpandCap = (addTokens = 10) => {
    const nextCap = dailyTokenCap + addTokens;
    handleSaveCap(nextCap, true);
  };

  // Sync Shop Profile form state whenever activeShop changes (BRD FR-602)
  useEffect(() => {
    if (activeShop) {
      setEditShopName(activeShop.name || '');
      setEditOwnerName(activeShop.ownerName || '');
      setEditCategory(activeShop.categoryName || activeShop.categoryId || 'General Store');
      setEditPhone(activeShop.phone || '');
      setEditZone(activeShop.zone || '');
      setEditState(activeShop.state || '');
      setEditCity(activeShop.city || activeShop.zone || '');
      setEditPincode(activeShop.pincode || '');
      setEditLocality(activeShop.locality || '');
      setEditLat(activeShop.lat || null);
      setEditLng(activeShop.lng || null);
      setEditAddress(deduplicateAddress(activeShop.address || ''));

      if (activeShop.openingHours && activeShop.openingHours.includes('-')) {
        const parts = activeShop.openingHours.split('-').map(s => s.trim());
        setEditOpenTime(parts[0] || '09:30 AM');
        setEditCloseTime(parts[1] || '08:30 PM');
      } else {
        setEditOpenTime(activeShop.openTime || '09:30 AM');
        setEditCloseTime(activeShop.closeTime || '08:30 PM');
      }

      setEditWeeklyOff(activeShop.weeklyOff || 'None');
      setEditLunchBreak(activeShop.lunchBreak || '');
      setEditAvgWaitMin(Number(activeShop.avgWaitMin) || 12);
      setEditTokenPrefix(activeShop.tokenPrefix || 'AK');
      setEditEnableWhatsapp(activeShop.enableWhatsapp !== false);
    }
  }, [activeShop]);

  const handleOpenProfileModal = () => {
    if (!activeShop) return;
    setEditShopName(activeShop.name || '');
    setEditOwnerName(activeShop.ownerName || '');
    setEditCategory(activeShop.categoryName || activeShop.categoryId || 'General Store');
    setEditPhone(activeShop.phone || '');
    setEditZone(activeShop.zone || 'Hazratganj Main Market');
    setEditAddress(activeShop.address || '');

    if (activeShop.openingHours && activeShop.openingHours.includes('-')) {
      const parts = activeShop.openingHours.split('-').map(s => s.trim());
      setEditOpenTime(parts[0] || '09:30 AM');
      setEditCloseTime(parts[1] || '08:30 PM');
    } else {
      setEditOpenTime(activeShop.openTime || '09:30 AM');
      setEditCloseTime(activeShop.closeTime || '08:30 PM');
    }

    setEditWeeklyOff(activeShop.weeklyOff || 'None');
    setEditLunchBreak(activeShop.lunchBreak || '');
    setEditAvgWaitMin(Number(activeShop.avgWaitMin) || 12);
    setEditTokenPrefix(activeShop.tokenPrefix || 'AK');
    setEditEnableWhatsapp(activeShop.enableWhatsapp !== false);
    setProfileModalOpen(true);
  };

  const handleSaveShopProfile = async (e) => {
    if (e) e.preventDefault();
    if (!activeShop) return;

    if (!editShopName.trim()) {
      alert('Shop Name cannot be empty');
      return;
    }

    if (!profileAddressValid && profileAddressError) {
      alert(profileAddressError);
      return;
    }

    if (editPincode.trim()) {
      const pinCheck = await validatePincodeWithAddress({
        pincode: editPincode,
        city: editCity || editZone,
        state: editState
      });
      if (!pinCheck.valid) {
        setProfileAddressError(pinCheck.error);
        alert(pinCheck.error);
        return;
      }
    }

    const cleanOpeningHours = `${editOpenTime} - ${editCloseTime}`;
    const updatedShop = {
      ...activeShop,
      name: editShopName.trim(),
      ownerName: editOwnerName.trim(),
      categoryName: editCategory,
      phone: editPhone.replace(/\D/g, '').slice(-10),
      zone: editCity.trim() || editZone,
      city: editCity.trim() || editZone,
      state: editState.trim(),
      pincode: editPincode.trim(),
      locality: editLocality.trim(),
      ...(editLat && editLng ? { lat: editLat, lng: editLng } : {}),
      address: deduplicateAddress(editAddress.trim() || [editLocality, editCity, editState, editPincode].filter(Boolean).join(', ')),
      openingHours: cleanOpeningHours,
      openTime: editOpenTime,
      closeTime: editCloseTime,
      weeklyOff: editWeeklyOff,
      lunchBreak: editLunchBreak.trim(),
      avgWaitMin: Number(editAvgWaitMin) || 12,
      tokenPrefix: (editTokenPrefix || 'AK').toUpperCase().slice(0, 4),
      enableWhatsapp: Boolean(editEnableWhatsapp),
      updatedAt: new Date().toISOString()
    };

    setActiveShop(updatedShop);

    // Dynamically update wait times in current waiting queue with new pace
    const pace = Number(editAvgWaitMin) || 12;
    setWaitingQueue(prev => prev.map((t, idx) => ({
      ...t,
      estWaitMin: (idx + 1) * pace
    })));

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('ak_active_merchant_shop', JSON.stringify(updatedShop));

        const allShopsStr = localStorage.getItem('ak_merchant_shops');
        if (allShopsStr) {
          const allShops = JSON.parse(allShopsStr);
          const updatedShops = allShops.map(s => (s.slug === updatedShop.slug || s.id === updatedShop.id ? updatedShop : s));
          localStorage.setItem('ak_merchant_shops', JSON.stringify(updatedShops));
        }

        window.dispatchEvent(new Event('storage'));
      } catch (err) { }
    }

    setProfileModalOpen(false);
    setProfileSavedFeedback(true);
    setTimeout(() => setProfileSavedFeedback(false), 4000);
    setAnnouncementMsg(`✅ Shop profile & operating timings updated! Hours: ${cleanOpeningHours}, Pace: ~${pace}m.`);
    playChime();
  };

  // Nightly Auto-Reset Check (BRD FR-203 / FR-708)
  // If the last active date was yesterday, auto-expire stale unserved tokens and reset counter to Token #1
  useEffect(() => {
    if (!activeShop || typeof window === 'undefined') return;
    const sSlug = (activeShop.slug || 'shop').toLowerCase();
    const todayStr = new Date().toISOString().slice(0, 10);
    const lastActiveKey = `ak_last_active_date_${sSlug}`;
    const lastActiveDate = localStorage.getItem(lastActiveKey);

    if (lastActiveDate && lastActiveDate !== todayStr) {
      try {
        const allTokensStr = localStorage.getItem('ak_customer_tokens');
        if (allTokensStr) {
          const allTokens = JSON.parse(allTokensStr);
          const hasStale = allTokens.some(t => {
            const tSlug = (t.shopSlug || '').toLowerCase();
            return tSlug === sSlug && (t.status === 'WAITING' || t.status === 'SERVING');
          });
          if (hasStale) {
            const cleaned = allTokens.map(t => {
              const tSlug = (t.shopSlug || '').toLowerCase();
              if (tSlug === sSlug && (t.status === 'WAITING' || t.status === 'SERVING')) {
                return { ...t, status: 'EXPIRED', expiredReason: 'Nightly rollover auto-reset' };
              }
              return t;
            });
            localStorage.setItem('ak_customer_tokens', JSON.stringify(cleaned));
            setWaitingQueue([]);
            setServingToken(null);
          }
        }
      } catch (e) { }
    }
    localStorage.setItem(lastActiveKey, todayStr);
  }, [activeShop]);

  // Day-End Queue Close & Reset Handler (BRD FR-708)
  const handleConfirmDayEndReset = () => {
    if (!activeShop) return;
    const now = new Date();
    const sSlug = (activeShop.slug || 'shop').toLowerCase();
    const sName = (activeShop.name || '').toLowerCase();

    try {
      // 1. Update waiting or serving tokens in localStorage to EXPIRED or NO_SHOW
      const allTokensStr = localStorage.getItem('ak_customer_tokens');
      if (allTokensStr) {
        const allTokens = JSON.parse(allTokensStr);
        const updatedTokens = allTokens.map(t => {
          const tSlug = (t.shopSlug || '').toLowerCase();
          const tName = (t.shopName || '').toLowerCase();
          const isThisShop = (tSlug && tSlug === sSlug) || (tName && tName === sName);
          if (isThisShop && (t.status === 'WAITING' || t.status === 'SERVING' || !t.status)) {
            return {
              ...t,
              status: unservedResolution === 'NO_SHOW' ? 'NO_SHOW' : 'EXPIRED',
              expiredAt: now.toISOString(),
              expiredReason: 'Day closed by merchant (FR-708)'
            };
          }
          return t;
        });
        localStorage.setItem('ak_customer_tokens', JSON.stringify(updatedTokens));
      }

      // 2. Clear break if active
      if (breakRemainingSeconds > 0) {
        handleEndBreak(true);
      }

      // 3. Reset live calling queue in memory
      setServingToken(null);
      setWaitingQueue([]);
      setAbsentList([]);
      setShopStatus('CLOSED');
      setResetModalOpen(false);
      syncShopStatusToBackend('CLOSED', 'Closed for the day');

      // 4. Reset active shop's currentServing back to #1 and waiting count to 0
      const prefix = activeShop.tokenPrefix || 'AK';
      const updatedShop = {
        ...activeShop,
        status: 'CLOSED',
        currentServing: `${prefix}-001`,
        waitingCount: 0,
        lastDayClose: now.toISOString()
      };
      setActiveShop(updatedShop);
      setLastDayCloseTimestamp(now.toISOString());

      // Save to localStorage
      localStorage.setItem('ak_active_merchant_shop', JSON.stringify(updatedShop));
      localStorage.setItem(`ak_last_day_close_${sSlug}`, now.toISOString());

      const allShopsStr = localStorage.getItem('ak_merchant_shops');
      if (allShopsStr) {
        const allShops = JSON.parse(allShopsStr);
        const updatedShops = allShops.map(s => (s.slug === updatedShop.slug || s.id === updatedShop.id ? updatedShop : s));
        localStorage.setItem('ak_merchant_shops', JSON.stringify(updatedShops));
      }

      window.dispatchEvent(new Event('storage'));
      playChime();
      setAnnouncementMsg(`🌙 Day closed! Queue reset to ${prefix}-001 for tomorrow morning.`);
    } catch (e) {
      console.error('Failed to reset day queue:', e);
    }
  };

  // Handle Submit Merchant Reply to Review (BRD FR-1106)
  const handleSubmitMerchantReply = (e) => {
    if (e) e.preventDefault();
    if (!replyingToReview || !replyText.trim()) return;

    const now = new Date();
    const replyDate = 'Today, ' + now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    setReviewsList(prev => {
      const updated = prev.map(r => {
        if (r.id === replyingToReview.id) {
          return {
            ...r,
            merchantReply: replyText.trim(),
            merchantReplyDate: replyDate
          };
        }
        return r;
      });

      if (activeShop) {
        try {
          localStorage.setItem(getReviewsStorageKey(activeShop), JSON.stringify(updated));
        } catch (e) { }
      }
      return updated;
    });

    setReplyModalOpen(false);
    setReplyingToReview(null);
    setReplyText('');
    setAnnouncementMsg(`💬 Public reply posted to ${replyingToReview.customerName}'s review!`);
    playChime();
  };

  // Handle Flag / Report Review
  const handleConfirmFlagReview = () => {
    if (!flaggingReview) return;
    setReviewsList(prev => {
      const updated = prev.map(r => {
        if (r.id === flaggingReview.id) {
          return {
            ...r,
            flagged: true,
            flagReason
          };
        }
        return r;
      });

      if (activeShop) {
        try {
          localStorage.setItem(getReviewsStorageKey(activeShop), JSON.stringify(updated));
        } catch (e) { }
      }
      return updated;
    });

    setFlagModalOpen(false);
    setFlaggingReview(null);
    setAnnouncementMsg(`🚩 Review by ${flaggingReview.customerName} flagged for admin verification.`);
  };

  // Handle Click on Customer to Open Review & Details Modal
  const handleOpenCustomerReviewModal = (customer) => {
    if (!customer) return;
    const review = findCustomerReview(customer);
    setSelectedCustomerForReview({
      ...customer,
      review: review || null
    });
    setCustomerReviewReplyText(review?.merchantReply || '');
    setCustomerReviewModalOpen(true);
  };

  const handleSubmitReplyFromModal = async (e) => {
    if (e) e.preventDefault();
    if (!selectedCustomerForReview || !customerReviewReplyText.trim()) return;

    const review = selectedCustomerForReview.review || findCustomerReview(selectedCustomerForReview);
    if (!review) return;

    setCustomerReviewReplySubmitting(true);
    const replyMsg = customerReviewReplyText.trim();
    const replyDate = 'Today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    try {
      if (activeShop?.id && review.id && String(review.id).length > 20) {
        await reviewApi.replyToReview(activeShop.id, review.id, replyMsg).catch(() => { });
      }

      const nowIso = new Date().toISOString();
      const newReplyItem = {
        id: 'rep-' + Date.now(),
        authorName: activeShop?.name || 'Shopkeeper',
        role: 'MERCHANT',
        text: replyMsg,
        createdAt: nowIso,
        date: replyDate
      };

      setReviewsList(prev => {
        const updated = prev.map(r => {
          if (r.id === review.id || (review.tokenId && r.tokenId === review.tokenId)) {
            const oldReplies = Array.isArray(r.replies) ? r.replies : (r.merchantReply || r.reply ? [{
              id: 'rep-old',
              authorName: activeShop?.name || 'Shopkeeper',
              role: 'MERCHANT',
              text: r.merchantReply || r.reply,
              createdAt: r.replyAt || nowIso,
              date: r.merchantReplyDate || 'Recent'
            }] : []);

            return {
              ...r,
              replies: [...oldReplies, newReplyItem],
              merchantReply: replyMsg,
              merchantReplyDate: replyDate,
              reply: replyMsg,
              replyAt: nowIso,
              replyDate
            };
          }
          return r;
        });

        if (activeShop) {
          try {
            localStorage.setItem(getReviewsStorageKey(activeShop), JSON.stringify(updated));
            // Also sync to customer history so user sees reply on tokens/history page
            const histStr = localStorage.getItem('ak_customer_history');
            if (histStr) {
              const hist = JSON.parse(histStr);
              const updatedHist = hist.map(h => {
                if (h.id === review.id || (review.tokenId && h.id === review.tokenId) || (review.tokenNumber && h.displayToken === review.tokenNumber)) {
                  return {
                    ...h,
                    merchantReply: replyMsg,
                    merchantReplyDate: replyDate,
                    reply: replyMsg,
                    replyAt: nowIso
                  };
                }
                return h;
              });
              localStorage.setItem('ak_customer_history', JSON.stringify(updatedHist));
            }
            window.dispatchEvent(new Event('storage'));
          } catch (e) { }
        }
        return updated;
      });

      setSelectedCustomerForReview(prev => {
        if (!prev) return null;
        const curReview = prev.review || review;
        const oldReplies = Array.isArray(curReview.replies) ? curReview.replies : (curReview.merchantReply || curReview.reply ? [{
          id: 'rep-old',
          authorName: activeShop?.name || 'Shopkeeper',
          role: 'MERCHANT',
          text: curReview.merchantReply || curReview.reply,
          createdAt: curReview.replyAt || nowIso,
          date: curReview.merchantReplyDate || 'Recent'
        }] : []);

        return {
          ...prev,
          review: {
            ...curReview,
            replies: [...oldReplies, newReplyItem],
            merchantReply: replyMsg,
            merchantReplyDate: replyDate,
            reply: replyMsg,
            replyAt: nowIso,
            replyDate
          }
        };
      });

      setAnnouncementMsg(`💬 Reply posted to ${selectedCustomerForReview.customerName}'s review!`);
      playChime();
    } catch (err) {
      console.warn('Reply error:', err);
    } finally {
      setCustomerReviewReplySubmitting(false);
    }
  };

  // BRD FR-708 / FR-405: Publish Emergency Flash Queue Broadcast
  const handlePublishBroadcast = (e) => {
    if (e) e.preventDefault();
    if (!broadcastMessage.trim()) return;

    const payload = {
      id: 'bcast-' + Date.now(),
      active: true,
      shopSlug: (activeShop?.slug || 'shop').toLowerCase(),
      shopName: activeShop?.name || 'Shop',
      reason: broadcastReason,
      message: broadcastMessage.trim(),
      severity: broadcastSeverity, // 'WARNING' | 'CRITICAL' | 'INFO'
      delayMinutes: Number(broadcastDelayMinutes) || 0,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 4 * 3600000).toISOString() // 4 hours validity
    };

    if (activeShop) {
      try {
        localStorage.setItem(getBroadcastStorageKey(activeShop), JSON.stringify(payload));
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }
    }

    setActiveBroadcast(payload);
    setBroadcastModalOpen(false);
    setAnnouncementMsg(`📢 Emergency flash broadcast live! Added +${payload.delayMinutes}m delay warning for waiting customers.`);
    playChime();
  };

  // Clear / Dismiss Emergency Flash Queue Broadcast
  const handleClearBroadcast = () => {
    if (activeShop) {
      try {
        localStorage.removeItem(getBroadcastStorageKey(activeShop));
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }
    }
    setActiveBroadcast(null);
    setAnnouncementMsg('✅ Flash broadcast cleared. Customer wait times restored to standard pace.');
    playChime();
  };

  // BRD FR-604 / FR-1201: Service Menu & Rate Card Handlers
  const saveServicesList = (updated) => {
    setShopServicesList(updated);
    if (activeShop) {
      try {
        localStorage.setItem(getServicesStorageKey(activeShop), JSON.stringify(updated));
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }
      if (activeShop.id && String(activeShop.id).includes('-')) {
        shopApi.updateServices(activeShop.id, updated).catch(() => { });
      }
    }
  };

  const handleAddService = (e) => {
    if (e) e.preventDefault();
    if (!newServiceName.trim()) return;
    const priceNum = Math.max(0, parseInt(newServicePrice, 10) || 0);
    const durNum = Math.max(1, parseInt(newServiceDuration, 10) || 15);

    const newObj = {
      id: 'srv-custom-' + Date.now(),
      name: newServiceName.trim(),
      price: priceNum,
      duration: durNum,
      active: true
    };

    const nextList = [...shopServicesList, newObj];
    saveServicesList(nextList);
    setNewServiceName('');
    setNewServicePrice('');
    setNewServiceDuration('15');
    setServiceFeedbackMsg(`✅ Service "${newObj.name}" added to rate card!`);
    setTimeout(() => setServiceFeedbackMsg(''), 3000);
    playChime();
  };

  const handleUpdateServicePrice = (id, newPrice) => {
    const val = Math.max(0, parseInt(newPrice, 10) || 0);
    const nextList = shopServicesList.map(s => s.id === id ? { ...s, price: val } : s);
    saveServicesList(nextList);
  };

  const handleUpdateServiceDuration = (id, newDuration) => {
    const val = Math.max(1, Math.min(240, parseInt(newDuration, 10) || 1));
    const nextList = shopServicesList.map(s => s.id === id ? { ...s, duration: val } : s);
    saveServicesList(nextList);
  };

  const handleToggleService = (id) => {
    const nextList = shopServicesList.map(s => s.id === id ? { ...s, active: !s.active } : s);
    saveServicesList(nextList);
  };

  const handleDeleteService = (id) => {
    const nextList = shopServicesList.filter(s => s.id !== id);
    saveServicesList(nextList);
    setServiceFeedbackMsg('🗑️ Service removed from rate card.');
    setTimeout(() => setServiceFeedbackMsg(''), 3000);
  };

  const handleResetServicesToCategory = () => {
    const catKey = detectCategoryKey(activeShop);
    const defaults = CATEGORY_DEFAULT_SERVICES[catKey] || CATEGORY_DEFAULT_SERVICES.SALON;
    saveServicesList(defaults);
    setServiceFeedbackMsg(`🔄 Rate card reset to ${catKey} market defaults!`);
    setTimeout(() => setServiceFeedbackMsg(''), 3000);
    playChime();
  };

  // BRD FR-704 / FR-402: WhatsApp Turn Alert Helper Functions
  const getWhatsAppMessageText = (customer, preset = 'CALLING_SOON') => {
    if (!customer) return '';
    const shopName = activeShop?.name || 'Our Store';
    const name = customer.customerName || 'Customer';
    const token = customer.tokenNumber || 'AK-01';
    const peopleAhead = customer.waitAhead ?? 0;
    const waitMin = customer.estWaitMin ?? 10;

    const tokenOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://skipq.in';

    switch (preset) {
      case 'CALLING_SOON':
        return `Hello ${name}! 🙏\n\nYour *Token #${token}* at *${shopName}* is coming up soon (Only ${peopleAhead} ahead of you, ~${waitMin} min).\n\nPlease proceed towards the counter.\n\nView Live Pass: ${tokenOrigin}/tokens\n- Powered by SkipQ`;
      case 'SERVING_NOW':
        return `Hello ${name}! 🔔\n\nYour *Token #${token}* at *${shopName}* is being served now! Please step up to the counter.\n- Powered by SkipQ`;
      case 'ABSENT_RECALL':
        return `Hello ${name}! ⚠️\n\nYour *Token #${token}* was called at *${shopName}*, but you were not present. Your token is on a 10-minute grace hold. Please contact the counter immediately!\n- Powered by SkipQ`;
      case 'DELAY_NOTICE':
        return `Hello ${name}! ⏳\n\nServices at *${shopName}* are experiencing a slight delay. Your *Token #${token}* is estimated in ~${waitMin + 10} minutes. Thank you for your patience.\n- Powered by SkipQ`;
      default:
        return whatsappCustomText || `Hello ${name}! Counter update from *${shopName}* regarding Token #${token}.`;
    }
  };

  const handleOpenWhatsAppModal = (customer, defaultPreset = 'CALLING_SOON') => {
    setWhatsappTargetCustomer(customer);
    setWhatsappMessagePreset(defaultPreset);
    setWhatsappCustomText(getWhatsAppMessageText(customer, defaultPreset));
    setWhatsappModalOpen(true);
  };

  const handleDirectWhatsAppSend = (customer, preset = 'CALLING_SOON', customTextOverride = null) => {
    if (!customer?.customerPhone || customer.customerPhone === 'Offline') return;
    const cleanPhone = customer.customerPhone.replace(/\D/g, '').slice(-10);
    const msg = customTextOverride || getWhatsAppMessageText(customer, preset);
    const url = `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(msg)}`;

    // Mark timestamp in state
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setWhatsappSentMap(prev => ({
      ...prev,
      [customer.tokenNumber]: timeStr
    }));
    setAnnouncementMsg(`💬 WhatsApp alert sent to ${customer.customerName} (${customer.tokenNumber})!`);
    playChime();

    // Open WhatsApp
    window.open(url, '_blank');
  };

  // Play browser chime
  const playChime = () => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15); // A5
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
    } catch (e) { }
  };

  // Preload browser speech voices so natural Indian female voice is ready immediately
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.getVoices();
    const onVoices = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
  }, []);

  // Voice Announcement using Web Speech API: natural Indian female receptionist voice
  const speakAnnouncement = (tokenNum, name, counterName) => {
    if (!soundEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const rawNum = String(tokenNum || '').replace(/\D/g, '');
      const cleanTokenNum = rawNum ? String(parseInt(rawNum, 10)) : String(tokenNum || '').replace('#', '').trim();

      const strippedName = String(name || '')
        .replace(/\(#?\d+\/\d+\)/gi, '')
        .replace(/\(Party of \d+\)/gi, '')
        .trim();
      const lowerName = strippedName.toLowerCase();
      const isGenericName = !strippedName ||
        lowerName === 'walk-in guest' ||
        lowerName === 'walkin guest' ||
        lowerName === 'customer' ||
        lowerName === 'guest' ||
        lowerName.startsWith('token ');

      const rawCounter = String(counterName || servingToken?.assignedStation?.name || 'Counter 1').trim();
      const chairMatch = rawCounter.match(/^chair\s*#?\s*(\d+)$/i);
      const counterMatch = rawCounter.match(/^counter\s*#?\s*(\d+)$/i);

      const voices = window.speechSynthesis.getVoices() || [];
      const maleHints = ['prabhat', 'madhur', 'hemant', 'ravi', 'rishabh', 'david', 'mark', 'male'];
      const isNotMale = (v) => !maleHints.some((m) => (v.name || '').toLowerCase().includes(m));
      const femaleIndianHints = ['swara', 'neerja', 'heera', 'kalpana', 'lekha', 'veena', 'kanya', 'google हिन्दी', 'hindi'];

      const selectedVoice =
        voices.find((v) => femaleIndianHints.some((h) => (v.name || '').toLowerCase().includes(h)) && isNotMale(v)) ||
        voices.find((v) => (v.lang || '').toLowerCase() === 'hi-in' && isNotMale(v)) ||
        voices.find((v) => (v.lang || '').toLowerCase() === 'en-in' && isNotMale(v)) ||
        voices.find((v) => (v.name || '').toLowerCase().includes('female') || (v.name || '').toLowerCase().includes('zira') || (v.name || '').toLowerCase().includes('aria') || (v.name || '').toLowerCase().includes('samantha')) ||
        null;

      const isHindiVoice = selectedVoice && (
        (selectedVoice.lang || '').toLowerCase().startsWith('hi') ||
        (selectedVoice.name || '').toLowerCase().includes('हिन्दी') ||
        (selectedVoice.name || '').toLowerCase().includes('swara')
      );

      let text = '';
      if (isHindiVoice) {
        const destHi = chairMatch
          ? `चेयर नंबर ${chairMatch[1]}`
          : counterMatch
            ? `काउंटर नंबर ${counterMatch[1]}`
            : rawCounter.toLowerCase().includes('cashier')
              ? 'कैशियर डेस्क'
              : rawCounter;
        const callerHi = isGenericName
          ? `टोकन नंबर ${cleanTokenNum}`
          : `${strippedName}, टोकन नंबर ${cleanTokenNum}`;
        text = `${callerHi}, कृपया ${destHi} पर आ जाइए।`;
      } else {
        const destEn = chairMatch
          ? `Chair number ${chairMatch[1]}`
          : counterMatch
            ? `Counter number ${counterMatch[1]}`
            : rawCounter;
        const callerEn = isGenericName
          ? `Token number ${cleanTokenNum}`
          : `${strippedName}, Token number ${cleanTokenNum}`;
        text = `${callerEn}, please aap ${destEn} par aa jayein.`;
      }

      const utterance = new SpeechSynthesisUtterance(text);
      if (selectedVoice) {
        utterance.voice = selectedVoice;
        utterance.lang = selectedVoice.lang || (isHindiVoice ? 'hi-IN' : 'en-IN');
      } else {
        utterance.lang = 'en-IN';
      }
      utterance.rate = 0.94;
      utterance.pitch = 1.08;
      window.speechSynthesis.speak(utterance);
    } catch (e) { }
  };

  // Toggle Voice & Chime Sound with persistence & feedback
  const toggleSound = () => {
    const nextVal = !soundEnabled;
    setSoundEnabled(nextVal);
    if (typeof window !== 'undefined') {
      localStorage.setItem('ak_merchant_sound_enabled', String(nextVal));
    }
    if (nextVal) {
      playChime();
      setAnnouncementMsg('🔊 Voice Calling & Chime Unmuted (Active)');
    } else {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setAnnouncementMsg('🔇 Voice Calling & Chime Muted (Quiet Mode)');
    }
    setTimeout(() => setAnnouncementMsg(''), 3500);
  };

  // Re-announce current serving token
  const handleRepeatCall = () => {
    if (!servingToken) return;
    if (!soundEnabled) {
      setAnnouncementMsg('⚠️ Audio is currently MUTED. Click the Voice button in the header to Unmute.');
      setTimeout(() => setAnnouncementMsg(''), 4000);
      return;
    }
    playChime();
    const custFullName = servingToken.customerName && servingToken.customerName !== 'Customer'
      ? servingToken.customerName
      : `Token ${servingToken.tokenNumber}`;
    const targetDesk = servingToken.assignedStation?.name || 'Counter 1';
    speakAnnouncement(servingToken.tokenNumber, custFullName, targetDesk);
    setAnnouncementMsg(`📢 Re-calling: ${custFullName} to ${targetDesk}`);
    setTimeout(() => setAnnouncementMsg(''), 3500);
  };

  // BRD FR-709: Multi-Station / Multi-Counter Operations Handlers
  const saveStationsList = (updated) => {
    lastStationEditRef.current = Date.now();
    stationsListRef.current = updated;
    setStationsList(updated);
    if (!activeShop || typeof window === 'undefined') return;
    try {
      localStorage.setItem(getStationsStorageKey(activeShop), JSON.stringify(updated));
      window.dispatchEvent(new Event('storage'));
    } catch (e) { }
    if (activeShop.id && String(activeShop.id).includes('-')) {
      shopApi.updateStations(activeShop.id, updated).then(() => {
        lastStationEditRef.current = Date.now();
      }).catch(() => { });
    }
  };

  const saveReadyForBillingList = (updated) => {
    setReadyForBillingList(updated);
    if (!activeShop || typeof window === 'undefined') return;
    try {
      localStorage.setItem(getBillingQueueStorageKey(activeShop), JSON.stringify(updated));
      window.dispatchEvent(new Event('storage'));
    } catch (e) { }
  };

  // Shopkeeper manually assigns current serving customer to a specific counter/chair from the Green Card
  const handleAssignStationToServingToken = (station, targetToken = null) => {
    const token = targetToken || servingToken;
    if (!token) return;

    // Strict Busy Protection: Cannot assign to a chair that is occupied by another customer!
    if (station.currentToken && !isTokenMatch(station.currentToken, token)) {
      alert(`⚠️ ${station.name} is currently busy! ${station.currentToken.customerName || 'Customer'} (#${station.currentToken.tokenNumber}) is already seated here.\n\nPlease choose another Free 🟢 chair or mark this chair's service as Done first.`);
      return;
    }

    const previousStationName = token.assignedStation?.name || token.assignedStation;
    const isReassignment = previousStationName && previousStationName !== station.name;

    const tokenWithStation = {
      ...token,
      assignedStation: {
        id: station.id,
        name: station.name,
        staffName: station.staffName,
        role: station.role
      }
    };

    // Once dispatched to chair, clear desk servingToken so desk becomes empty & ready for next customer
    setServingToken(null);
    setCounterSeconds(0);

    // Update stationsList:
    // 1. Assign this token to target station
    // 2. Free up any previous station this token was assigned to (Seamless Reassign)
    const updatedStations = stationsList.map(s => {
      if (s.id === station.id) {
        return {
          ...s,
          currentToken: tokenWithStation,
          timerSeconds: isReassignment ? (s.timerSeconds || 0) : 0
        };
      }
      if (s.currentToken && isTokenMatch(s.currentToken, token)) {
        return {
          ...s,
          currentToken: null,
          timerSeconds: 0
        };
      }
      return s;
    });

    saveStationsList(updatedStations);
    syncWithCustomerStorage(tokenWithStation);

    // Announce via speech: Customer full name + please proceed to counter
    const custFullName = token.customerName && token.customerName !== 'Customer'
      ? token.customerName
      : `Token ${token.tokenNumber}`;
    speakAnnouncement(token.tokenNumber, custFullName, station.name);

    if (isReassignment) {
      setAnnouncementMsg(`🔀 Reassigned ${custFullName} from ${previousStationName} to ${station.name}`);
    } else {
      setAnnouncementMsg(`🪑 Assigned ${custFullName} to ${station.name} (${station.staffName})`);
    }
    setTimeout(() => setAnnouncementMsg(''), 4000);
  };

  // Dispatches current customer (servingToken or next waiting customer) directly to a free station/counter
  const handleSendCustomerToStation = (station) => {
    if (!station) return;
    if (station.currentToken) {
      alert(`⚠️ ${station.name} is currently busy! ${station.currentToken.customerName || 'Customer'} (#${station.currentToken.tokenNumber}) is already seated here.\n\nPlease mark their service as Done first or choose another Free 🟢 chair.`);
      return;
    }
    if (servingToken) {
      handleAssignStationToServingToken(station);
    } else if (waitingQueue.length > 0) {
      handleCallNextForStation(station.id, waitingQueue[0]);
    } else {
      alert('There are no customers in the queue to send to the counter.');
    }
  };

  // Reassign / Move a customer from one station to another available station
  const handleReassignStation = (fromStationId, toStationId) => {
    const fromStation = stationsList.find(s => s.id === fromStationId);
    const toStation = stationsList.find(s => s.id === toStationId);
    if (!fromStation || !toStation) return;
    if (!fromStation.currentToken) {
      alert(`There is no active customer at ${fromStation.name} to transfer.`);
      return;
    }
    if (toStation.currentToken) {
      alert(`⚠️ ${toStation.name} is currently busy (#${toStation.currentToken.tokenNumber} ${toStation.currentToken.customerName || 'Customer'}). Please choose an empty (Free 🟢) chair.`);
      return;
    }

    const movingToken = {
      ...fromStation.currentToken,
      assignedStation: {
        id: toStation.id,
        name: toStation.name,
        staffName: toStation.staffName,
        role: toStation.role
      }
    };

    const updatedStations = stationsList.map(s => {
      if (s.id === fromStationId) {
        return {
          ...s,
          currentToken: null,
          timerSeconds: 0
        };
      }
      if (s.id === toStationId) {
        return {
          ...s,
          currentToken: movingToken,
          timerSeconds: fromStation.timerSeconds || 0
        };
      }
      return s;
    });

    saveStationsList(updatedStations);
    if (servingToken && isTokenMatch(servingToken, movingToken)) {
      setServingToken(movingToken);
    }
    syncWithCustomerStorage(movingToken);

    const custFullName = movingToken.customerName || `Token ${movingToken.tokenNumber}`;
    speakAnnouncement(movingToken.tokenNumber, custFullName, toStation.name);
    setAnnouncementMsg(`🔀 Reassigned ${custFullName} from ${fromStation.name} to ${toStation.name}`);
    setTimeout(() => setAnnouncementMsg(''), 4500);
  };

  const handleToggleStationActive = (stationId) => {
    const target = stationsList.find(s => s.id === stationId);
    if (target?.active && target?.currentToken) {
      alert(`⚠️ ${target.name} is currently serving a customer. Complete or transfer the customer first before locking this chair.`);
      return;
    }
    const updated = stationsList.map(s => s.id === stationId ? { ...s, active: !s.active } : s);
    saveStationsList(updated);
  };

  const handleUpdateStationStaff = (stationId, staffName) => {
    const updated = stationsList.map(s => s.id === stationId ? { ...s, staffName } : s);
    saveStationsList(updated);
  };

  const handleDeleteStation = (stationId) => {
    if (stationsList.length <= 1) {
      alert('You must have at least one station or counter.');
      return;
    }
    const updated = stationsList.filter(s => s.id !== stationId);
    saveStationsList(updated);
    setStationFeedbackMsg('🗑️ Station removed successfully.');
    setTimeout(() => setStationFeedbackMsg(''), 3000);
  };

  const handleAddStation = (e) => {
    e.preventDefault();
    if (!newStationName.trim()) {
      alert('Please enter a station or counter name (e.g. Chair #4, Chamber #2).');
      return;
    }
    const newStation = {
      id: `st-${Date.now()}`,
      name: newStationName.trim(),
      staffName: newStationStaff.trim() || 'Assigned Staff',
      role: newStationRole.trim() || 'Service Specialist',
      active: true,
      currentToken: null,
      timerSeconds: 0,
      totalServedToday: 0
    };
    const updated = [...stationsList, newStation];
    saveStationsList(updated);
    setNewStationName('');
    setNewStationStaff('');
    setNewStationRole('');
    setStationFeedbackMsg(`✅ Added ${newStation.name} successfully!`);
    setTimeout(() => setStationFeedbackMsg(''), 3500);
  };

  const handleResetStationsToCategory = () => {
    if (confirm('Reset all stations to industry category defaults? Any custom stations will be restored.')) {
      const catKey = detectCategoryKey(activeShop);
      const defaults = CATEGORY_DEFAULT_STATIONS[catKey] || CATEGORY_DEFAULT_STATIONS.SALON;
      saveStationsList(defaults);
      setStationFeedbackMsg(`🔄 Stations reset to ${catKey} market defaults!`);
      setTimeout(() => setStationFeedbackMsg(''), 3500);
    }
  };

  const handleCallNextForStation = (stationId, targetToken = null) => {
    const station = stationsList.find(s => s.id === stationId);
    if (!station) return;
    if (!station.active) {
      alert(`${station.name} is currently inactive or on leave.`);
      return;
    }

    // STRICT BUSY GUARD: If chair is already busy, NEVER bump or overwrite!
    if (station.currentToken) {
      alert(`⚠️ ${station.name} is currently busy! ${station.currentToken.customerName || 'Customer'} (#${station.currentToken.tokenNumber}) is already seated here.\n\nPlease complete their service/bill first or choose another Free 🟢 chair.`);
      return;
    }

    const tokenToCall = targetToken || waitingQueue[0];
    if (!tokenToCall) {
      alert('No more customers currently waiting in the queue.');
      return;
    }

    playChime();

    const nextToken = tokenToCall;
    const remaining = waitingQueue.filter(item => !isTokenMatch(item, nextToken)).map((item, idx) => ({
      ...item,
      waitAhead: idx + 1,
      estWaitMin: (idx + 1) * (activeShop?.avgWaitMin || 12)
    }));
    setWaitingQueue(remaining);

    const prevStationToken = station.currentToken || null;
    const todayDate = new Date().toISOString().slice(0, 10);

    const tokenWithStation = {
      ...nextToken,
      status: 'SERVING',
      assignedStation: {
        id: station.id,
        name: station.name,
        staffName: station.staffName,
        role: station.role
      }
    };

    const updated = stationsList.map(s => {
      if (s.id === stationId) {
        return {
          ...s,
          currentToken: tokenWithStation,
          timerSeconds: 0,
          totalServedToday: prevStationToken ? (s.totalServedToday || 0) + 1 : (s.totalServedToday || 0)
        };
      }
      // Remove from any other station so token never duplicates
      if (s.currentToken && isTokenMatch(s.currentToken, tokenWithStation)) {
        return {
          ...s,
          currentToken: null,
          timerSeconds: 0
        };
      }
      return s;
    });
    saveStationsList(updated);

    // Clear main desk servingToken so it does not stay stuck when customer is at chair
    setServingToken(null);
    setCounterSeconds(0);

    updateRecordInHistory(activeShop, {
      id: nextToken.id || `token-${nextToken.tokenNumber}`,
      tokenNumber: nextToken.tokenNumber,
      customerName: nextToken.customerName,
      customerPhone: nextToken.customerPhone || 'Offline',
      groupSize: nextToken.groupSize || 1,
      service: nextToken.service || 'General Service',
      date: todayDate,
      hour: new Date().getHours(),
      status: 'SERVING',
      waitMin: nextToken.estWaitMin || 0,
      assignedStation: station.name
    });

    // Advance backend FIFO queue ONLY IF targetToken is the very first waiting customer
    const isFirstInQueue = !targetToken || (waitingQueue.length > 0 && isTokenMatch(targetToken, waitingQueue[0]));
    if (isFirstInQueue && activeShop?.id) {
      queueApi.callNext(activeShop.id).catch(() => { });
    }

    const custFullName = nextToken.customerName && nextToken.customerName !== 'Customer'
      ? nextToken.customerName
      : `Token ${nextToken.tokenNumber}`;
    speakAnnouncement(nextToken.tokenNumber, custFullName, station.name);

    syncWithCustomerStorage(tokenWithStation, prevStationToken);

    // Instant cross-tab & device ring alert broadcast
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('ak_last_called_token', JSON.stringify({
          id: nextToken.id,
          tokenNumber: nextToken.tokenNumber,
          customerName: custFullName,
          customerPhone: nextToken.customerPhone,
          stationName: station.name,
          timestamp: Date.now()
        }));
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }
    }

    setAnnouncementMsg(`🪑 Calling ${custFullName} to ${station.name}`);
    setTimeout(() => setAnnouncementMsg(''), 4500);
  };

  // Counter / Chair staff action: Complete service at chair and send customer to Main Owner Cashier Desk
  const handleCompleteServiceAtStation = (stationId) => {
    const station = stationsList.find(s => s.id === stationId);
    if (!station || !station.currentToken) return;

    const completedCust = station.currentToken;
    const durationMins = Math.max(1, Math.floor((station.timerSeconds || 0) / 60));
    const nowDate = new Date();
    const todayKey = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
    const parsedSvc = parseServiceDetails(completedCust.service || completedCust.customerPurpose);
    const earnedAmt = (parsedSvc.items || []).reduce((sum, it) => {
      const m = String(it).match(/₹\s*(\d+(?:,\d+)*)/);
      return sum + (m ? Number(m[1].replace(/,/g, '')) || 0 : 0);
    }, 0);
    const histEntry = {
      id: completedCust.id || `hist-${Date.now()}`,
      tokenNumber: completedCust.tokenNumber,
      customerName: completedCust.customerName || 'Walk-in Guest',
      customerPhone: completedCust.customerPhone || '',
      services: parsedSvc.items && parsedSvc.items.length > 0 ? parsedSvc.items : ['General Service'],
      serviceText: (parsedSvc.items || []).join(', ') || 'General Service',
      amount: earnedAmt,
      durationSec: station.timerSeconds || 0,
      completedAt: nowDate.toISOString(),
      dateKey: todayKey,
      chairId: station.id,
      chairName: station.name
    };

    // 1. Clear station & mark Free 🟢 + record history/metrics
    const updatedStations = stationsList.map(st => {
      if (st.id === stationId) {
        const prevMetrics = st.dailyMetrics || {};
        const dayMetric = prevMetrics[todayKey] || { workSeconds: 0, breakSeconds: 0, earned: 0, served: 0 };
        const prevHist = Array.isArray(st.recentHistory) ? st.recentHistory : [];
        return {
          ...st,
          currentToken: null,
          timerSeconds: 0,
          totalServedToday: (st.totalServedToday || 0) + 1,
          dailyMetrics: {
            ...prevMetrics,
            [todayKey]: {
              ...dayMetric,
              workSeconds: (Number(dayMetric.workSeconds) || 0) + (Number(st.timerSeconds) || 0),
              earned: (Number(dayMetric.earned) || 0) + earnedAmt,
              served: (Number(dayMetric.served) || 0) + 1
            }
          },
          recentHistory: [histEntry, ...prevHist].slice(0, 120)
        };
      }
      return st;
    });
    saveStationsList(updatedStations);

    // 2. Add customer to readyForBillingList (Cashier Queue)
    const billingToken = {
      ...completedCust,
      stationCompletedFrom: station.name,
      staffName: station.staffName || '',
      completedAtTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      serviceDurationMins: durationMins
    };

    const nextBillingQueue = [...readyForBillingList.filter(t => !isTokenMatch(t, completedCust)), billingToken];
    saveReadyForBillingList(nextBillingQueue);

    // If main owner desk doesn't have an active servingToken, stage this customer for billing
    setServingToken(prev => {
      if (!prev || isTokenMatch(prev, completedCust)) return billingToken;
      return prev;
    });

    // 3. Audio & Voice Announcement
    if (soundEnabled) {
      playChime();
      const custFullName = completedCust.customerName && completedCust.customerName !== 'Customer'
        ? completedCust.customerName
        : `Token ${completedCust.tokenNumber}`;
      speakAnnouncement(completedCust.tokenNumber, custFullName, 'Cashier Desk');
    }

    setAnnouncementMsg(`✅ Service Complete at ${station.name}! ${completedCust.customerName || `Token ${completedCust.tokenNumber}`} sent to Owner Cashier Desk.`);
    setTimeout(() => setAnnouncementMsg(''), 4500);
  };

  const handleOpenStationBilling = (stationId) => {
    const station = stationsList.find(s => s.id === stationId);
    if (!station || !station.currentToken) return;
    openBillingModalWithTarget(station.currentToken, stationId);
  };

  const handleAnnounceStationToken = (stationId) => {
    const station = stationsList.find(s => s.id === stationId);
    if (!station || !station.currentToken) return;
    if (!soundEnabled) {
      setAnnouncementMsg('⚠️ Audio is currently MUTED. Click the Voice button in the header to Unmute.');
      setTimeout(() => setAnnouncementMsg(''), 4000);
      return;
    }
    playChime();
    const custFullName = station.currentToken.customerName && station.currentToken.customerName !== 'Customer'
      ? station.currentToken.customerName
      : `Token ${station.currentToken.tokenNumber}`;
    speakAnnouncement(station.currentToken.tokenNumber, custFullName, station.name);
    syncWithCustomerStorage(station.currentToken);
    setAnnouncementMsg(`📢 Re-announced: ${custFullName} to ${station.name}`);
    setTimeout(() => setAnnouncementMsg(''), 3500);
  };

  const handleMarkStationAbsent = (stationId) => {
    const station = stationsList.find(s => s.id === stationId);
    if (!station || !station.currentToken) return;
    const absToken = station.currentToken;
    const todayDate = new Date().toISOString().slice(0, 10);

    setAbsentList(prev => [
      {
        ...absToken,
        skippedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        stationName: station.name
      },
      ...prev
    ]);

    updateRecordInHistory(activeShop, {
      id: absToken.id || `token-${absToken.tokenNumber}`,
      tokenNumber: absToken.tokenNumber,
      customerName: absToken.customerName,
      customerPhone: absToken.customerPhone || 'Offline',
      groupSize: absToken.groupSize || 1,
      service: absToken.service || 'General Service',
      date: todayDate,
      hour: new Date().getHours(),
      status: 'NO_SHOW',
      skippedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      assignedStation: station.name
    });

    syncWithCustomerStorage(null, null, absToken);

    const updated = stationsList.map(s => s.id === stationId ? { ...s, currentToken: null, timerSeconds: 0 } : s);
    saveStationsList(updated);

    if (servingToken?.tokenNumber === absToken.tokenNumber) {
      setServingToken(null);
      setCounterSeconds(0);
    }

    setAnnouncementMsg(`Skipped & Marked Absent: ${absToken.customerName} (${absToken.tokenNumber}) from ${station.name}`);
    setTimeout(() => setAnnouncementMsg(''), 4500);
  };

  // BRD FR-712: Customer Khata / Udhaar Operations Handlers
  const saveKhataList = (updated) => {
    setKhataList(updated);
    if (!activeShop || typeof window === 'undefined') return;
    try {
      localStorage.setItem(getKhataStorageKey(activeShop), JSON.stringify(updated));
      window.dispatchEvent(new Event('storage'));
    } catch (e) { }
  };

  const recordKhataEntry = ({ customerName, customerPhone, amount, type, serviceOrReason, paymentMode, tokenNumber }) => {
    if (!amount || amount <= 0) return;
    const cleanPhone = (customerPhone || '').replace(/\D/g, '').slice(-10);
    const displayName = (customerName || 'Customer').trim();
    const todayIso = new Date().toISOString();

    setKhataList(prev => {
      let existingIdx = -1;
      if (cleanPhone) {
        existingIdx = prev.findIndex(c => c.customerPhone && c.customerPhone.replace(/\D/g, '').slice(-10) === cleanPhone);
      }
      if (existingIdx === -1 && displayName && displayName !== 'Customer') {
        existingIdx = prev.findIndex(c => c.customerName && c.customerName.toLowerCase() === displayName.toLowerCase());
      }

      let updatedList;
      if (existingIdx >= 0) {
        const existing = prev[existingIdx];
        const newBalance = type === 'CREDIT'
          ? (existing.totalPending || 0) + Number(amount)
          : Math.max(0, (existing.totalPending || 0) - Number(amount));

        const newTx = {
          id: `tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          date: todayIso,
          type,
          amount: Number(amount),
          balanceAfter: newBalance,
          serviceOrReason: serviceOrReason || (type === 'CREDIT' ? 'Store service/product credit' : 'Payment received'),
          paymentMode: paymentMode || (type === 'CREDIT' ? 'UDHAAR' : 'CASH'),
          tokenNumber: tokenNumber || '-'
        };

        const updatedCustomer = {
          ...existing,
          customerName: displayName !== 'Customer' ? displayName : existing.customerName,
          customerPhone: cleanPhone || existing.customerPhone,
          totalPending: newBalance,
          lastUpdated: todayIso,
          transactions: [newTx, ...(existing.transactions || [])]
        };

        updatedList = [...prev];
        updatedList[existingIdx] = updatedCustomer;
      } else {
        const initialBalance = type === 'CREDIT' ? Number(amount) : 0;
        const newTx = {
          id: `tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          date: todayIso,
          type,
          amount: Number(amount),
          balanceAfter: initialBalance,
          serviceOrReason: serviceOrReason || (type === 'CREDIT' ? 'Initial credit entry' : 'Payment received'),
          paymentMode: paymentMode || (type === 'CREDIT' ? 'UDHAAR' : 'CASH'),
          tokenNumber: tokenNumber || '-'
        };

        const newCustomer = {
          id: `kh-${Date.now()}`,
          customerName: displayName,
          customerPhone: cleanPhone || 'Offline',
          totalPending: initialBalance,
          lastUpdated: todayIso,
          transactions: [newTx]
        };

        updatedList = [newCustomer, ...prev];
      }

      if (activeShop && typeof window !== 'undefined') {
        try {
          localStorage.setItem(getKhataStorageKey(activeShop), JSON.stringify(updatedList));
          window.dispatchEvent(new Event('storage'));
        } catch (e) { }
      }
      return updatedList;
    });
  };

  const handleOpenKhataEntryModal = (customer, actionType = 'PAYMENT') => {
    setSelectedKhataCustomer(customer);
    setKhataEntryType(actionType);
    setKhataEntryAmount(actionType === 'PAYMENT' ? String(customer.totalPending || '') : '');
    setKhataEntryMode('CASH');
    setKhataEntryNotes('');
    setKhataModalOpen(true);
  };

  const handleSaveKhataTransaction = (e) => {
    e.preventDefault();
    if (!selectedKhataCustomer) return;
    const numAmt = Number(khataEntryAmount);
    if (!numAmt || numAmt <= 0) {
      alert('Please enter a valid amount greater than ₹0.');
      return;
    }

    recordKhataEntry({
      customerName: selectedKhataCustomer.customerName,
      customerPhone: selectedKhataCustomer.customerPhone,
      amount: numAmt,
      type: khataEntryType,
      serviceOrReason: khataEntryNotes.trim() || (khataEntryType === 'PAYMENT' ? `Payment received via ${khataEntryMode}` : 'Manual credit entry added'),
      paymentMode: khataEntryMode,
      tokenNumber: '-'
    });

    setKhataModalOpen(false);
    playChime();
    setKhataFeedbackMsg(
      khataEntryType === 'PAYMENT'
        ? `✅ Jama Recorded: ₹${numAmt} received from ${selectedKhataCustomer.customerName} [${khataEntryMode}]`
        : `✅ Credit Recorded: ₹${numAmt} added to ${selectedKhataCustomer.customerName}'s Khata`
    );
    setTimeout(() => setKhataFeedbackMsg(''), 4000);
  };

  const handleCreateNewKhataCustomer = (e) => {
    e.preventDefault();
    if (!newKhataName.trim()) {
      alert('Please enter customer name.');
      return;
    }
    const due = Math.max(0, Number(newKhataInitialDue) || 0);
    const cleanPhone = newKhataPhone.replace(/\D/g, '').slice(-10);

    recordKhataEntry({
      customerName: newKhataName.trim(),
      customerPhone: cleanPhone,
      amount: due > 0 ? due : 0.001,
      type: 'CREDIT',
      serviceOrReason: newKhataNotes.trim() || 'Account opened in Khata ledger',
      paymentMode: 'OPENING_BALANCE'
    });

    if (due === 0) {
      setKhataList(prev => {
        const updated = prev.map(c => (c.customerName === newKhataName.trim()) ? { ...c, totalPending: 0 } : c);
        saveKhataList(updated);
        return updated;
      });
    }

    setNewKhataName('');
    setNewKhataPhone('');
    setNewKhataInitialDue('');
    setNewKhataNotes('');
    setNewCustomerKhataModalOpen(false);
    playChime();
    setKhataFeedbackMsg(`✅ Customer account registered in Khata successfully!`);
    setTimeout(() => setKhataFeedbackMsg(''), 4000);
  };

  const handleSendWhatsAppKhataReminder = (customer) => {
    if (!customer) return;
    const cleanPhone = (customer.customerPhone || '').replace(/\D/g, '').slice(-10);
    if (!cleanPhone || cleanPhone.length < 10) {
      alert('Customer does not have a valid 10-digit mobile number saved.');
      return;
    }

    const shopName = activeShop?.name || 'Our Store';
    const custName = customer.customerName || 'Customer';
    const pendingAmt = customer.totalPending || 0;

    const message = `Hello ${custName}! 🙏\n\nThis is a friendly reminder from *${shopName}*. Your outstanding ledger balance is ₹${pendingAmt.toLocaleString('en-IN')}.\n\nPlease clear it at your earliest convenience via UPI or cash. Feel free to contact us for any queries.\n\nThank you! ✨\n— ${shopName}`;

    const encoded = encodeURIComponent(message);
    const waUrl = `https://wa.me/91${cleanPhone}?text=${encoded}`;
    window.open(waUrl, '_blank');
    setKhataFeedbackMsg(`📲 WhatsApp reminder prepared for ${custName} (+91 ${cleanPhone})`);
    setTimeout(() => setKhataFeedbackMsg(''), 4000);
  };

  const handleDownloadKhataCsv = () => {
    const rows = [
      ['Customer Name', 'Phone Number', 'Total Pending Due (INR)', 'Last Transaction Date', 'Last Transaction Details', 'Total Transactions'],
      ...khataList.map(c => [
        `"${(c.customerName || 'Customer').replace(/"/g, '""')}"`,
        c.customerPhone || 'Offline',
        c.totalPending !== undefined ? c.totalPending : 0,
        c.lastUpdated ? new Date(c.lastUpdated).toLocaleDateString('en-IN') : 'Recent',
        `"${((c.transactions && c.transactions[0]?.serviceOrReason) || 'Account opened').replace(/"/g, '""')}"`,
        c.transactions ? c.transactions.length : 0
      ])
    ];

    const csvContent = 'data:text/csv;charset=utf-8,' + rows.map(e => e.join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${activeShop?.slug || 'shop'}-customer-khata-ledger-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setKhataFeedbackMsg(`📥 Exported ${khataList.length} customer Khata ledger accounts to CSV.`);
    setTimeout(() => setKhataFeedbackMsg(''), 4000);
  };

  // BRD FR-711: Staff Attendance & Multi-Operator Operations Handlers
  const saveStaffList = (updated) => {
    setStaffList(updated);
    if (!activeShop || typeof window === 'undefined') return;
    try {
      localStorage.setItem(getStaffStorageKey(activeShop), JSON.stringify(updated));
      window.dispatchEvent(new Event('storage'));
    } catch (e) { }
  };

  const saveOwnerPin = (newPin) => {
    setOwnerMasterPin(newPin);
    if (!activeShop || typeof window === 'undefined') return;
    try {
      localStorage.setItem(getOwnerPinStorageKey(activeShop), newPin);
    } catch (e) { }
  };

  // Direct 1-Tap Attendance Punch & Operator Switching for Shopkeeper (No PIN friction)
  const handleDirectStaffAttendance = (staffMember, action = 'SWITCH') => {
    if (!staffMember) return;
    const nowTimeStr = getNowTimeStr();
    const staffId = staffMember.id;
    let feedback = '';

    const updated = staffList.map(st => {
      if (st.id === staffId) {
        if (action === 'CLOCK_IN') {
          feedback = `✅ ${st.name} ki Attendance CLOCK-IN lag gayi (${nowTimeStr}) - On Duty`;
          return { ...st, status: 'ON_DUTY', clockInTime: nowTimeStr, breakTime: null, clockOutTime: null };
        } else if (action === 'CLOCK_OUT') {
          feedback = `👋 ${st.name} ki Attendance CLOCK-OUT lag gayi (${nowTimeStr}) - Off Duty`;
          return { ...st, status: 'OFF_DUTY', clockOutTime: nowTimeStr };
        } else if (action === 'BREAK') {
          const isTakingBreak = st.status !== 'ON_BREAK';
          if (isTakingBreak) {
            feedback = `☕ ${st.name} break par chale gaye (${nowTimeStr})`;
            return { ...st, status: 'ON_BREAK', breakTime: nowTimeStr };
          } else {
            feedback = `⚡ ${st.name} break se wapas duty par aa gaye (${nowTimeStr})`;
            return { ...st, status: 'ON_DUTY', resumeTime: nowTimeStr, breakTime: null };
          }
        } else if (action === 'SWITCH') {
          feedback = `👤 Active counter operator ${st.name} set ho gaye (${nowTimeStr})`;
          return { ...st, status: 'ON_DUTY', clockInTime: st.clockInTime || nowTimeStr };
        }
      }
      return st;
    });

    saveStaffList(updated);
    const updatedStaff = updated.find(s => s.id === staffId);
    if (updatedStaff) {
      setActiveOperator(updatedStaff);
    }
    playChime();
    setStaffPinModalOpen(false);
    setStaffFeedbackMsg(feedback);
    setTimeout(() => setStaffFeedbackMsg(''), 4500);
  };

  const handleTriggerStaffPinModal = (staffMember, action = 'SWITCH') => {
    handleDirectStaffAttendance(staffMember, action);
  };

  const handleVerifyAndExecutePin = () => {
    if (pinTargetStaff) {
      handleDirectStaffAttendance(pinTargetStaff, pinAction);
    }
  };

  const handleAssignStaffToStation = (staffName, stationTarget, staffRole = 'Service Operator') => {
    const cleanTargetName = (staffName || '').trim();
    if (!cleanTargetName) return null;

    // Unassign this staff from any previous chair first
    let nextStations = stationsList.map(s =>
      (s.staffName || '').trim().toLowerCase() === cleanTargetName.toLowerCase()
        ? { ...s, staffName: '' }
        : s
    );

    if (stationTarget === 'NONE') {
      saveStationsList(nextStations);
      return null;
    }

    let chosenName = null;
    if (stationTarget === 'NEW') {
      const nextNum = nextStations.length + 1;
      const newSt = {
        id: `st-${Date.now().toString().slice(-4)}`,
        name: `Chair ${nextNum}`,
        staffName: cleanTargetName,
        role: staffRole || 'Service Operator',
        active: true,
        currentToken: null,
        timerSeconds: 0,
        totalServedToday: 0
      };
      nextStations = [...nextStations, newSt];
      chosenName = newSt.name;
    } else if (stationTarget === 'AUTO') {
      const freeUnassigned = nextStations.find(s => s.active && !(s.staffName || '').trim());
      if (freeUnassigned) {
        nextStations = nextStations.map(s =>
          s.id === freeUnassigned.id ? { ...s, staffName: cleanTargetName } : s
        );
        chosenName = freeUnassigned.name;
      } else {
        const nextNum = nextStations.length + 1;
        const newSt = {
          id: `st-${Date.now().toString().slice(-4)}`,
          name: `Chair ${nextNum}`,
          staffName: cleanTargetName,
          role: staffRole || 'Service Operator',
          active: true,
          currentToken: null,
          timerSeconds: 0,
          totalServedToday: 0
        };
        nextStations = [...nextStations, newSt];
        chosenName = newSt.name;
      }
    } else {
      const targetSt = nextStations.find(s => s.id === stationTarget);
      if (targetSt) {
        nextStations = nextStations.map(s =>
          s.id === stationTarget ? { ...s, staffName: cleanTargetName } : s
        );
        chosenName = targetSt.name;
      }
    }

    saveStationsList(nextStations);
    return chosenName;
  };

  const handleAddStaffMember = (e) => {
    e.preventDefault();
    if (!newStaffName.trim()) {
      alert('Please enter staff operator name.');
      return;
    }
    const cleanPin = (newStaffPin || '1234').trim().replace(/\D/g, '').slice(0, 4) || '1234';
    const cleanPhone = (newStaffPhone || '').replace(/\D/g, '').slice(-10);

    const newMember = {
      id: `stf-${Date.now().toString().slice(-4)}`,
      name: newStaffName.trim(),
      role: newStaffRole.trim() || 'Service Operator',
      phone: cleanPhone || '9876543210',
      pin: cleanPin,
      status: 'ON_DUTY',
      clockInTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      clockOutTime: null,
      servedCountToday: 0,
      revenueGeneratedToday: 0
    };

    const updated = [...staffList, newMember];
    saveStaffList(updated);
    setActiveOperator(newMember);
    const assignedChairName = handleAssignStaffToStation(newMember.name, newStaffStationId, newMember.role);

    setNewStaffName('');
    setNewStaffRole('');
    setNewStaffPhone('');
    setNewStaffPin('');
    setNewStaffStationId('AUTO');
    playChime();
    setStaffFeedbackMsg(
      assignedChairName
        ? `✅ Added "${newMember.name}" & assigned to ${assignedChairName}`
        : `✅ Added operator "${newMember.name}" with PIN ${newMember.pin}`
    );
    setTimeout(() => setStaffFeedbackMsg(''), 4000);
  };

  const handleDeleteStaffMember = (staffId) => {
    if (staffList.length <= 1) {
      alert('At least 1 staff operator must remain registered.');
      return;
    }
    const toRemove = staffList.find(s => s.id === staffId);
    if (!confirm(`Are you sure you want to remove ${toRemove?.name || 'this operator'}?`)) return;

    const updated = staffList.filter(s => s.id !== staffId);
    saveStaffList(updated);
    if (activeOperator?.id === staffId) {
      setActiveOperator(updated[0] || null);
    }
    setStaffFeedbackMsg(`🗑️ Removed operator: ${toRemove?.name}`);
    setTimeout(() => setStaffFeedbackMsg(''), 4000);
  };

  const handleDownloadStaffAttendanceCsv = () => {
    const rows = [
      ['Staff Name', 'Role', 'Status', 'Clock In Time', 'Clock Out Time', 'Customers Served Today', 'Revenue Generated Today (INR)', 'Contact Phone'],
      ...staffList.map(s => [
        `"${(s.name || '').replace(/"/g, '""')}"`,
        `"${(s.role || '').replace(/"/g, '""')}"`,
        s.status,
        s.clockInTime || 'Not punched',
        s.clockOutTime || '-',
        s.servedCountToday || 0,
        s.revenueGeneratedToday || 0,
        s.phone || '-'
      ])
    ];

    const csvContent = 'data:text/csv;charset=utf-8,' + rows.map(e => e.join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${activeShop?.slug || 'shop'}-staff-attendance-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setStaffFeedbackMsg(`📥 Exported attendance & cuts report for ${staffList.length} staff operators.`);
    setTimeout(() => setStaffFeedbackMsg(''), 4000);
  };

  // 1-Tap Clean Start: Purge all local dummy/test records for clean real-time verification
  const handleClearAllDummyData = () => {
    if (typeof window === 'undefined') return;
    if (!confirm('Kya aap sach me saara purana test / dummy data clear karke fresh real-time session start karna chahte hain?')) return;

    // Remove all local storage keys related to tokens, queue, history, khata, reviews
    localStorage.removeItem('ak_customer_tokens');
    localStorage.removeItem('ak_customer_history');
    if (activeShop) {
      localStorage.removeItem(getStorageKey(activeShop));
      localStorage.removeItem(getKhataStorageKey(activeShop));
      localStorage.removeItem(getReviewsStorageKey(activeShop));
      localStorage.removeItem(getStaffStorageKey(activeShop));
      localStorage.removeItem(getStationsStorageKey(activeShop));
      localStorage.removeItem(`ak_merchant_cap_${(activeShop.slug || 'shop').toLowerCase()}`);
      localStorage.removeItem(`ak_shop_break_${(activeShop.slug || 'shop').toLowerCase()}`);
      localStorage.removeItem(getBroadcastStorageKey(activeShop));
      localStorage.removeItem(getBillingQueueStorageKey(activeShop));
    }

    // Reset local component states to zero
    setWaitingQueue([]);
    setReadyForBillingList([]);
    setServingToken(null);
    setCompletedList([]);
    setAbsentList([]);
    setShopRecords([]);
    setKhataList([]);
    setReviewsList([]);
    setActiveBroadcast(null);
    setBreakRemainingSeconds(0);
    setShopStatus('OPEN');

    if (activeShop) {
      const freshStaff = loadShopStaff(activeShop);
      setStaffList(freshStaff);
      setActiveOperator(freshStaff[0] || null);
      const freshStations = loadShopStations(activeShop);
      setStationsList(freshStations);
    }

    window.dispatchEvent(new Event('storage'));
    playChime();
    setAnnouncementMsg('✨ All old test data deleted! Ready for clean real-time customer testing.');
    setTimeout(() => setAnnouncementMsg(''), 5000);
  };

  // Sync token state changes with customer localStorage
  const syncWithCustomerStorage = (nextServing, prevCompleted, nextAbsent, billDetails, remainingGroupToken) => {
    if (typeof window === 'undefined') return;
    try {
      const storedStr = localStorage.getItem('ak_customer_tokens');
      const list = storedStr ? JSON.parse(storedStr) : [];
      if (Array.isArray(list)) {
        const matchTarget = (t, target) => {
          if (!target) return false;
          if (t.id && target.id && String(t.id) === String(target.id)) return true;
          const cleanT = String(t.displayToken || t.tokenNumber || '').replace(/\D/g, '');
          const cleanTarget = String(target.displayToken || target.tokenNumber || '').replace(/\D/g, '');
          if (cleanT && cleanTarget) {
            if (cleanT === cleanTarget) return true;
            const nt = parseInt(cleanT, 10);
            const ntarget = parseInt(cleanTarget, 10);
            if (!isNaN(nt) && !isNaN(ntarget) && nt === ntarget) return true;
          }
          return false;
        };

        // When token(s) are completed, automatically move them to customer history
        const completedTargets = Array.isArray(prevCompleted)
          ? prevCompleted.filter(Boolean)
          : (prevCompleted ? [prevCompleted] : []);

        if (completedTargets.length > 0) {
          const matchingCompleted = list.filter(t => completedTargets.some(target => matchTarget(t, target)));
          if (matchingCompleted.length > 0) {
            const historyStr = localStorage.getItem('ak_customer_history');
            const historyList = historyStr ? JSON.parse(historyStr) : [];
            const newHistoryItems = matchingCompleted.map((t, idx) => ({
              ...t,
              status: 'COMPLETED',
              completedAt: new Date().toISOString(),
              duration: `${Math.max(1, Math.floor(counterSeconds / 60))} min`,
              amount: idx === 0 && billDetails?.amount !== undefined ? billDetails.amount : (idx === 0 ? (t.amount || 0) : 0),
              paymentMode: billDetails?.paymentMode || t.paymentMode || '-',
              serviceDetails: billDetails?.serviceDetails || t.customerPurpose || t.service,
              assignedStation: completedTargets[0]?.assignedStation || t.assignedStation || null,
              reviewed: false,
              shopName: activeShop?.name || t.shopName || 'Shop',
              shopId: activeShop?.id || t.shopId
            }));

            const updatedHistory = [...newHistoryItems, ...historyList.filter(h => !matchingCompleted.some(m => String(m.id) === String(h.id)))];
            localStorage.setItem('ak_customer_history', JSON.stringify(updatedHistory));
          }
        }

        // Keep remaining active tokens in ak_customer_tokens
        let remainingTokensList = list.filter(t => !completedTargets.some(target => matchTarget(t, target)));
        if (remainingGroupToken) {
          remainingTokensList = [remainingGroupToken, ...remainingTokensList.filter(t => !matchTarget(t, remainingGroupToken))];
        }

        const updated = remainingTokensList.map(t => {
          if (nextServing && matchTarget(t, nextServing)) {
            return {
              ...t,
              status: 'SERVING',
              peopleAhead: 0,
              estimatedWaitMin: 0,
              assignedStation: nextServing.assignedStation || t.assignedStation || null
            };
          }
          if (nextAbsent && matchTarget(t, nextAbsent)) {
            return {
              ...t,
              status: 'NO_SHOW',
              skippedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              assignedStation: nextAbsent.assignedStation || t.assignedStation || null
            };
          }
          return t;
        });

        localStorage.setItem('ak_customer_tokens', JSON.stringify(updated));
        window.dispatchEvent(new Event('storage'));
      }
    } catch (e) {
      console.warn('syncWithCustomerStorage error:', e);
    }
  };

  // Action: Call Next Token (Auto-inspects free counter/chair and dispatches)
  const handleCallNext = () => {
    if (waitingQueue.length === 0) {
      alert('No more customers currently waiting in the queue.');
      return;
    }

    // Auto-Assign: Pick lowest-numbered free counter / chair in ascending order
    const getStationOrder = (st) => {
      const m = String(st?.name || '').match(/\d+/);
      return m ? parseInt(m[0], 10) : 9999;
    };
    const freeStation = [...stationsList]
      .filter(s => s.active && !s.currentToken)
      .sort((a, b) => getStationOrder(a) - getStationOrder(b))[0];
    if (freeStation) {
      // Auto-dispatch next waiting customer directly to the free counter!
      handleCallNextForStation(freeStation.id, waitingQueue[0]);
      return;
    }

    // If multi-counter stations are active and all are currently busy:
    const activeStations = stationsList.filter(s => s.active);
    if (activeStations.length > 0 && activeStations.every(s => !!s.currentToken)) {
      alert('All service counters and stations are currently busy. Please mark an active station completed (Done & Bill) or assign directly.');
      return;
    }

    playChime();

    // Mark current serving as completed ONLY IF it was not assigned to an active station
    const prevServing = servingToken;
    const todayDate = new Date().toISOString().slice(0, 10);
    const durationMins = Math.max(1, Math.floor(counterSeconds / 60));
    const isServingAtStation = servingToken && stationsList.some(s => s.active && s.currentToken && isTokenMatch(s.currentToken, servingToken));

    if (servingToken && !isServingAtStation) {
      if (activeShop?.id && servingToken.id) {
        queueApi.completeToken(activeShop.id, servingToken.id).catch(() => { });
      }

      setCompletedList(prev => [
        {
          id: servingToken.id,
          tokenNumber: servingToken.tokenNumber,
          customerName: servingToken.customerName,
          completedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          duration: `${durationMins} min`,
          amount: 0,
          paymentMode: '-',
          service: servingToken.service || 'General Service'
        },
        ...prev
      ]);

      updateRecordInHistory(activeShop, {
        id: servingToken.id || `token-${servingToken.tokenNumber}`,
        tokenNumber: servingToken.tokenNumber,
        customerName: servingToken.customerName,
        customerPhone: servingToken.customerPhone || 'Offline',
        groupSize: servingToken.groupSize || 1,
        service: servingToken.service || 'General Service',
        date: todayDate,
        hour: new Date().getHours(),
        status: 'COMPLETED',
        completedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        durationMin: durationMins,
        amount: 0,
        paymentMode: '-'
      });
    }

    // Pop first from waiting queue
    const nextToken = waitingQueue[0];
    const remaining = waitingQueue.slice(1).map((item, idx) => ({
      ...item,
      waitAhead: idx + 1,
      estWaitMin: (idx + 1) * (activeShop?.avgWaitMin || 12)
    }));

    setServingToken(nextToken);
    setWaitingQueue(remaining);
    setCounterSeconds(0);

    // Advance backend queue status
    if (activeShop?.id) {
      queueApi.callNext(activeShop.id).catch(() => { });
    }

    updateRecordInHistory(activeShop, {
      id: nextToken.id || `token-${nextToken.tokenNumber}`,
      tokenNumber: nextToken.tokenNumber,
      customerName: nextToken.customerName,
      customerPhone: nextToken.customerPhone || 'Offline',
      groupSize: nextToken.groupSize || 1,
      service: nextToken.service || 'General Service',
      date: todayDate,
      hour: new Date().getHours(),
      status: 'SERVING',
      waitMin: nextToken.estWaitMin || 0
    });

    // Announce via speech (Customer full name + proceed to counter)
    const custFullName = nextToken.customerName && nextToken.customerName !== 'Customer'
      ? nextToken.customerName
      : `Token ${nextToken.tokenNumber}`;
    speakAnnouncement(nextToken.tokenNumber, custFullName, nextToken.assignedStation?.name || 'Counter 1');

    // Sync with customer storage
    syncWithCustomerStorage(nextToken, prevServing);

    setAnnouncementMsg(`Now Calling: Token ${nextToken.tokenNumber} (${nextToken.customerName})`);
    setTimeout(() => setAnnouncementMsg(''), 4500);
  };

  // Group Billing & Member Status Helpers
  const getTokenUid = (t) => String(t?.id || t?.tokenNumber || '');

  const getCleanGroupBaseName = (rawName) => {
    return (rawName || 'Customer')
      .replace(/\s*\(Party of \d+\)/gi, '')
      .replace(/\s*\(#?\d+\/\d+\)/gi, '')
      .replace(/\s*\(Companion #?\d+\)/gi, '')
      .replace(/\s*\(\d+ Remaining.*?\)/gi, '')
      .trim() || 'Customer';
  };

  const isRelatedGroupMember = (a, b) => {
    if (!a || !b) return false;
    if (a.groupId && b.groupId && a.groupId === b.groupId) return true;
    if (a.primaryTokenId && b.id && String(a.primaryTokenId) === String(b.id)) return true;
    if (b.primaryTokenId && a.id && String(b.primaryTokenId) === String(a.id)) return true;

    // Fallback for split walk-in group tokens like "Walk-in Guest (1/4)" & "(2/4)"
    const ma = String(a.customerName || '').match(/\(#?\d+\/(\d+)\)/);
    const mb = String(b.customerName || '').match(/\(#?\d+\/(\d+)\)/);
    if (ma && mb && ma[1] === mb[1] && Number(ma[1]) > 1) {
      const baseA = getCleanGroupBaseName(a.customerName).toLowerCase();
      const baseB = getCleanGroupBaseName(b.customerName).toLowerCase();
      if (baseA && baseA === baseB && (a.customerPhone || 'Offline') === (b.customerPhone || 'Offline')) {
        return true;
      }
    }
    return false;
  };

  const getTokenServiceSummary = (tok) => {
    if (!tok) return { cleanName: 'Customer', items: [], servicesText: '', estAmount: 0 };
    const parsed = parseCustomerAndServices(tok.customerName, tok.service);
    let estAmount = 0;
    if (parsed.totalCost) {
      const num = parseInt(parsed.totalCost.replace(/[^0-9]/g, ''), 10);
      if (!Number.isNaN(num)) estAmount = num;
    }
    if (estAmount === 0 && parsed.items.length > 0) {
      parsed.items.forEach(item => {
        const m = String(item).match(/₹\s*([0-9,]+)/);
        if (m) {
          const val = parseInt(m[1].replace(/,/g, ''), 10);
          if (!Number.isNaN(val)) estAmount += val;
        }
      });
    }
    const cleanItems = parsed.items.filter(Boolean);
    const servicesText = cleanItems.length > 0
      ? cleanItems.join(' + ')
      : (parsed.servicesString && parsed.servicesString !== 'General Service' ? parsed.servicesString : '');
    return { cleanName: parsed.cleanName, items: cleanItems, servicesText, estAmount };
  };

  const buildCombinedBillingFields = (tokens) => {
    const valid = (tokens || []).filter(Boolean);
    if (valid.length === 0) return { servicesText: '', totalAmount: 0 };
    const serviceParts = [];
    let totalAmount = 0;
    valid.forEach(tok => {
      const sum = getTokenServiceSummary(tok);
      totalAmount += sum.estAmount || 0;
      if (sum.servicesText) {
        if (valid.length > 1) {
          serviceParts.push(`${formatTokenNum(tok.tokenNumber)}: ${sum.servicesText}`);
        } else {
          serviceParts.push(sum.servicesText);
        }
      }
    });
    return {
      servicesText: serviceParts.join(' | '),
      totalAmount
    };
  };

  const extractTokenDurationMin = (tok, defaultPace = 15) => {
    if (!tok) return defaultPace;
    if (tok.serviceDurationMin && Number(tok.serviceDurationMin) > 0) {
      return Number(tok.serviceDurationMin);
    }
    const svcStr = String(tok.service || '');
    const totalDurMatch = svcStr.match(/Total:[^•]*•\s*~?(\d+)\s*m/i) || svcStr.match(/~(\d+)\s*m/i);
    if (totalDurMatch) {
      const val = parseInt(totalDurMatch[1], 10);
      if (!Number.isNaN(val) && val > 0) return val;
    }
    return defaultPace;
  };

  const recalculateQueueWaitTimes = (queueList, defaultPace) => {
    const pace = Number(defaultPace) || 12;
    let cumulativeAhead = 0;
    return (queueList || []).map((t, idx) => {
      const ownDur = extractTokenDurationMin(t, pace);
      const nextWait = idx === 0 ? ownDur : cumulativeAhead;
      cumulativeAhead += ownDur;
      return {
        ...t,
        serviceDurationMin: ownDur,
        waitAhead: idx,
        estWaitMin: nextWait,
        waitMin: nextWait
      };
    });
  };

  const applyCustomServicePriceAndTime = (targetTok, itemIndex, rawItemStr, priceVal, durationVal, alsoAddToRateCard = false, scopeMembers = null) => {
    if (!targetTok) return;
    const priceNum = Math.max(0, parseInt(String(priceVal || '0').replace(/[^0-9]/g, ''), 10) || 0);
    const durNum = Math.max(1, parseInt(String(durationVal || '15').replace(/[^0-9]/g, ''), 10) || 15);
    const cleanItemName = String(rawItemStr || 'Custom Service').replace(/\s*\(₹[^)]*\)\s*/g, '').replace(/\s*~?\d+m\s*/gi, '').trim() || 'Custom Service';

    const parsed = parseCustomerAndServices(targetTok.customerName, targetTok.service);
    const currentItems = parsed.items.length > 0 ? [...parsed.items] : [cleanItemName];
    const targetIdx = itemIndex >= 0 && itemIndex < currentItems.length ? itemIndex : 0;
    currentItems[targetIdx] = `${cleanItemName} (₹${priceNum})`;

    let newTotalAmt = 0;
    currentItems.forEach(it => {
      const m = String(it).match(/₹\s*([0-9,]+)/);
      if (m) newTotalAmt += parseInt(m[1].replace(/,/g, ''), 10) || 0;
    });

    const prevDur = extractTokenDurationMin(targetTok, activeShop?.avgWaitMin || 15);
    const prevCustomDur = Number(targetTok.customAddedDurationMin || 0);
    const nextTotalDur = Math.max(durNum, (currentItems.length <= 1 ? durNum : Math.max(prevDur - prevCustomDur, 0) + durNum));
    const updatedServiceStr = `Service: ${currentItems.join(', ')} • Total: ₹${newTotalAmt} • ~${nextTotalDur}m`;

    const targetUid = getTokenUid(targetTok);
    const patchTok = (t) => (getTokenUid(t) === targetUid
      ? { ...t, service: updatedServiceStr, serviceDurationMin: nextTotalDur, customAddedDurationMin: durNum }
      : t);

    // 1. Update Waiting Queue and auto-recalculate subsequent tokens' estWaitMin
    setWaitingQueue(prev => recalculateQueueWaitTimes(prev.map(patchTok), activeShop?.avgWaitMin || 12));

    // 2. Update Stations & Ready-for-Billing lists if token is already serving/ready
    setStationsList(prev => prev.map(st => st.currentToken ? { ...st, currentToken: patchTok(st.currentToken) } : st));
    setReadyForBillingList(prev => prev.map(patchTok));

    // 3. Update active billing state if billing modal is open for this token
    if (activeBillingCustomer && getTokenUid(activeBillingCustomer) === targetUid) {
      const updatedActive = patchTok(activeBillingCustomer);
      setActiveBillingCustomer(updatedActive);
    }
    if (Array.isArray(scopeMembers) && scopeMembers.length > 0) {
      const updatedMembers = scopeMembers.map(patchTok);
      const combined = buildCombinedBillingFields(updatedMembers);
      let extraTotal = 0;
      updatedMembers.forEach(m => {
        const uid = getTokenUid(m);
        (memberExtrasMap[uid] || []).forEach(ex => { extraTotal += Number(ex.price) || 0; });
      });
      setBillServices(combined.servicesText);
      setBillAmount(String((combined.totalAmount || 0) + extraTotal));
    }

    // 4. Persist to backend queue token if UUID exists
    if (targetTok.id && String(targetTok.id).includes('-') && queueApi.updateToken) {
      queueApi.updateToken(targetTok.id, { serviceName: updatedServiceStr }).catch(() => {});
    }

    // 5. Optional: Save to Rate Card so future customers see it with price & duration
    if (alsoAddToRateCard && cleanItemName.toLowerCase() !== 'general service') {
      const exists = shopServicesList.some(s => (s.name || '').trim().toLowerCase() === cleanItemName.toLowerCase());
      if (!exists) {
        saveServicesList([
          ...shopServicesList,
          { id: 'srv-custom-' + Date.now(), name: cleanItemName, price: priceNum, duration: durNum, active: true }
        ]);
      }
    }

    setAnnouncementMsg(`✅ "${cleanItemName}" set to ₹${priceNum} (~${durNum}m). Next tokens' wait times updated!`);
    playChime();
  };

  /**
   * Computes group readiness across Ready-for-Billing, Active Chairs, and Waiting Queue.
   * Ensures Full Group billing is only permitted when zero group members remain on a chair or in queue.
   */
  const getGroupBillingStatus = (targetToken, activeStationId = null) => {
    if (!targetToken) {
      return {
        readyMembers: [],
        chairMembers: [],
        waitingMembers: [],
        inProgressCount: 0,
        hasPendingMembers: false,
        isMergedGroupToken: false,
        totalGroupCount: 1,
        canFullGroupBill: false,
        isGroup: false
      };
    }

    const readyMembers = [];
    const pushUniqueReady = (tok) => {
      if (tok && !readyMembers.some(rm => isTokenMatch(rm, tok))) {
        readyMembers.push(tok);
      }
    };

    pushUniqueReady(targetToken);
    readyForBillingList.forEach(rb => {
      if (isRelatedGroupMember(rb, targetToken)) {
        pushUniqueReady(rb);
      }
    });

    const chairMembers = stationsList
      .filter(st =>
        st.currentToken &&
        st.id !== activeStationId &&
        !readyMembers.some(rm => isTokenMatch(rm, st.currentToken)) &&
        isRelatedGroupMember(st.currentToken, targetToken)
      )
      .map(st => ({ stationName: st.name, token: st.currentToken }));

    const waitingMembers = [];
    const pushUniqueWaiting = (tok) => {
      if (
        tok &&
        !readyMembers.some(rm => isTokenMatch(rm, tok)) &&
        !chairMembers.some(cm => isTokenMatch(cm.token, tok)) &&
        !waitingMembers.some(wm => isTokenMatch(wm, tok)) &&
        isRelatedGroupMember(tok, targetToken)
      ) {
        waitingMembers.push(tok);
      }
    };

    waitingQueue.forEach(pushUniqueWaiting);
    if (servingToken && !isCompletedToken(servingToken)) {
      pushUniqueWaiting(servingToken);
    }

    const inProgressCount = chairMembers.length + waitingMembers.length;
    const hasPendingMembers = inProgressCount > 0;
    const isMergedGroupToken = (targetToken.groupSize || 1) > 1;
    const parsedGroupTotalMatch = String(targetToken.customerName || '').match(/\(#?\d+\/(\d+)\)/);
    const parsedGroupTotal = parsedGroupTotalMatch ? parseInt(parsedGroupTotalMatch[1], 10) : 0;
    const totalGroupCount = Math.max(
      readyMembers.length + inProgressCount,
      targetToken.totalGroupSize || 0,
      parsedGroupTotal || 0,
      targetToken.groupSize || 1
    );
    const isGroup = readyMembers.length > 1 || hasPendingMembers || isMergedGroupToken || totalGroupCount > 1;
    const canFullGroupBill = !hasPendingMembers && (readyMembers.length > 1 || isMergedGroupToken);

    return {
      readyMembers,
      chairMembers,
      waitingMembers,
      inProgressCount,
      hasPendingMembers,
      isMergedGroupToken,
      totalGroupCount,
      canFullGroupBill,
      isGroup
    };
  };

  /**
   * Groups readyForBillingList items by group relationship so the billing bar & desk
   * display one consolidated entry per active group instead of scattered rows.
   */
  const groupReadyForBillingList = (readyList) => {
    const groups = [];
    (readyList || []).forEach(rb => {
      const existing = groups.find(g => g.members.some(m => isRelatedGroupMember(m, rb)));
      if (existing) {
        if (!existing.members.some(m => isTokenMatch(m, rb))) {
          existing.members.push(rb);
        }
      } else {
        groups.push({
          key: getTokenUid(rb),
          primaryToken: rb,
          members: [rb]
        });
      }
    });

    return groups.map(g => {
      const status = getGroupBillingStatus(g.primaryToken, null);
      const totalEstAmount = g.members.reduce((sum, m) => sum + getTokenServiceSummary(m).estAmount, 0);
      const baseName = getCleanGroupBaseName(g.primaryToken.customerName);
      const tokenLabels = g.members.map(m => formatTokenNum(m.tokenNumber)).join(', ');
      return {
        ...g,
        status,
        totalEstAmount,
        baseName,
        tokenLabels
      };
    });
  };

  const syncBillTotalsFromExtras = (nextExtrasMap, membersList) => {
    const valid = (membersList || []).filter(Boolean);
    if (valid.length === 0) return;
    const serviceParts = [];
    let totalAmount = 0;

    valid.forEach(tok => {
      const uid = getTokenUid(tok);
      const sum = getTokenServiceSummary(tok);
      const extras = Array.isArray(nextExtrasMap?.[uid]) ? nextExtrasMap[uid] : [];
      const extraTotal = extras.reduce((acc, ex) => acc + (Number(ex.price) || 0), 0);
      totalAmount += (sum.estAmount || 0) + extraTotal;

      const baseItems = sum.items.filter(it => it && it.toLowerCase() !== 'general service');
      const extraLabels = extras.map(ex => `${ex.name}${Number(ex.price) > 0 ? ` (₹${ex.price})` : ''}`);
      const allLabels = [...baseItems, ...extraLabels];
      const memberText = allLabels.length > 0 ? allLabels.join(' + ') : (sum.servicesText || '');
      if (memberText) {
        if (valid.length > 1) {
          serviceParts.push(`${formatTokenNum(tok.tokenNumber)}: ${memberText}`);
        } else {
          serviceParts.push(memberText);
        }
      }
    });

    setBillServices(serviceParts.join(' | '));
    const amtStr = totalAmount > 0 ? String(totalAmount) : '';
    setBillAmount(amtStr);
    setBillPaidAmount(amtStr);
  };

  const applyScopeToBillFields = (scope, targetToken, readyMembers, partialIds) => {
    let selectedTokens = [targetToken];
    if (scope === 'GROUP') {
      selectedTokens = readyMembers.length > 0 ? readyMembers : [targetToken];
    } else if (scope === 'PARTIAL' && readyMembers.length > 1) {
      const idSet = new Set(partialIds || []);
      selectedTokens = readyMembers.filter(m => idSet.has(getTokenUid(m)));
    }
    setMemberExtrasMap({});
    setActiveBillingMemberUid(selectedTokens[0] ? getTokenUid(selectedTokens[0]) : '');
    const { servicesText, totalAmount } = buildCombinedBillingFields(selectedTokens);
    setBillServices(servicesText);
    const amtStr = totalAmount > 0 ? String(totalAmount) : '';
    setBillAmount(amtStr);
    setBillPaidAmount(amtStr);
    setExtraSelectedServiceIds([]);
  };

  const handleAddRateCardService = (srv, isLockedPrebooked = false, scopeMembers = []) => {
    if (isLockedPrebooked) return;
    const price = Number(srv?.price) || 0;
    const targetUids = activeBillingMemberUid === 'ALL' && scopeMembers.length > 0
      ? scopeMembers.map(getTokenUid)
      : [activeBillingMemberUid || (scopeMembers[0] ? getTokenUid(scopeMembers[0]) : 'default')];

    const nextMap = { ...memberExtrasMap };
    const firstUid = targetUids[0];
    const firstList = Array.isArray(nextMap[firstUid]) ? nextMap[firstUid] : [];
    const shouldRemove = firstList.some(ex => ex.id === srv.id || ex.name.toLowerCase() === srv.name.toLowerCase());

    targetUids.forEach((uid) => {
      const curr = Array.isArray(nextMap[uid]) ? nextMap[uid] : [];
      if (shouldRemove) {
        nextMap[uid] = curr.filter(ex => ex.id !== srv.id && ex.name.toLowerCase() !== srv.name.toLowerCase());
      } else {
        const exists = curr.some(ex => ex.id === srv.id || ex.name.toLowerCase() === srv.name.toLowerCase());
        nextMap[uid] = exists ? curr : [...curr, { id: srv.id, name: srv.name, price }];
      }
    });

    setMemberExtrasMap(nextMap);
    setExtraSelectedServiceIds((nextMap[firstUid] || []).map(ex => ex.id));
    if (scopeMembers.length > 0) {
      syncBillTotalsFromExtras(nextMap, scopeMembers);
    }
  };

  const handleAddCustomExtraService = (scopeMembers = []) => {
    const name = customExtraService.trim();
    const amt = Math.max(0, Number(customExtraAmount) || 0);
    if (!name && amt <= 0) return;

    const targetUids = activeBillingMemberUid === 'ALL' && scopeMembers.length > 0
      ? scopeMembers.map(getTokenUid)
      : [activeBillingMemberUid || (scopeMembers[0] ? getTokenUid(scopeMembers[0]) : 'default')];

    const nextMap = { ...memberExtrasMap };
    const baseTs = Date.now();
    targetUids.forEach((uid, idx) => {
      const curr = Array.isArray(nextMap[uid]) ? nextMap[uid] : [];
      nextMap[uid] = [...curr, { id: `custom-${baseTs}-${idx}`, name: name || 'Extra Service', price: amt }];
    });

    setMemberExtrasMap(nextMap);
    if (scopeMembers.length > 0) {
      syncBillTotalsFromExtras(nextMap, scopeMembers);
    }
    setCustomExtraService('');
    setCustomExtraAmount('');
  };

  const handleRemoveMemberExtra = (memberUid, extraId, scopeMembers = []) => {
    const currentMemberExtras = Array.isArray(memberExtrasMap[memberUid]) ? memberExtrasMap[memberUid] : [];
    const nextMemberExtras = currentMemberExtras.filter(ex => ex.id !== extraId);
    const nextMap = { ...memberExtrasMap, [memberUid]: nextMemberExtras };
    setMemberExtrasMap(nextMap);
    if (memberUid === activeBillingMemberUid) {
      setExtraSelectedServiceIds(nextMemberExtras.map(ex => ex.id));
    }
    if (scopeMembers.length > 0) {
      syncBillTotalsFromExtras(nextMap, scopeMembers);
    }
  };

  const openBillingModalWithTarget = (target, stationId = null) => {
    if (!target) return;
    setActiveBillingCustomer(target);
    setBillingStationId(stationId);

    const groupStatus = getGroupBillingStatus(target, stationId);
    const allReadyIds = groupStatus.readyMembers.map(getTokenUid);
    setSelectedPartialMemberIds(allReadyIds);
    setCustomBillCount(Math.max(1, (target.groupSize || 1) > 1 ? 1 : groupStatus.readyMembers.length));

    let initialScope = 'SINGLE';
    if (groupStatus.canFullGroupBill) {
      initialScope = 'GROUP';
    } else if (groupStatus.isGroup && groupStatus.hasPendingMembers && groupStatus.readyMembers.length > 1) {
      initialScope = 'PARTIAL';
    }

    setBillingScope(initialScope);
    setBillingScopeDropdownOpen(false);
    applyScopeToBillFields(initialScope, target, groupStatus.readyMembers, allReadyIds);
    setCustomExtraService('');
    setCustomExtraAmount('');
    setBillPaymentMode('CASH');
    setBillNotes('');
    setBillingModalOpen(true);
  };

  // Action: Open Service Billing / Hisaab Modal
  const handleOpenBillingModal = (tokenToBill = null) => {
    const target = tokenToBill || activeBillingCustomer || servingToken;
    if (!target) return;
    openBillingModalWithTarget(target, null);
  };

  // Action: Finalize Service (With Bill Amount or Optional Skip)
  const handleFinalizeService = ({ skipBilling = false, targetTokenOverride = null, scopeOverride = null } = {}) => {
    const activeStation = billingStationId ? stationsList.find(s => s.id === billingStationId) : null;
    const tokenToFinalize = targetTokenOverride || activeBillingCustomer || activeStation?.currentToken || servingToken;
    if (!tokenToFinalize) return;

    const groupStatus = getGroupBillingStatus(tokenToFinalize, billingStationId);
    const requestedScope = scopeOverride || billingScope;
    const effectiveScope = (requestedScope === 'GROUP' && !groupStatus.canFullGroupBill)
      ? (groupStatus.readyMembers.length > 1 ? 'PARTIAL' : 'SINGLE')
      : requestedScope;

    let selectedReadyMembers = [tokenToFinalize];
    if (effectiveScope === 'GROUP') {
      selectedReadyMembers = groupStatus.readyMembers.length > 0 ? groupStatus.readyMembers : [tokenToFinalize];
    } else if (effectiveScope === 'PARTIAL' && groupStatus.readyMembers.length > 1) {
      const idSet = new Set(selectedPartialMemberIds || []);
      selectedReadyMembers = groupStatus.readyMembers.filter(m => idSet.has(getTokenUid(m)));
      if (selectedReadyMembers.length === 0) {
        setAnnouncementMsg('⚠️ Please select at least one completed member for partial billing.');
        setTimeout(() => setAnnouncementMsg(''), 4000);
        return;
      }
      // Put primary target first if included so station/notes map cleanly
      selectedReadyMembers.sort((a, b) => (isTokenMatch(a, tokenToFinalize) ? -1 : isTokenMatch(b, tokenToFinalize) ? 1 : 0));
    }

    const durationMins = activeStation
      ? Math.max(1, Math.floor((activeStation.timerSeconds || 0) / 60))
      : Math.max(1, Math.floor(counterSeconds / 60));
    const todayDate = new Date().toISOString().slice(0, 10);
    const pendingExtraName = customExtraService.trim();
    const pendingExtraAmt = Math.max(0, Number(customExtraAmount) || 0);
    const baseAmount = skipBilling ? 0 : (Number(billAmount) || 0);
    const finalAmount = skipBilling ? 0 : (baseAmount + pendingExtraAmt);
    const finalPayment = skipBilling ? '-' : (finalAmount > 0 ? billPaymentMode : '-');
    const extraLabel = pendingExtraName
      ? `${pendingExtraName}${pendingExtraAmt > 0 ? ` (₹${pendingExtraAmt})` : ''}`
      : (pendingExtraAmt > 0 ? `Extra Service (₹${pendingExtraAmt})` : '');
    const combinedServicesStr = [billServices.trim(), extraLabel].filter(Boolean).join(' + ');
    const finalServices = combinedServicesStr || tokenToFinalize.service || 'General Service';
    const finalNotes = billNotes.trim();

    // BRD FR-712: Check if there is Udhaar / Pending Balance to record in Khata Ledger
    let pendingUdhaar = 0;
    let actualPaid = finalAmount;
    if (billPaymentMode === 'PENDING') {
      pendingUdhaar = finalAmount;
      actualPaid = 0;
    } else if (billPaymentMode === 'PARTIAL') {
      actualPaid = Math.min(finalAmount, Math.max(0, Number(billPaidAmount) || 0));
      pendingUdhaar = Math.max(0, finalAmount - actualPaid);
    }

    if (pendingUdhaar > 0) {
      const cleanCustName = getCleanGroupBaseName(tokenToFinalize.customerName);
      recordKhataEntry({
        customerName: cleanCustName,
        customerPhone: tokenToFinalize.customerPhone || '',
        amount: pendingUdhaar,
        type: 'CREDIT',
        serviceOrReason: `${finalServices}${actualPaid > 0 ? ` (₹${actualPaid} paid, ₹${pendingUdhaar} pending)` : ''}`,
        paymentMode: billPaymentMode,
        tokenNumber: tokenToFinalize.tokenNumber
      });
    }

    let remainingGroupToken = null;
    const isMergedSingleTokenSplit =
      (effectiveScope === 'SINGLE' || effectiveScope === 'PARTIAL') &&
      groupStatus.readyMembers.length === 1 &&
      (tokenToFinalize.groupSize || 1) > 1 &&
      !tokenToFinalize.isCompanion;

    if (isMergedSingleTokenSplit) {
      const countToBill = effectiveScope === 'SINGLE'
        ? 1
        : Math.min(tokenToFinalize.groupSize || 1, Math.max(1, customBillCount));
      const remainingCount = (tokenToFinalize.groupSize || 1) - countToBill;
      if (remainingCount > 0) {
        const cleanBaseName = getCleanGroupBaseName(tokenToFinalize.customerName);
        remainingGroupToken = {
          ...tokenToFinalize,
          id: `rem-${Date.now()}-${tokenToFinalize.tokenNumber}`,
          customerName: `${cleanBaseName} (${remainingCount} Remaining in Line)`,
          groupSize: remainingCount,
          status: 'WAITING',
          assignedStation: null
        };
        setWaitingQueue(prev => [remainingGroupToken, ...prev.filter(t => !isTokenMatch(t, tokenToFinalize))]);
      }
    }

    const primaryBilled = selectedReadyMembers[0];
    const extraBilled = selectedReadyMembers.slice(1);
    const completedTimeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // Remove only the billed ready members from waitingQueue (e.g. direct reception bill) without touching chair/waiting companions
    const completedIdSet = new Set(selectedReadyMembers.map(getTokenUid));
    if (!remainingGroupToken) {
      setWaitingQueue(prev => prev.filter(t => !selectedReadyMembers.some(bm => isTokenMatch(bm, t))));
    }

    // Sync all finalized tokens with customer storage & backend
    syncWithCustomerStorage(null, selectedReadyMembers, null, {
      amount: finalAmount,
      paymentMode: finalPayment,
      serviceDetails: finalServices
    }, remainingGroupToken);

    selectedReadyMembers.forEach(tok => {
      if (activeShop?.id && tok.id && !String(tok.id).startsWith('walkin-') && !String(tok.id).startsWith('rem-')) {
        queueApi.completeToken(activeShop.id, tok.id).catch(() => { });
      }
    });

    const primaryDisplayName = selectedReadyMembers.length > 1
      ? `${getCleanGroupBaseName(primaryBilled.customerName)} (${selectedReadyMembers.map(m => formatTokenNum(m.tokenNumber)).join(', ')})`
      : (effectiveScope === 'SINGLE' && (tokenToFinalize.groupSize || 1) > 1
        ? `${getCleanGroupBaseName(tokenToFinalize.customerName)} (Person 1)`
        : primaryBilled.customerName);

    const primaryRecord = {
      id: primaryBilled.id || `token-${primaryBilled.tokenNumber}`,
      tokenNumber: primaryBilled.tokenNumber,
      displayToken: primaryBilled.displayToken || primaryBilled.tokenNumber,
      customerName: primaryDisplayName,
      customerPhone: primaryBilled.customerPhone || 'Offline',
      completedAt: completedTimeStr,
      duration: `${durationMins} min`,
      amount: finalAmount,
      paymentMode: finalPayment,
      service: finalServices,
      serviceBreakdown: finalServices,
      billNotes: selectedReadyMembers.length > 1
        ? `${finalNotes ? `${finalNotes} • ` : ''}${effectiveScope === 'GROUP' ? 'Full Group' : 'Partial Group'} (${selectedReadyMembers.map(m => formatTokenNum(m.tokenNumber)).join(', ')})`
        : finalNotes,
      stationName: activeStation ? activeStation.name : (primaryBilled.stationCompletedFrom || undefined)
    };

    const extraRecords = extraBilled.map(comp => ({
      id: comp.id || `token-${comp.tokenNumber}`,
      tokenNumber: comp.tokenNumber,
      displayToken: comp.displayToken || comp.tokenNumber,
      customerName: comp.customerName,
      customerPhone: comp.customerPhone || 'Offline',
      completedAt: completedTimeStr,
      duration: 'Group Member',
      amount: 0,
      paymentMode: 'GROUP_BILLED',
      service: comp.service || 'General Service',
      serviceBreakdown: comp.service || 'General Service',
      billNotes: `Billed together under Pass ${formatTokenNum(primaryBilled.tokenNumber)}`,
      stationName: comp.stationCompletedFrom || primaryRecord.stationName
    }));

    setCompletedList(prev => {
      const updated = [primaryRecord, ...extraRecords, ...prev];
      saveShopCompleted(activeShop, updated);
      return updated;
    });

    updateRecordInHistory(activeShop, {
      id: primaryBilled.id || `token-${primaryBilled.tokenNumber}`,
      tokenNumber: primaryBilled.tokenNumber,
      customerName: primaryRecord.customerName,
      customerPhone: primaryBilled.customerPhone || 'Offline',
      groupSize: effectiveScope === 'SINGLE' ? 1 : (selectedReadyMembers.length > 1 ? selectedReadyMembers.length : (primaryBilled.groupSize || 1)),
      service: finalServices,
      serviceBreakdown: finalServices,
      date: todayDate,
      hour: new Date().getHours(),
      status: 'COMPLETED',
      completedAt: completedTimeStr,
      durationMin: durationMins,
      amount: finalAmount,
      paymentMode: finalPayment,
      billNotes: primaryRecord.billNotes,
      assignedStation: activeStation ? activeStation.name : (primaryBilled.stationCompletedFrom || undefined),
      stationName: primaryRecord.stationName
    });

    extraBilled.forEach(comp => {
      updateRecordInHistory(activeShop, {
        id: comp.id || `token-${comp.tokenNumber}`,
        tokenNumber: comp.tokenNumber,
        customerName: comp.customerName,
        customerPhone: comp.customerPhone || 'Offline',
        groupSize: 1,
        service: comp.service || 'General Service',
        serviceBreakdown: comp.service || 'General Service',
        date: todayDate,
        hour: new Date().getHours(),
        status: 'COMPLETED',
        completedAt: completedTimeStr,
        durationMin: comp.serviceDurationMins || 0,
        amount: 0,
        paymentMode: 'GROUP_BILLED',
        stationName: comp.stationCompletedFrom || primaryRecord.stationName,
        assignedStation: comp.stationCompletedFrom || primaryRecord.stationName,
        billNotes: `Billed together under Pass ${formatTokenNum(primaryBilled.tokenNumber)}`
      });
    });

    // Remove ONLY the finalized members from readyForBillingList (leaving unbilled group members & pending ones untouched)
    const remainingReady = readyForBillingList.filter(t =>
      !selectedReadyMembers.some(bm => isTokenMatch(bm, t)) && !completedIdSet.has(getTokenUid(t))
    );
    saveReadyForBillingList(remainingReady);

    if (billingStationId) {
      const updatedStations = stationsList.map(st => {
        if (st.id === billingStationId) {
          return {
            ...st,
            currentToken: null,
            timerSeconds: 0,
            totalServedToday: (st.totalServedToday || 0) + 1
          };
        }
        return st;
      });
      saveStationsList(updatedStations);
      if (servingToken && (selectedReadyMembers.some(bm => isTokenMatch(bm, servingToken)) || remainingReady.length === 0)) {
        setServingToken(remainingReady.length > 0 ? remainingReady[0] : null);
        setCounterSeconds(0);
      }
      setBillingStationId(null);
    } else {
      if (servingToken) {
        const updatedStations = stationsList.map(st => {
          if (st.currentToken && selectedReadyMembers.some(bm => isTokenMatch(bm, st.currentToken))) {
            return {
              ...st,
              currentToken: null,
              timerSeconds: 0,
              totalServedToday: (st.totalServedToday || 0) + 1
            };
          }
          return st;
        });
        saveStationsList(updatedStations);
      }
      setServingToken(remainingReady.length > 0 ? remainingReady[0] : null);
      setCounterSeconds(0);
    }

    // BRD FR-711: Attribute service count & revenue to Active Operator or Station Staff
    if (staffList.length > 0) {
      const staffToCredit = activeStation?.staffName
        ? staffList.find(s => s.name.toLowerCase().includes(activeStation.staffName.toLowerCase()) || activeStation.staffName.toLowerCase().includes(s.name.toLowerCase())) || activeOperator || staffList[0]
        : activeOperator || staffList[0];

      if (staffToCredit) {
        const updatedStaff = staffList.map(s => {
          if (s.id === staffToCredit.id) {
            return {
              ...s,
              servedCountToday: (s.servedCountToday || 0) + 1,
              revenueGeneratedToday: (s.revenueGeneratedToday || 0) + finalAmount
            };
          }
          return s;
        });
        saveStaffList(updatedStaff);
      }
    }

    setBillingModalOpen(false);
    setActiveBillingCustomer(null);

    if (finalAmount > 0) {
      setAnnouncementMsg(`✅ Recorded: ${tokenToFinalize.customerName} (${tokenToFinalize.tokenNumber}). Total: ₹${finalAmount.toLocaleString('en-IN')} [${finalPayment}]`);
    } else {
      setAnnouncementMsg(`✅ Marked Completed: ${tokenToFinalize.customerName} (${tokenToFinalize.tokenNumber})`);
    }
    setTimeout(() => setAnnouncementMsg(''), 4500);
  };

  // Action: Mark Absent / Skip
  const handleMarkAbsent = () => {
    if (!servingToken) return;
    const todayDate = new Date().toISOString().slice(0, 10);

    if (activeShop?.id && servingToken.id) {
      queueApi.markNoShow(activeShop.id, servingToken.id).catch(() => { });
    }

    setAbsentList(prev => [
      {
        ...servingToken,
        skippedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      },
      ...prev
    ]);

    updateRecordInHistory(activeShop, {
      id: servingToken.id || `token-${servingToken.tokenNumber}`,
      tokenNumber: servingToken.tokenNumber,
      customerName: servingToken.customerName,
      customerPhone: servingToken.customerPhone || 'Offline',
      groupSize: servingToken.groupSize || 1,
      service: servingToken.service || 'General Service',
      date: todayDate,
      hour: new Date().getHours(),
      status: 'NO_SHOW',
      skippedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      durationMin: 0
    });

    syncWithCustomerStorage(null, null, servingToken);

    const updatedReady = readyForBillingList.filter(t => !isTokenMatch(t, servingToken));
    saveReadyForBillingList(updatedReady);

    // Advance to next if available
    if (waitingQueue.length > 0) {
      handleCallNext();
    } else {
      if (servingToken) {
        const updatedStations = stationsList.map(st => {
          if (st.currentToken && isTokenMatch(st.currentToken, servingToken)) {
            return {
              ...st,
              currentToken: null,
              timerSeconds: 0,
              totalServedToday: (st.totalServedToday || 0) + 1
            };
          }
          return st;
        });
        saveStationsList(updatedStations);
      }
      setServingToken(null);
      setCounterSeconds(0);
    }
  };

  // Action: Re-call absent customer
  const handleRecallAbsent = (absentItem) => {
    setAbsentList(prev => prev.filter(a => a.tokenNumber !== absentItem.tokenNumber));
    setWaitingQueue(prev => [absentItem, ...prev]);
  };

  // Action: Manually Dismiss/Clear Ghost or Finished Serving Token from Desk
  const handleDismissServingToken = (tokenToDismiss = null) => {
    const target = tokenToDismiss || servingToken;
    if (target) {
      if (activeShop?.id && target.id) {
        queueApi.completeToken(activeShop.id, target.id).catch(() => { });
      }
      const currentCompleted = loadShopCompleted(activeShop);
      const updated = [
        {
          ...target,
          completedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'COMPLETED'
        },
        ...currentCompleted.filter(c => !isTokenMatch(c, target))
      ];
      setCompletedList(updated);
      saveShopCompleted(activeShop, updated);

      syncWithCustomerStorage(null, target);

      const remReady = readyForBillingList.filter(t => !isTokenMatch(t, target));
      setReadyForBillingList(remReady);
      saveReadyForBillingList(remReady);
    }
    setServingToken(null);
    setCounterSeconds(0);
  };

  // Action: Finalize and Settle Multiple Selected Customers in One Single Batch
  const handleFinalizeBatchService = () => {
    if (!selectedBillingTokens || selectedBillingTokens.length === 0) return;
    const tokens = [...selectedBillingTokens];
    const tokenNumbers = tokens.map(t => formatTokenNum(t.tokenNumber)).join(', ');

    // 1. Complete all selected tokens in cloud backend
    tokens.forEach(t => {
      if (activeShop?.id && t.id) {
        queueApi.completeToken(activeShop.id, t.id).catch(() => { });
      }
    });

    // 2. Determine final amount & per-customer distribution
    const autoSum = tokens.reduce((sum, t) => {
      const parsed = parseCustomerAndServices(t.customerName, t.service);
      const cost = parsed.totalCost ? Number(parsed.totalCost.replace(/[^0-9]/g, '')) : 0;
      return sum + (cost || 0);
    }, 0);
    const finalAmount = batchCustomAmount !== '' && !isNaN(Number(batchCustomAmount))
      ? Number(batchCustomAmount)
      : autoSum;

    const perCustomerAmount = tokens.length > 0 ? Math.round(finalAmount / tokens.length) : 0;

    // 3. Create completed records
    const newCompleted = tokens.map((t, idx) => ({
      id: t.id || `token-${t.tokenNumber}`,
      tokenNumber: t.tokenNumber,
      displayToken: t.displayToken || t.tokenNumber,
      customerName: t.customerName || 'Customer',
      customerPhone: t.customerPhone || 'Offline',
      completedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      duration: 'Group/Batch Bill',
      amount: idx === 0 ? finalAmount - (perCustomerAmount * (tokens.length - 1)) : perCustomerAmount,
      paymentMode: batchPaymentMode,
      service: t.service || 'General Service',
      billNotes: batchBillNotes ? `${batchBillNotes} (Combined: ${tokenNumbers})` : `Combined Billing (${tokens.length} Customers: ${tokenNumbers})`
    }));

    setCompletedList(prev => {
      const updated = [...newCompleted, ...prev];
      saveShopCompleted(activeShop, updated);
      return updated;
    });

    // 4. Remove all selected from readyForBillingList
    const selectedIds = new Set(tokens.map(t => String(t.id || t.tokenNumber)));
    const remaining = readyForBillingList.filter(t => !selectedIds.has(String(t.id || t.tokenNumber)));
    setReadyForBillingList(remaining);
    saveReadyForBillingList(remaining);

    // 5. If desk servingToken was one of them or no more billing pending, clear/update
    if (servingToken && (selectedIds.has(String(servingToken.id || servingToken.tokenNumber)) || tokens.some(t => isTokenMatch(t, servingToken)) || remaining.length === 0)) {
      setServingToken(remaining.length > 0 ? remaining[0] : null);
      setCounterSeconds(0);
    }

    setSelectedBillingTokens([]);
    setBatchBillingModalOpen(false);
    setAnnouncementMsg(`✅ Batch Settle: ₹${finalAmount} received for ${tokens.length} customers (${tokenNumbers})`);
    setTimeout(() => setAnnouncementMsg(''), 4000);
  };

  // Helper to format a multi-service array into standard dashboard string
  const formatWalkinServiceString = (list, fallbackText = '') => {
    if (!Array.isArray(list) || list.length === 0) {
      return fallbackText.trim() || 'General Service';
    }
    const names = list.map(s => (Number(s.price) > 0 ? `${s.name} (₹${s.price})` : s.name)).join(', ');
    const total = list.reduce((sum, s) => sum + (Number(s.price) || 0), 0);
    const totalDur = list.reduce((sum, s) => sum + (Number(s.durationMin || s.duration) || 15), 0);
    return `${names}${total > 0 ? ` • Total: ₹${total}` : ''} • ~${totalDur}m`;
  };

  // Toggle service in Walk-in modal (either for 'ALL' or specific person index)
  const handleToggleWalkinService = (srv) => {
    const item = {
      id: srv.id || `srv-${srv.name}`,
      name: srv.name,
      price: Number(srv.price) || 0,
      durationMin: Number(srv.durationMin || srv.duration) || 15
    };
    const toggleList = (prevList) => {
      const exists = prevList.some(s => s.name.toLowerCase() === item.name.toLowerCase());
      return exists
        ? prevList.filter(s => s.name.toLowerCase() !== item.name.toLowerCase())
        : [...prevList, item];
    };
    if (walkinActivePersonIdx === 'ALL') {
      setWalkinSelectedServices(prev => {
        const next = toggleList(prev);
        setWalkinService(next.length > 0 ? formatWalkinServiceString(next) : '');
        return next;
      });
    } else {
      setWalkinPersonServices(prev => {
        const current = prev[walkinActivePersonIdx] || [];
        return { ...prev, [walkinActivePersonIdx]: toggleList(current) };
      });
    }
  };

  const handleAddCustomWalkinService = () => {
    const trimmed = walkinCustomServiceInput.trim();
    const priceNum = Math.max(0, Number(walkinCustomServicePrice) || 0);
    const durNum = Math.max(1, Number(walkinCustomServiceDuration) || 15);
    if (!trimmed) return;
    handleToggleWalkinService({ id: `custom-${Date.now()}`, name: trimmed, price: priceNum, durationMin: durNum });
    setWalkinCustomServiceInput('');
    setWalkinCustomServicePrice('');
    setWalkinCustomServiceDuration('15');
  };

  // Action: Add Walk-in Token
  const handleAddWalkin = (e) => {
    e.preventDefault();
    if (shopStatus === 'CLOSED' || shopStatus === 'PAUSED') {
      alert(shopStatus === 'CLOSED' ? 'Shop is currently CLOSED. Open the counter to issue walk-in passes.' : 'Shop is currently on BREAK. Resume counter to issue walk-in passes.');
      setWalkinModalOpen(false);
      return;
    }
    const prefix = activeShop?.tokenPrefix || 'AK';
    const count = Number(walkinGroupSize) || 1;
    const baseName = walkinName.trim() || 'Walk-in Guest';
    const basePhone = walkinPhone.trim() || 'Offline';
    const baseService = walkinSelectedServices.length > 0
      ? formatWalkinServiceString(walkinSelectedServices)
      : (walkinService.trim() || 'General Service');
    const baseDuration = walkinSelectedServices.length > 0
      ? walkinSelectedServices.reduce((s, i) => s + (Number(i.durationMin) || 15), 0)
      : (activeShop?.avgWaitMin || 12);
    const currentQueueCount = waitingQueue.length + (servingToken ? 1 : 0);

    // Calculate next sequential token number based ONLY on currently active customers (starts at 01 when none)
    let maxNum = 0;
    const inspectToken = (t) => {
      if (!t) return;
      const numStr = String(t.displayToken || t.tokenNumber || '').replace(/\D/g, '');
      const val = parseInt(numStr, 10);
      if (!isNaN(val) && val > maxNum && val < 100000) {
        maxNum = val;
      }
    };

    waitingQueue.forEach(inspectToken);
    if (servingToken && !isCompletedToken(servingToken)) inspectToken(servingToken);
    stationsList.forEach(st => st.currentToken && inspectToken(st.currentToken));
    readyForBillingList.forEach(inspectToken);

    try {
      const allTokensStr = localStorage.getItem('ak_customer_tokens');
      if (allTokensStr) {
        const allTokens = JSON.parse(allTokensStr);
        if (Array.isArray(allTokens)) {
          allTokens
            .filter(t =>
              t &&
              (!activeShop?.slug || !t.shopSlug || t.shopSlug === activeShop.slug) &&
              t.status !== 'COMPLETED' &&
              t.status !== 'CANCELLED' &&
              t.status !== 'NO_SHOW'
            )
            .forEach(inspectToken);
        }
      }
    } catch (e) { }

    const startNum = maxNum > 0 ? maxNum + 1 : 1;

    const nowIso = new Date().toISOString();
    const todayDate = nowIso.slice(0, 10);
    const currentHour = new Date().getHours();

    if (count > 1) {
      // Generate multiple individual consecutive tokens linked by a shared groupId
      const walkinGroupId = `wg-${Date.now()}-${startNum}`;
      const newTokens = [];
      for (let i = 0; i < count; i++) {
        const tokenNum = String(startNum + i).padStart(2, '0');
        const personList = Array.isArray(walkinPersonServices[i]) && walkinPersonServices[i].length > 0
          ? walkinPersonServices[i]
          : walkinSelectedServices;
        const personServiceStr = personList.length > 0
          ? formatWalkinServiceString(personList)
          : baseService;
        const personDuration = personList.length > 0
          ? personList.reduce((sum, s) => sum + (Number(s.durationMin) || 15), 0)
          : baseDuration;
        const personInfo = walkinPersonDetails[i] || {};
        const personName = personInfo.name?.trim() || baseName;
        const personPhone = personInfo.phone?.trim() || basePhone;
        newTokens.push({
          id: `walkin-${Date.now()}-${i}`,
          groupId: walkinGroupId,
          tokenNumber: tokenNum,
          customerName: `${personName} (${i + 1}/${count})`,
          customerPhone: personPhone,
          groupSize: 1,
          totalGroupSize: count,
          groupIndex: i + 1,
          service: personServiceStr,
          selectedServices: personServiceStr,
          customerPurpose: personServiceStr,
          serviceDurationMin: personDuration,
          status: 'WAITING',
          createdAt: nowIso,
          date: todayDate,
          hour: currentHour,
          estWaitMin: (currentQueueCount + i) * (activeShop?.avgWaitMin || 12),
          waitAhead: currentQueueCount + i,
          waitMin: (currentQueueCount + i) * (activeShop?.avgWaitMin || 12),
          durationMin: 0
        });
      }
      setWaitingQueue(prev => [...prev, ...newTokens]);
      addRecordsToHistory(activeShop, newTokens);

      // Persist walk-in tokens in ak_customer_tokens so queue state is unified
      try {
        const storedStr = localStorage.getItem('ak_customer_tokens');
        const currentTokens = storedStr ? JSON.parse(storedStr) : [];
        const walkinEntries = newTokens.map(tok => ({
          id: tok.id,
          groupId: tok.groupId,
          shopSlug: activeShop?.slug,
          shopName: activeShop?.name,
          displayToken: tok.tokenNumber,
          tokenNumber: tok.tokenNumber,
          customerName: tok.customerName,
          customerPhone: tok.customerPhone,
          groupSize: tok.groupSize,
          totalGroupSize: tok.totalGroupSize,
          groupIndex: tok.groupIndex,
          service: tok.service,
          selectedServices: tok.service,
          customerPurpose: tok.service,
          status: 'WAITING',
          createdAt: nowIso
        }));
        localStorage.setItem('ak_customer_tokens', JSON.stringify([...currentTokens, ...walkinEntries]));
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }

      const firstToken = newTokens[0].tokenNumber;
      const lastToken = newTokens[newTokens.length - 1].tokenNumber;
      setAnnouncementMsg(`✅ Generated ${count} Consecutive Tokens: ${firstToken} to ${lastToken}`);

      // Sync walk-in group tokens to backend DB so Chair / Counter devices see them live
      if (activeShop?.id && String(activeShop.id).includes('-')) {
        (async () => {
          for (const tok of newTokens) {
            try {
              const cleanPh = String(tok.customerPhone || '').replace(/\D/g, '').slice(-10);
              const svcStr = tok.service || 'General Service';
              const walkinPayload = {
                customerName: tok.customerName,
                ...(cleanPh.length === 10 ? { customerPhone: cleanPh } : {}),
                selectedServices: [svcStr],
                serviceDurationMin: tok.serviceDurationMin || 15
              };
              try {
                await queueApi.issueWalkIn(activeShop.id, walkinPayload);
              } catch (walkinErr) {
                await queueApi.joinQueue(activeShop.id, {
                  customerName: tok.customerName,
                  customerPhone: cleanPh.length === 10 ? cleanPh : '9999999999',
                  selectedServices: [svcStr],
                  serviceDurationMin: tok.serviceDurationMin || 15,
                  groupSize: 1
                });
              }
            } catch (e) { console.error('Walk-in token sync failed:', e); }
          }
          syncCustomerQueueForShop(activeShop);
        })();
      }
    } else {
      // Single token without prefix (01, 02, 03...)
      const formattedToken = String(startNum).padStart(2, '0');
      const newWalkin = {
        id: `walkin-${Date.now()}`,
        tokenNumber: formattedToken,
        customerName: count > 1 ? `${baseName} (Party of ${count})` : baseName,
        customerPhone: basePhone,
        groupSize: count,
        service: baseService,
        serviceDurationMin: baseDuration,
        status: 'WAITING',
        createdAt: nowIso,
        date: todayDate,
        hour: currentHour,
        estWaitMin: currentQueueCount * (activeShop?.avgWaitMin || 12),
        waitAhead: currentQueueCount,
        waitMin: currentQueueCount * (activeShop?.avgWaitMin || 12),
        durationMin: 0
      };
      setWaitingQueue(prev => [...prev, newWalkin]);
      addRecordsToHistory(activeShop, [newWalkin]);

      try {
        const storedStr = localStorage.getItem('ak_customer_tokens');
        const currentTokens = storedStr ? JSON.parse(storedStr) : [];
        const walkinEntry = {
          id: newWalkin.id,
          shopSlug: activeShop?.slug,
          shopName: activeShop?.name,
          displayToken: newWalkin.tokenNumber,
          tokenNumber: newWalkin.tokenNumber,
          customerName: newWalkin.customerName,
          customerPhone: newWalkin.customerPhone,
          groupSize: newWalkin.groupSize,
          customerPurpose: newWalkin.service,
          status: 'WAITING',
          createdAt: nowIso
        };
        localStorage.setItem('ak_customer_tokens', JSON.stringify([...currentTokens, walkinEntry]));
        window.dispatchEvent(new Event('storage'));
      } catch (e) { }

      setAnnouncementMsg(`✅ Walk-in Token Generated: ${formattedToken} ${count > 1 ? `(Party of ${count})` : ''}`);

      // Sync single walk-in token to backend DB so Chair / Counter devices see it live
      if (activeShop?.id && String(activeShop.id).includes('-')) {
        (async () => {
          try {
            const cleanPh = String(newWalkin.customerPhone || '').replace(/\D/g, '').slice(-10);
            const svcStr = newWalkin.service || 'General Service';
            const walkinPayload = {
              customerName: newWalkin.customerName,
              ...(cleanPh.length === 10 ? { customerPhone: cleanPh } : {}),
              selectedServices: [svcStr],
              serviceDurationMin: newWalkin.serviceDurationMin || 15
            };
            try {
              await queueApi.issueWalkIn(activeShop.id, walkinPayload);
            } catch (walkinErr) {
              await queueApi.joinQueue(activeShop.id, {
                customerName: newWalkin.customerName,
                customerPhone: cleanPh.length === 10 ? cleanPh : '9999999999',
                selectedServices: [svcStr],
                serviceDurationMin: newWalkin.serviceDurationMin || 15,
                groupSize: newWalkin.groupSize || 1
              });
            }
            syncCustomerQueueForShop(activeShop);
          } catch (e) { console.error('Single walk-in token sync failed:', e); }
        })();
      }
    }

    setWalkinModalOpen(false);
    setWalkinName('');
    setWalkinPhone('');
    setWalkinGroupSize(1);
    setTokenGenerationMode('INDIVIDUAL');
    setWalkinService('');
    setWalkinSelectedServices([]);
    setWalkinPersonServices({});
    setWalkinPersonDetails({});
    setWalkinActivePersonIdx('ALL');
    setWalkinCustomServiceInput('');
    setWalkinCustomServicePrice('');

    setTimeout(() => setAnnouncementMsg(''), 4500);
  };

  // 1. Loading State
  if (isAuthorized === null) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-3 border-[#176B65] border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-bold text-[#283B3D]/60">Verifying Shopkeeper Authorization...</span>
      </div>
    );
  }

  // 2. Access Restricted (Not logged in as Shopkeeper)
  if (isAuthorized === false) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="max-w-md w-full bg-white rounded-3xl p-8 border border-[#DCE9E3] shadow-xl text-center space-y-6"
        >
          <div className="w-16 h-16 rounded-3xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center mx-auto shadow-xs border border-[#176B65]/20">
            <Lock className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-rose-600 bg-rose-50 border border-rose-200 px-3 py-1 rounded-full">
              Shopkeeper Console Restricted
            </span>
            <h2 className="text-2xl font-black text-[#283B3D]">
              Shopkeeper Login Required
            </h2>
            <p className="text-xs text-[#283B3D]/70 font-medium leading-relaxed">
              {currentUserRole === 'CUSTOMER'
                ? "You are currently signed in as a Customer. The live merchant operations station is exclusively reserved for verified shop owners to call counters and manage queues."
                : "This live operations console is only accessible to verified shopkeepers. Please log in or register your shop to access your counter station."
              }
            </p>
          </div>

          <div className="space-y-3 pt-2">
            <Link
              href="/merchant/register?tab=login"
              className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#135954] text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
            >
              <Store className="w-4 h-4 text-[#F2A15A]" />
              <span>Log In as Shopkeeper</span>
              <ArrowRight className="w-4 h-4" />
            </Link>

            <Link
              href="/"
              className="w-full py-3 rounded-2xl border border-[#DCE9E3] hover:bg-slate-50 text-[#283B3D] font-bold text-xs transition-all flex items-center justify-center cursor-pointer"
            >
              Back to Customer Explore
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  // Calculate daily capacity numbers (BRD FR-314) — deduplicated so completedList + shopRecords never double-count
  const todayDateIso = new Date().toISOString().slice(0, 10);
  const uniqueCompletedMap = new Map();
  [
    ...completedList,
    ...shopRecords.filter(r => r.date === todayDateIso && r.status === 'COMPLETED')
  ].forEach((rec) => {
    const k = String(rec.id || formatTokenNum(rec.tokenNumber) || rec.customerName || Math.random());
    if (!uniqueCompletedMap.has(k)) uniqueCompletedMap.set(k, rec);
  });
  const todayCompletedCount = uniqueCompletedMap.size;
  const todayIssuedCount = todayCompletedCount + waitingQueue.length + (servingToken ? 1 : 0);
  const capPercent = dailyTokenCap > 0 ? Math.round((todayIssuedCount / dailyTokenCap) * 100) : 0;
  const isCapReached = isCapEnabled && todayIssuedCount >= dailyTokenCap;
  const tokensRemainingToday = Math.max(0, dailyTokenCap - todayIssuedCount);

  // Calculate Review Analytics (BRD FR-1105)
  const totalReviewsCount = reviewsList.length;
  const avgRating = totalReviewsCount > 0
    ? (reviewsList.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / totalReviewsCount).toFixed(1)
    : '0.0';
  const ratingDistribution = [5, 4, 3, 2, 1].map(stars => {
    const count = reviewsList.filter(r => r.rating === stars).length;
    const percent = totalReviewsCount > 0 ? Math.round((count / totalReviewsCount) * 100) : 0;
    return { stars, count, percent };
  });
  const repliedCount = reviewsList.filter(r => r.merchantReply).length;

  // Multi-counter / Chair active and busy status (Strict Seat Occupancy & Call-Next Gate)
  const activeStations = stationsList.filter(s => s.active);
  const hasActiveStations = activeStations.length > 0;
  const allChairsFull = hasActiveStations && activeStations.every(s => !!s.currentToken);

  return (
    <div className="min-h-screen pb-16 px-3 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-4 sm:space-y-6 pt-3 sm:pt-4 w-full max-w-full overflow-x-hidden">

      {/* ========================================================= */}
      {/* TOP BAR: SHOP DETAILS & STATUS SWITCH (PROPER RESPONSIVE) */}
      {/* ========================================================= */}
      <div className="bg-white rounded-3xl p-4 sm:p-6 border border-[#DCE9E3] shadow-sm space-y-3.5 sm:space-y-4">

        {/* Row 1: Shop Brand Identity & Header Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pb-2 sm:pb-0">

          {/* Shop Icon + Name + Category + Rating + Location */}
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center font-bold text-lg shrink-0 border border-[#176B65]/20 mt-0.5 sm:mt-0">
              <Store className="w-6 h-6" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="text-lg sm:text-2xl font-black text-[#283B3D] leading-tight">
                  {activeShop?.name || 'Register Your Shop'}
                </h1>
                <button
                  type="button"
                  onClick={() => setActiveTab('REVIEWS')}
                  className="flex items-center gap-1 text-[11px] font-black text-amber-900 bg-amber-50 hover:bg-amber-100 px-2.5 py-0.5 rounded-full border border-amber-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title="View customer star ratings & feedback (FR-1105)"
                >
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                  <span>{totalReviewsCount > 0 ? avgRating : 'New'}</span>
                </button>
              </div>

              <p className="text-xs text-[#283B3D]/70 font-medium flex items-center gap-1.5 mt-1 flex-wrap">
                <MapPin className="w-3.5 h-3.5 text-[#F2A15A] shrink-0" />
                <span className="truncate max-w-[220px] sm:max-w-none">
                  {deduplicateAddress(activeShop?.address) || (activeShop?.city ? `${activeShop.city}${activeShop.state ? `, ${activeShop.state}` : ''}` : activeShop?.zone) || 'Location Not Set'}
                </span>
              </p>
            </div>
          </div>

          {/* Quick Header Utilities (Sound, Staff, + Branch, Logout) */}
          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0 flex-wrap">
            {/* Sound Toggle */}
            <button
              type="button"
              onClick={toggleSound}
              className={`px-3 py-1.5 sm:py-2 rounded-2xl border transition-all cursor-pointer flex items-center gap-1.5 font-bold text-xs shadow-2xs active:scale-95 whitespace-nowrap ${soundEnabled
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
                }`}
              title={soundEnabled ? 'Click to Mute Voice Announcements' : 'Click to Unmute Voice Announcements'}
            >
              {soundEnabled ? (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-emerald-600 animate-pulse" />
                  <span className="text-[11px] font-bold">Sound: On</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5 text-rose-600" />
                  <span className="text-[11px] font-bold">Muted</span>
                </>
              )}
            </button>

            {/* Register New Branch */}
            <Link
              href="/merchant/register?new=true"
              className="p-2 rounded-2xl bg-white border border-[#DCE9E3] hover:bg-[#DCE9E3]/40 text-xs font-bold text-[#283B3D] transition-colors cursor-pointer flex items-center justify-center"
              title="Register another shop branch"
            >
              <PlusCircle className="w-4 h-4 text-[#176B65]" />
            </Link>

            {/* Logout */}
            <button
              type="button"
              onClick={handleMerchantLogout}
              className="p-2 rounded-2xl bg-white border border-[#DCE9E3] hover:bg-rose-50 hover:border-rose-200 text-xs font-bold text-slate-500 hover:text-rose-600 transition-colors cursor-pointer flex items-center justify-center"
              title="Log out from shop"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Row 2: Status Switch & Tools Dropdown */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-0.5">

          {/* Shop Operational Status Switch (Open / Break / Closed) */}
          <div className="flex items-center flex-1 bg-[#F3F1E9] p-1 rounded-2xl border border-[#DCE9E3]">
            <button
              type="button"
              onClick={() => {
                if (breakRemainingSeconds > 0 || shopStatus === 'PAUSED') {
                  handleEndBreak();
                } else {
                  setShopStatus('OPEN');
                  syncShopStatusToBackend('OPEN', 'Counter opened');
                }
              }}
              className={`flex-1 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer text-center ${shopStatus === 'OPEN' ? 'bg-emerald-600 text-white shadow-xs' : 'text-[#283B3D]/70 hover:text-[#283B3D]'
                }`}
            >
              ● Open
            </button>
            <button
              type="button"
              onClick={() => setBreakModalOpen(true)}
              className={`flex-1 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${shopStatus === 'PAUSED' ? 'bg-amber-600 text-white shadow-xs animate-pulse' : 'text-[#283B3D]/70 hover:text-[#283B3D]'
                }`}
            >
              <Coffee className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>
                {breakRemainingSeconds > 0
                  ? `Break: ${formatTimer(breakRemainingSeconds)}`
                  : shopStatus === 'PAUSED' ? 'Paused' : 'Break'
                }
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (waitingQueue.length > 0 || servingToken) {
                  setResetModalOpen(true);
                } else {
                  if (breakRemainingSeconds > 0) handleEndBreak(true);
                  setShopStatus('CLOSED');
                  syncShopStatusToBackend('CLOSED', 'Counter closed');
                }
              }}
              className={`flex-1 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer text-center ${shopStatus === 'CLOSED' ? 'bg-rose-600 text-white shadow-xs' : 'text-[#283B3D]/70 hover:text-[#283B3D]'
                }`}
            >
              Closed
            </button>
          </div>

          {/* Tools & Dropdown Container */}
          <div className="flex items-center gap-2 relative">
            {/* Desktop Quick Shortcuts */}
            <div className="hidden lg:flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQrModalOpen(true)}
                className="px-3 py-2 rounded-xl bg-white border border-[#DCE9E3] hover:bg-[#DCE9E3]/40 text-xs font-bold text-[#283B3D] transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs active:scale-95 whitespace-nowrap"
                title="Print Shop QR Code"
              >
                <QrCode className="w-3.5 h-3.5 text-[#176B65]" />
                <span>Shop QR</span>
              </button>

              <button
                type="button"
                onClick={() => setServicesModalOpen(true)}
                className="px-3 py-2 rounded-xl bg-white border border-[#DCE9E3] hover:bg-[#DCE9E3]/40 text-xs font-bold text-[#283B3D] transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs active:scale-95 whitespace-nowrap"
                title="Manage Rate Card & Services"
              >
                <Receipt className="w-3.5 h-3.5 text-[#176B65]" />
                <span>Rate Card</span>
              </button>
            </div>

            {/* Shop Tools Dropdown Trigger */}
            <div className="relative w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setToolsDropdownOpen(!toolsDropdownOpen)}
                className="w-full sm:w-auto px-4 py-2 sm:py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125853] text-white text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md active:scale-95 whitespace-nowrap"
                title="Shop Tools & Actions"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-300" />
                <span>Shop Tools</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${toolsDropdownOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Full-Page Shop Tools & Settings View (Mobile & Desktop) */}
              <AnimatePresence>
                {toolsDropdownOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 12 }}
                    transition={{ duration: 0.16 }}
                    className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                  >
                    {/* Sticky Header */}
                    <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-[#176B65] text-white flex items-center justify-center shrink-0 shadow-xs">
                            <SlidersHorizontal className="w-4 h-4 text-emerald-200" />
                          </div>
                          <h3 className="text-base sm:text-lg font-black text-[#283B3D] truncate">
                            Shop Tools &amp; Settings
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setToolsDropdownOpen(false)}
                          className="w-9 h-9 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-500 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Full-Page Content */}
                    <div className="max-w-4xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
                      {/* Section 1: Store Setup & Operations */}
                      <div className="space-y-3">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-400 px-1 block">
                          Store Setup &amp; Operations
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {/* Rate Card & Menu */}
                          <button
                            type="button"
                            onClick={() => { setToolsDropdownOpen(false); setServicesModalOpen(true); }}
                            className="w-full flex items-center gap-3.5 p-4 rounded-2xl bg-white border border-[#DCE9E3] hover:border-[#176B65] hover:shadow-md transition-all text-left group cursor-pointer active:scale-[0.99]"
                          >
                            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-[#176B65] border border-emerald-200 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                              <Receipt className="w-5 h-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-black text-[#283B3D] flex items-center gap-2 flex-wrap">
                                <span>Rate Card &amp; Menu</span>
                                {shopServicesList.length > 0 && (
                                  <span className="text-[10px] bg-emerald-100 text-[#176B65] px-2 py-0.5 rounded-full font-bold">
                                    {shopServicesList.length} Services
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 font-medium mt-0.5">Manage services, prices &amp; durations</div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#176B65] group-hover:translate-x-0.5 transition-all shrink-0" />
                          </button>

                          {/* Shop Photos */}
                          <button
                            type="button"
                            onClick={() => { setToolsDropdownOpen(false); setPhotosModalOpen(true); }}
                            className="w-full flex items-center gap-3.5 p-4 rounded-2xl bg-white border border-[#DCE9E3] hover:border-blue-400 hover:shadow-md transition-all text-left group cursor-pointer active:scale-[0.99]"
                          >
                            <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                              <ImageIcon className="w-5 h-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-black text-[#283B3D] flex items-center gap-2 flex-wrap">
                                <span>Shop Photos</span>
                                <span className="text-[10px] bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full font-bold">
                                  {shopPhotosList.length}
                                </span>
                              </div>
                              <div className="text-xs text-slate-500 font-medium mt-0.5">Showcase photos for customers</div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                          </button>

                          {/* Shop QR Code */}
                          <button
                            type="button"
                            onClick={() => { setToolsDropdownOpen(false); setQrModalOpen(true); }}
                            className="w-full flex items-center gap-3.5 p-4 rounded-2xl bg-white border border-[#DCE9E3] hover:border-indigo-400 hover:shadow-md transition-all text-left group cursor-pointer active:scale-[0.99]"
                          >
                            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                              <QrCode className="w-5 h-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-black text-[#283B3D]">Shop QR Code</div>
                              <div className="text-xs text-slate-500 font-medium mt-0.5">Print branded shop QR display</div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                          </button>

                          {/* Counters & Chairs */}
                          <button
                            type="button"
                            onClick={() => { setToolsDropdownOpen(false); setStationModalOpen(true); }}
                            className="w-full flex items-center gap-3.5 p-4 rounded-2xl bg-white border border-[#DCE9E3] hover:border-purple-400 hover:shadow-md transition-all text-left group cursor-pointer active:scale-[0.99]"
                          >
                            <div className="w-11 h-11 rounded-2xl bg-purple-50 text-purple-700 border border-purple-200 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                              <Users className="w-5 h-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-black text-[#283B3D] flex items-center gap-2 flex-wrap">
                                <span>Counters &amp; Chairs</span>
                                <span className="text-[10px] bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full font-bold">
                                  {stationsList.filter(s => s.active).length} Active
                                </span>
                              </div>
                              <div className="text-xs text-slate-500 font-medium mt-0.5">Multi-chair stations &amp; operators</div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-purple-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                          </button>
                        </div>
                      </div>

                      {/* Section 2: Alerts & Day Register */}
                      <div className="space-y-3">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-400 px-1 block">
                          Alerts &amp; Register
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {/* Flash Delay Alert */}
                          <button
                            type="button"
                            onClick={() => { setToolsDropdownOpen(false); setBroadcastModalOpen(true); }}
                            className="w-full flex items-center gap-3.5 p-4 rounded-2xl bg-white border border-[#DCE9E3] hover:border-amber-400 hover:shadow-md transition-all text-left group cursor-pointer active:scale-[0.99]"
                          >
                            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform border ${activeBroadcast ? 'bg-amber-500 text-white border-amber-600' : 'bg-amber-50 text-amber-700 border-amber-200'
                              }`}>
                              <Radio className="w-5 h-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-black text-amber-900 flex items-center gap-2 flex-wrap">
                                <span>Flash Delay Alert</span>
                                {activeBroadcast && (
                                  <span className="text-[9px] bg-amber-500 text-white px-2 py-0.5 rounded-full font-black animate-pulse">
                                    LIVE
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-amber-800/70 font-medium mt-0.5">Broadcast delay message to waiting customers</div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                          </button>

                          {/* Day-End Close */}
                          <button
                            type="button"
                            onClick={() => { setToolsDropdownOpen(false); setResetModalOpen(true); }}
                            className="w-full flex items-center gap-3.5 p-4 rounded-2xl bg-white border border-[#DCE9E3] hover:border-[#283B3D] hover:shadow-md transition-all text-left group cursor-pointer active:scale-[0.99]"
                          >
                            <div className="w-11 h-11 rounded-2xl bg-[#283B3D] text-white flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                              <Moon className="w-5 h-5 text-[#F2A15A]" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-black text-[#283B3D]">Day-End Close</div>
                              <div className="text-xs text-slate-500 font-medium mt-0.5">Close register &amp; finalize today&apos;s ledger</div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-[#283B3D] group-hover:translate-x-0.5 transition-all shrink-0" />
                          </button>
                        </div>
                      </div>

                      {/* Section 3: Maintenance */}
                      <div className="space-y-3">
                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-400 px-1 block">
                          Queue Maintenance
                        </span>
                        <button
                          type="button"
                          onClick={() => { setToolsDropdownOpen(false); handleClearAllDummyData(); }}
                          className="w-full flex items-center gap-3.5 p-4 rounded-2xl bg-rose-50/70 border border-rose-200 hover:bg-rose-50 hover:border-rose-300 hover:shadow-sm transition-all text-left group cursor-pointer active:scale-[0.99]"
                        >
                          <div className="w-11 h-11 rounded-2xl bg-white text-rose-600 border border-rose-200 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                            <Trash2 className="w-5 h-5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-black text-rose-700">Fresh Clean</div>
                            <div className="text-xs text-rose-600/80 font-medium mt-0.5">Clear old queue tokens</div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-rose-300 group-hover:text-rose-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

        </div>

      </div>

      {/* Real-time Announcement Banner */}
      <AnimatePresence>
        {announcementMsg && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="fixed top-3 left-1/2 -translate-x-1/2 z-[90] max-w-md w-[calc(100%-2rem)] p-3 rounded-2xl bg-[#176B65] text-white font-bold text-xs flex items-center justify-between gap-2 shadow-xl border border-white/15"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#F2A15A] animate-pulse" />
              <span>{announcementMsg}</span>
            </div>
            <button onClick={() => setAnnouncementMsg('')} className="text-white/80 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active Smart Break / Pause Banner (BRD FR-707) */}
      <AnimatePresence>
        {(shopStatus === 'PAUSED' || breakRemainingSeconds > 0) && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 text-white shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-2 border-amber-300"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0">
                <Coffee className="w-5 h-5 text-white animate-bounce" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs uppercase tracking-wider font-black bg-white/20 px-2.5 py-0.5 rounded-md">
                    Queue Paused • {breakReason || 'Break in Progress'}
                  </span>
                  {breakRemainingSeconds > 0 ? (
                    <span className="text-xs font-mono font-black bg-black/40 px-2.5 py-0.5 rounded-md text-amber-200">
                      ⏳ {formatTimer(breakRemainingSeconds)} remaining
                    </span>
                  ) : (
                    <span className="text-xs font-bold bg-black/30 px-2 py-0.5 rounded-md text-amber-100">
                      Indefinite Pause
                    </span>
                  )}
                </div>
                <p className="text-xs text-amber-100 font-semibold mt-1">
                  Customer pass screens are displaying: &ldquo;{breakReason || 'Counter paused'}&rdquo;.
                  {breakResumeTimeDisplay ? ` Auto-resume set for ~${breakResumeTimeDisplay}.` : ' Ready to resume anytime.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
              <button
                type="button"
                onClick={() => setBreakModalOpen(true)}
                className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-all cursor-pointer border border-white/20 text-center"
              >
                Change Break
              </button>
              <button
                type="button"
                onClick={handleEndBreak}
                className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-white text-amber-900 hover:bg-amber-100 text-xs font-black shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
              >
                <PlayCircle className="w-4 h-4 text-emerald-700" />
                <span>Resume Now</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active Emergency Flash Queue Broadcast Alert Banner (BRD FR-708 / FR-405) */}
      <AnimatePresence>
        {activeBroadcast && activeBroadcast.active && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className={`p-4 sm:p-5 rounded-3xl text-white shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-2 ${activeBroadcast.severity === 'CRITICAL'
              ? 'bg-gradient-to-r from-rose-700 via-rose-600 to-rose-700 border-rose-300'
              : activeBroadcast.severity === 'INFO'
                ? 'bg-gradient-to-r from-teal-700 via-teal-600 to-teal-700 border-teal-300'
                : 'bg-gradient-to-r from-amber-700 via-amber-600 to-amber-700 border-amber-300'
              }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0">
                <Siren className="w-5 h-5 text-white animate-pulse" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] uppercase tracking-wider font-black bg-white/25 px-2.5 py-0.5 rounded-md flex items-center gap-1.5">
                    <Radio className="w-3 h-3 animate-ping" />
                    Emergency Flash Broadcast • {activeBroadcast.reason}
                  </span>
                  {activeBroadcast.delayMinutes > 0 && (
                    <span className="text-xs font-mono font-black bg-black/40 px-2.5 py-0.5 rounded-md text-amber-200">
                      ⏱️ +{activeBroadcast.delayMinutes}m delay added to all customer passes
                    </span>
                  )}
                  <span className="text-[10px] font-bold bg-white/15 px-2 py-0.5 rounded-md text-white/90">
                    Live across all customer passes
                  </span>
                </div>
                <p className="text-xs text-white/95 font-semibold">
                  &ldquo;{activeBroadcast.message}&rdquo;
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
              <button
                type="button"
                onClick={() => setBroadcastModalOpen(true)}
                className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold transition-all cursor-pointer border border-white/30 text-center"
              >
                Edit Alert
              </button>
              <button
                type="button"
                onClick={handleClearBroadcast}
                className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-white text-slate-900 hover:bg-white/90 text-xs font-black shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Dismiss & Restore</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ========================================================= */}
      {/* SECTION TABS: LIVE COUNTER vs DAILY ANALYTICS (BRD FR-710) */}
      {/* ========================================================= */}

      {/* Mobile Tab Dropdown Selector (Clean & Zero-Overflow) */}
      <div className="sm:hidden relative w-full">
        {(() => {
          const currentTabInfo = {
            COUNTER: { label: 'Live Counter', icon: Store, badge: `${waitingQueue.length} Waiting`, badgeClass: 'bg-emerald-100 text-[#176B65]' },
            ANALYTICS: { label: 'Analytics', icon: BarChart3, badge: 'Reports', badgeClass: 'bg-[#F2A15A]/20 text-[#D97706]' },
            KHATA: { label: 'Credit Ledger', icon: BookOpen, badge: `₹${khataList.reduce((acc, c) => acc + (c.totalPending || 0), 0).toLocaleString('en-IN')} Due`, badgeClass: 'bg-rose-100 text-rose-800' },
            PROFILE: { label: 'Shop Profile', icon: Settings, badge: 'Timings', badgeClass: 'bg-emerald-100 text-emerald-800' },
            REVIEWS: { label: 'Reviews', icon: Star, badge: totalReviewsCount > 0 ? `★ ${avgRating}` : '0', badgeClass: 'bg-amber-100 text-amber-900' },
          }[activeTab] || { label: 'Live Counter', icon: Store, badge: `${waitingQueue.length} Waiting`, badgeClass: 'bg-emerald-100 text-[#176B65]' };

          const CurrentIcon = currentTabInfo.icon;

          return (
            <>
              <button
                type="button"
                onClick={() => setTabDropdownOpen(!tabDropdownOpen)}
                className="w-full bg-white p-3 rounded-2xl border border-[#DCE9E3] shadow-xs flex items-center justify-between text-left cursor-pointer active:scale-[0.99] transition-all"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#176B65] text-white flex items-center justify-center shrink-0">
                    <CurrentIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">Active Section</div>
                    <div className="text-xs font-black text-[#283B3D] truncate">
                      {currentTabInfo.label}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${currentTabInfo.badgeClass}`}>
                    {currentTabInfo.badge}
                  </span>
                  <div className={`w-7 h-7 rounded-lg bg-[#F3F1E9] flex items-center justify-center text-[#283B3D] transition-transform duration-200 ${tabDropdownOpen ? 'rotate-180' : ''}`}>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </div>
                </div>
              </button>

              <AnimatePresence>
                {tabDropdownOpen && (
                  <>
                    <div className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px]" onClick={() => setTabDropdownOpen(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.98 }}
                      transition={{ duration: 0.15 }}
                      className="absolute left-0 right-0 top-full mt-2 z-50 bg-white rounded-3xl border border-[#DCE9E3] shadow-2xl p-2.5 space-y-1 overflow-y-auto no-scrollbar max-h-[70vh]"
                    >
                      {[
                        { id: 'COUNTER', label: 'Live Counter', icon: Store, badge: `${waitingQueue.length} Waiting`, badgeClass: 'bg-emerald-100 text-[#176B65]' },
                        { id: 'ANALYTICS', label: 'Analytics', icon: BarChart3, badge: 'Reports', badgeClass: 'bg-[#F2A15A]/20 text-[#D97706]' },
                        { id: 'KHATA', label: 'Credit Ledger', icon: BookOpen, badge: `₹${khataList.reduce((acc, c) => acc + (c.totalPending || 0), 0).toLocaleString('en-IN')}`, badgeClass: 'bg-rose-100 text-rose-800' },
                        { id: 'PROFILE', label: 'Shop Profile', icon: Settings, badge: 'Timings', badgeClass: 'bg-emerald-100 text-emerald-800' },
                        { id: 'REVIEWS', label: 'Reviews', icon: Star, badge: totalReviewsCount > 0 ? `★ ${avgRating}` : '0', badgeClass: 'bg-amber-100 text-amber-900' },
                      ].map((tab) => {
                        const TabIcon = tab.icon;
                        const isSelected = activeTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              setActiveTab(tab.id);
                              setTabDropdownOpen(false);
                            }}
                            className={`w-full flex items-center justify-between p-2.5 rounded-2xl transition-all cursor-pointer ${isSelected
                              ? 'bg-[#176B65] text-white shadow-sm font-black'
                              : 'hover:bg-[#DCE9E3]/40 text-[#283B3D] font-bold'
                              }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${isSelected ? 'bg-white/20 text-white' : 'bg-[#DCE9E3] text-[#176B65]'
                                }`}>
                                <TabIcon className="w-3.5 h-3.5" />
                              </div>
                              <span className="text-xs truncate">{tab.label}</span>
                            </div>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${isSelected ? 'bg-white/20 text-white' : tab.badgeClass
                              }`}>
                              {tab.badge}
                            </span>
                          </button>
                        );
                      })}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </>
          );
        })()}
      </div>

      {/* Desktop Tab Strip (Responsive Wrap - Zero Horizontal Scroll) */}
      <div className="hidden sm:inline-block max-w-full bg-white p-1.5 sm:p-2 rounded-3xl border border-[#DCE9E3] shadow-xs">
        <div className="flex flex-wrap items-center justify-start gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('COUNTER')}
            className={`whitespace-nowrap px-3 py-2 rounded-2xl font-black text-xs transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === 'COUNTER'
              ? 'bg-[#176B65] text-white shadow-md'
              : 'text-[#283B3D]/70 hover:bg-[#DCE9E3]/40'
              }`}
          >
            <Store className="w-3.5 h-3.5 shrink-0" />
            <span>Live Counter</span>
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${activeTab === 'COUNTER' ? 'bg-white/20 text-white' : 'bg-[#DCE9E3] text-[#176B65]'
              }`}>
              {waitingQueue.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ANALYTICS')}
            className={`whitespace-nowrap px-3 py-2 rounded-2xl font-black text-xs transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === 'ANALYTICS'
              ? 'bg-[#176B65] text-white shadow-md'
              : 'text-[#283B3D]/70 hover:bg-[#DCE9E3]/40'
              }`}
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            <span>Analytics</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('KHATA')}
            className={`whitespace-nowrap px-3 py-2 rounded-2xl font-black text-xs transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === 'KHATA'
              ? 'bg-[#176B65] text-white shadow-md'
              : 'text-[#283B3D]/70 hover:bg-[#DCE9E3]/40'
              }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Credit Ledger</span>
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${activeTab === 'KHATA' ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-800 border border-rose-200'
              }`}>
              ₹{khataList.reduce((acc, c) => acc + (c.totalPending || 0), 0).toLocaleString('en-IN')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('PROFILE')}
            className={`whitespace-nowrap px-3 py-2 rounded-2xl font-black text-xs transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === 'PROFILE'
              ? 'bg-[#176B65] text-white shadow-md'
              : 'text-[#283B3D]/70 hover:bg-[#DCE9E3]/40'
              }`}
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span>Shop Profile</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('REVIEWS')}
            className={`whitespace-nowrap px-3 py-2 rounded-2xl font-black text-xs transition-all flex items-center gap-1.5 cursor-pointer ${activeTab === 'REVIEWS'
              ? 'bg-[#176B65] text-white shadow-md'
              : 'text-[#283B3D]/70 hover:bg-[#DCE9E3]/40'
              }`}
          >
            <Star className="w-3.5 h-3.5 text-[#F2A15A] shrink-0" />
            <span>Reviews</span>
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${activeTab === 'REVIEWS' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900 border border-amber-300'
              }`}>
              {totalReviewsCount > 0 ? `★ ${avgRating}` : '0'}
            </span>
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* TAB 1: LIVE COUNTER CALLING STATION                      */}
      {/* ========================================================= */}
      {activeTab === 'COUNTER' && (
        <div className="space-y-6">
          {/* KEY METRICS SUMMARY (Balanced 2x2 on Mobile, 4-across on Desktop) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 w-full">
            <div className="urban-card rounded-2xl p-3.5 sm:p-4 space-y-0.5">
              <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider">Waiting</span>
              <div className="text-2xl sm:text-3xl font-token font-bold text-[#176B65]">
                {waitingQueue.length}
              </div>
              <span className="text-[11px] text-[#283B3D]/60 font-medium block">In line now</span>
            </div>

            <div className="urban-card rounded-2xl p-3.5 sm:p-4 space-y-0.5">
              <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider">Served</span>
              <div className="text-2xl sm:text-3xl font-token font-bold text-[#283B3D]">
                {todayCompletedCount}
              </div>
              <span className="text-[11px] text-emerald-700 font-medium block">Completed today</span>
            </div>

            <div className="urban-card rounded-2xl p-3.5 sm:p-4 space-y-0.5 bg-gradient-to-br from-white to-emerald-50/50 border-emerald-200">
              <span className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider flex items-center gap-1">
                <IndianRupee className="w-3 h-3 text-emerald-700" />
                <span>Earnings</span>
              </span>
              <div className="text-2xl sm:text-3xl font-token font-bold text-emerald-700 truncate">
                ₹{Array.from(uniqueCompletedMap.values())
                  .reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
                  .toLocaleString('en-IN')}
              </div>
              <span className="text-[11px] text-emerald-700 font-medium block">Today&apos;s total</span>
            </div>

            <div className="urban-card rounded-2xl p-3.5 sm:p-4 space-y-0.5">
              <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider">Skipped</span>
              <div className="text-2xl sm:text-3xl font-token font-bold text-amber-600">
                {absentList.length}
              </div>
              <span className="text-[11px] text-[#283B3D]/60 font-medium block">No-show today</span>
            </div>
          </div>

          {/* DAILY QUEUE CAPACITY & TOKEN CAP BAR */}
          <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#DCE9E3] shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${isCapReached ? 'bg-rose-100 text-rose-700' : capPercent >= 80 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-[#176B65]'
                  }`}>
                  <Gauge className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs sm:text-sm font-black text-[#283B3D]">Daily Token Limit</span>
                    {isCapEnabled ? (
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isCapReached
                        ? 'bg-rose-100 text-rose-700 animate-pulse'
                        : 'bg-emerald-100 text-emerald-800'
                        }`}>
                        {isCapReached ? 'Full' : 'Active'}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        Off
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#283B3D]/70 font-semibold mt-0.5">
                    {isCapEnabled ? (
                      <>
                        <span className="font-black text-[#176B65]">{todayIssuedCount} / {dailyTokenCap}</span> tokens today
                      </>
                    ) : (
                      'Unlimited tokens'
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                {isCapEnabled && (
                  <button
                    type="button"
                    onClick={() => handleQuickExpandCap(10)}
                    className="flex-1 sm:flex-none justify-center px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-emerald-800 transition-colors flex items-center gap-1 cursor-pointer active:scale-95"
                    title="Add 10 more tokens for today"
                  >
                    <span>+10</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setTempCapInput(dailyTokenCap);
                    setCapModalOpen(true);
                  }}
                  className="flex-1 sm:flex-none justify-center px-3.5 py-2 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] border border-[#DCE9E3] text-xs font-bold text-[#283B3D] transition-colors flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#176B65]" />
                  <span>Edit Limit</span>
                </button>
              </div>
            </div>

            {/* Capacity Progress Bar */}
            {isCapEnabled && (
              <div className="space-y-1.5 pt-0.5">
                <div className="h-2 w-full bg-[#F3F1E9] rounded-full overflow-hidden border border-[#DCE9E3]">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${capPercent >= 100
                      ? 'bg-rose-500'
                      : capPercent >= 80
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                      }`}
                    style={{ width: `${Math.min(capPercent, 100)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-bold text-[#283B3D]/60">
                  <span>{todayIssuedCount} issued</span>
                  <span className={capPercent >= 80 ? 'text-amber-700 font-black' : 'text-[#176B65]'}>
                    {tokensRemainingToday} left
                  </span>
                </div>
              </div>
            )}

            {/* Cap Reached Warning Alert */}
            {isCapEnabled && isCapReached && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3 text-rose-800">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="text-xs font-bold">
                    Daily token limit reached! Online token generation is paused to protect queue service quality.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleQuickExpandCap(10)}
                  className="px-3 py-1 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 shrink-0 cursor-pointer shadow-xs active:scale-95"
                >
                  Expand +10
                </button>
              </div>
            )}
          </div>

          {/* ========================================================= */}
          {/* MAIN TWO-COLUMN WORKSPACE: NOW SERVING & QUEUE LIST       */}
          {/* ========================================================= */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

            {/* LEFT COLUMN (lg:col-span-7): PRIMARY CALLING STATION */}
            <div className="lg:col-span-7 space-y-6">

              {/* NOW SERVING HERO CARD */}
              <div className="bg-[#283B3D] text-[#F3F1E9] rounded-3xl p-5 sm:p-7 space-y-5 shadow-xl relative overflow-hidden border-4 border-[#176B65]">
                <div className="absolute top-0 right-0 w-64 h-64 bg-[#176B65]/20 rounded-full blur-3xl pointer-events-none"></div>

                {/* Header: Clean Calling Desk & Multi-Station Status */}
                <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-emerald-300 bg-emerald-500/20 border border-emerald-400/30 px-3 py-1.5 rounded-xl">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                    <span>{stationsList.filter(s => s.active).length > 0 ? "Calling Desk" : "Live Desk"}</span>
                  </span>
                  {stationsList.filter(s => s.active).length > 0 && (
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-200 bg-black/35 border border-white/15 px-3 py-1.5 rounded-xl">
                      <Users className="w-3.5 h-3.5 text-[#F2A15A] shrink-0" />
                      <span className="font-mono font-black text-white">
                        {stationsList.filter(s => s.active && s.currentToken).length}/{stationsList.filter(s => s.active).length} Active
                      </span>
                    </div>
                  )}
                </div>

                {/* Live Multi-Staff Chairs Service: Collapsible Grid (Scalable for 8-9+ Counters) */}
                {stationsList.filter(s => s.active).length > 0 && (() => {
                  const activeStList = stationsList.filter(s => s.active);
                  const freeCount = activeStList.filter(s => !s.currentToken).length;
                  const busyCount = activeStList.length - freeCount;

                  return (
                    <details className="group/chairs bg-black/25 rounded-2xl border border-white/10 overflow-hidden" open={activeStList.length <= 4}>
                      <summary className="px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer list-none hover:bg-white/5 transition-colors">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300 min-w-0">
                          <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="truncate">Chairs Status</span>
                          <span className="text-[10px] text-slate-400 font-semibold shrink-0">
                            ({activeStList.length})
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-black text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded-md border border-emerald-400/25">
                            🟢 {freeCount} Free
                          </span>
                          {busyCount > 0 && (
                            <span className="text-[10px] font-black text-rose-300 bg-rose-500/15 px-2 py-0.5 rounded-md border border-rose-400/25">
                              🔴 {busyCount} Busy
                            </span>
                          )}
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-open/chairs:rotate-180 transition-transform shrink-0" />
                        </div>
                      </summary>

                      <div className="px-3 pb-3 pt-2 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {activeStList.map(st => {
                          const isBusy = !!st.currentToken;
                          const attStatus = st.attendanceStatus || (st.paused ? 'BREAK' : 'PRESENT');
                          const isAbsent = attStatus === 'ABSENT';
                          const isBreak = attStatus === 'BREAK';
                          const timerSec = st.timerSeconds || 0;
                          const startedLabel = isBusy
                            ? new Date(Date.now() - timerSec * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            : '';
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => {
                                setChairDetailPage(1);
                                setSelectedChairDetailId(st.id);
                              }}
                              title={`Click to view ${st.name} details, Counter Link & PIN`}
                              className={`px-2.5 py-2 rounded-xl text-xs font-bold flex flex-col gap-1 border text-left cursor-pointer transition-all hover:ring-1 hover:ring-white/30 active:scale-98 min-w-0 ${
                                isAbsent
                                  ? 'bg-rose-950/40 border-rose-400/40 text-rose-200 hover:bg-rose-900/40'
                                  : isBreak
                                    ? 'bg-amber-500/15 border-amber-400/40 text-amber-200 hover:bg-amber-500/25'
                                    : isBusy
                                      ? 'bg-rose-500/10 border-rose-400/30 text-rose-200 hover:bg-rose-500/20'
                                      : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300 hover:bg-emerald-500/25'
                              }`}
                            >
                              <div className="w-full flex items-center justify-between gap-1.5 min-w-0">
                                <span className="text-white font-extrabold truncate">{st.name}</span>
                                {isAbsent ? (
                                  <span className="text-[10px] font-black text-rose-200 bg-rose-500/30 px-1.5 py-0.5 rounded shrink-0">
                                    Absent
                                  </span>
                                ) : isBreak ? (
                                  <span className="text-[10px] font-black text-amber-200 bg-amber-500/30 px-1.5 py-0.5 rounded shrink-0">
                                    ☕ Break
                                  </span>
                                ) : isBusy ? (
                                  <span className="text-[10px] font-black text-rose-300 bg-rose-500/20 px-1.5 py-0.5 rounded shrink-0">
                                    🔴 {formatTokenNum(st.currentToken.tokenNumber)}
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-black text-emerald-300 bg-emerald-500/20 px-1.5 py-0.5 rounded shrink-0">
                                    🟢 Free
                                  </span>
                                )}
                              </div>
                              <div className="w-full flex items-center justify-between gap-1 text-[10px]">
                                {isBusy ? (
                                  <>
                                    <span className="font-token font-black text-amber-300">
                                      ⏱ {formatTimer(timerSec)}
                                    </span>
                                    <span className="text-slate-300/80 font-semibold truncate">
                                      Since {startedLabel}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-slate-200/80 font-semibold truncate">
                                      {isAbsent ? 'Off Today' : isBreak ? 'Paused' : (st.staffName || 'Ready')}
                                    </span>
                                    <span className="text-slate-300/80 font-bold shrink-0">
                                      PIN / Link ▸
                                    </span>
                                  </>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </details>
                  );
                })()}

                {/* Ready for Cashier Billing Queue Bar (Select Customer -> Full-Page View) */}
                {readyForBillingList.length > 0 && (() => {
                  const groupedBillingList = groupReadyForBillingList(readyForBillingList);
                  return (
                    <div className="bg-gradient-to-r from-amber-500/20 via-amber-500/10 to-emerald-500/10 border border-amber-400/40 rounded-2xl p-3 sm:p-3.5 shadow-sm space-y-2.5">
                      {/* Header */}
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center font-black shadow-xs shrink-0">
                          <Receipt className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs sm:text-sm font-black text-amber-200">
                              Ready for Billing
                            </span>
                            <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider bg-amber-400 text-slate-950 px-2 py-0.5 rounded-full shadow-2xs shrink-0">
                              {groupedBillingList.length} Pending
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-300">
                            Completed at chairs
                          </p>
                        </div>
                      </div>

                      {/* Select Customer Button -> Opens Full-Page Customer Selection */}
                      <button
                        type="button"
                        onClick={() => {
                          setBillingPage(1);
                          setBillingDeskModalOpen(true);
                        }}
                        className="w-full bg-black/40 hover:bg-black/55 text-white text-xs font-bold py-2.5 px-3.5 rounded-xl border border-amber-400/40 focus:border-amber-400 focus:outline-none transition-all cursor-pointer shadow-xs flex items-center justify-between gap-2 active:scale-[0.99]"
                      >
                        <span className="truncate">
                          🧾 Select Customer ({groupedBillingList.length} Pending)
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      </button>
                    </div>
                  );
                })()}

                {(() => {
                  // Resolve which customer should be active on the Reception / Billing Desk
                  // 1. If any customer is ready for billing (completed at chair), show them for cashier checkout
                  // 2. Else if an intake customer is called from waiting queue and NOT yet seated, show them to assign chair
                  // 3. If shop is idle/empty, or customer is completed or seated at a chair, NEVER show on desk!
                  const billingCustCandidate = (servingToken && readyForBillingList.some(rb => isTokenMatch(rb, servingToken)))
                    ? readyForBillingList.find(rb => isTokenMatch(rb, servingToken))
                    : (readyForBillingList.length > 0 ? readyForBillingList[0] : null);

                  const isServingTokenCompleted = servingToken && (
                    isCompletedToken(servingToken) ||
                    completedList.some(c => isTokenMatch(c, servingToken)) ||
                    loadShopCompleted(activeShop).some(c => isTokenMatch(c, servingToken))
                  );
                  const isSeatedAtChair = servingToken && isCustomerSeatedAtStation(servingToken, stationsList);
                  const isShopEmpty = waitingQueue.length === 0 && stationsList.every(st => !st.currentToken) && readyForBillingList.length === 0;

                  const intakeCustCandidate = (!billingCustCandidate && servingToken && !isSeatedAtChair && !isServingTokenCompleted && !isShopEmpty)
                    ? servingToken
                    : null;

                  const deskCustomer = (!isShopEmpty && (billingCustCandidate || intakeCustCandidate)) ? (billingCustCandidate || intakeCustCandidate) : null;
                  const isReadyForBilling = !!billingCustCandidate;
                  const hasActiveStations = stationsList.filter(s => s.active).length > 0;

                  if (!deskCustomer) {
                    if (waitingQueue.length > 0) {
                      const nextCust = waitingQueue[0];
                      const parsed = parseCustomerAndServices(nextCust.customerName, nextCust.service);
                      const tokenDisplay = formatTokenNum(nextCust.tokenNumber);
                      return (
                        <div className="space-y-3.5 pt-1">
                          <div className="bg-black/30 p-4 rounded-2xl border border-white/10 space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <span className="text-[11px] uppercase font-extrabold text-amber-300 tracking-wider">
                                  Next in Queue
                                </span>
                                <div className="text-4xl font-token font-bold text-white tracking-tight mt-0.5">
                                  {tokenDisplay}
                                </div>
                              </div>
                              <div className="text-right space-y-1 min-w-0">
                                <span className="text-base font-black text-[#DCE9E3] block truncate">{parsed.cleanName}</span>
                                <div className="flex flex-wrap justify-end items-center gap-1.5">
                                  <span className="text-[11px] font-bold text-amber-200 bg-amber-500/20 px-2 py-0.5 rounded-md">
                                    ~{nextCust.serviceDurationMin || 15}m service
                                  </span>
                                  <span className="text-[11px] font-bold text-emerald-300 bg-emerald-500/20 px-2 py-0.5 rounded-md">
                                    {nextCust.estWaitMin > 0 ? `~${nextCust.estWaitMin}m wait` : 'Ready now'}
                                  </span>
                                  {(nextCust.groupSize || 1) > 1 && (
                                    <span className="text-[11px] text-slate-300 font-semibold">
                                      • {nextCust.groupSize} people
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-white/10 space-y-1">
                              {parsed.items.length > 0 && parsed.items[0] !== 'General Service' ? (
                                <>
                                  {parsed.items.map((svcItem, sIdx) => (
                                    <div key={sIdx} className="text-xs font-semibold text-amber-100 bg-white/5 px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2">
                                      <span className="truncate">{sIdx + 1}. {svcItem}</span>
                                    </div>
                                  ))}
                                  {parsed.totalCost && (
                                    <div className="flex items-center justify-between text-xs font-black text-emerald-300 pt-1 px-1">
                                      <span>Total</span>
                                      <span>{parsed.totalCost}</span>
                                    </div>
                                  )}
                                </>
                              ) : (
                                <div className="text-xs font-semibold text-amber-100/90">General Service</div>
                              )}
                            </div>
                          </div>

                          {/* Call Next Button / Chairs Full indicator for Next Customer */}
                          {allChairsFull ? (
                            <div className="w-full py-3.5 px-4 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-between gap-3 text-amber-200">
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-xl bg-amber-400/20 text-amber-300 flex items-center justify-center shrink-0">
                                  <Users className="w-4 h-4 text-amber-300" />
                                </div>
                                <div className="text-left">
                                  <p className="text-xs font-black text-white">All Chairs are Full ({activeStations.length}/{activeStations.length} Busy)</p>
                                  <p className="text-[10px] text-slate-300">All chairs are currently busy. Call Next will appear as soon as a chair is free.</p>
                                </div>
                              </div>
                              <span className="text-[10px] font-bold bg-amber-400/20 text-amber-300 px-2.5 py-1 rounded-lg shrink-0 border border-amber-400/30">
                                Chairs Full ⏳
                              </span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={handleCallNext}
                              className="w-full py-4 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-black text-sm shadow-lg flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all"
                            >
                              <Volume2 className="w-5 h-5 text-[#F2A15A]" />
                              <span>Call Next Customer ({waitingQueue[0].tokenNumber})</span>
                            </button>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div className="text-center py-8 space-y-3">
                        <Store className="w-10 h-10 text-slate-400 mx-auto" />
                        <div className="space-y-1">
                          <h3 className="text-lg sm:text-xl font-black text-white">
                            {stationsList.some(s => s.active && s.currentToken)
                              ? `${stationsList.filter(s => s.active && s.currentToken).length} Customer(s) Serving in Counters`
                              : "Queue is Empty"}
                          </h3>
                          <p className="text-xs text-slate-400">
                            {stationsList.some(s => s.active && s.currentToken)
                              ? "All waiting customers have been dispatched to counters. Chairs are actively serving."
                              : "No customers currently waiting in line."}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  const parsedCust = parseCustomerAndServices(deskCustomer.customerName, deskCustomer.service);
                  const deskGroupStatus = isReadyForBilling ? getGroupBillingStatus(deskCustomer, null) : null;

                  return (
                    <div className="space-y-5">
                      {/* Customer Header info */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-xs uppercase font-extrabold tracking-wider ${isReadyForBilling ? 'text-amber-300' : 'text-slate-400'}`}>
                              {isReadyForBilling
                                ? 'Ready for Bill'
                                : 'Next Customer'
                              }
                            </span>
                            {deskGroupStatus?.isGroup && (
                              <span className="text-[10px] font-bold text-amber-200 bg-amber-500/20 px-2 py-0.5 rounded-md">
                                Group {deskGroupStatus.readyMembers.length}/{deskGroupStatus.totalGroupCount}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDismissServingToken(deskCustomer)}
                              className="text-[10px] font-bold text-slate-400 hover:text-white bg-white/10 hover:bg-white/20 px-2 py-0.5 rounded-lg transition-colors cursor-pointer"
                              title="Dismiss"
                            >
                              ✕ Dismiss
                            </button>
                          </div>
                          <div className="text-5xl font-token font-bold text-white tracking-tight mt-1">
                            {formatTokenNum(deskCustomer.tokenNumber)}
                          </div>
                        </div>

                        <div className="sm:text-right space-y-1.5">
                          <span className="text-lg font-black text-[#DCE9E3] block">{parsedCust.cleanName}</span>
                          <div className="flex items-center gap-2 justify-start sm:justify-end flex-wrap">
                            <span className="text-xs text-slate-400">
                              {deskCustomer.customerPhone && deskCustomer.customerPhone !== 'Offline' ? `+91 ${deskCustomer.customerPhone}` : 'Walk-in'}
                            </span>
                            {deskCustomer.customerPhone && deskCustomer.customerPhone !== 'Offline' && (
                              <div className="flex items-center gap-1.5">
                                <a
                                  href={`tel:${deskCustomer.customerPhone}`}
                                  className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[#DCE9E3] text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                  title="Call"
                                >
                                  <PhoneCall className="w-3 h-3 text-emerald-400" />
                                  <span>Call</span>
                                </a>
                                <button
                                  type="button"
                                  onClick={() => handleDirectWhatsAppSend(deskCustomer, 'SERVING_NOW')}
                                  className="px-2 py-0.5 rounded-lg bg-[#25D366] hover:bg-[#20ba59] text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-all"
                                  title="WhatsApp"
                                >
                                  <MessageCircle className="w-3 h-3 fill-current" />
                                  <span>WhatsApp</span>
                                </button>
                              </div>
                            )}
                          </div>

                          <p className="text-xs text-amber-200 font-semibold sm:text-right">
                            {parsedCust.items.length > 0 && parsedCust.items[0] !== 'General Service'
                              ? parsedCust.items.join(', ')
                              : 'General Service'}
                          </p>
                        </div>
                      </div>

                      {/* Station Assignment: ONLY show for customers who need to be assigned to a chair (NOT for ready-for-billing) */}
                      {!isReadyForBilling && hasActiveStations && (
                        <div className="pt-3 border-t border-white/10 space-y-2">
                          <div className="flex items-center justify-between text-xs font-bold text-slate-300">
                            <span className="flex items-center gap-1.5 text-emerald-300">
                              <Users className="w-4 h-4 text-[#F2A15A]" />
                              <span>Assign to Chair / Counter:</span>
                            </span>
                            <span className="text-[10px] text-slate-400">Select chair or counter below</span>
                          </div>

                          {/* Dropdown Selector for 10-15 Chairs / Counters */}
                          <div className="relative">
                            <select
                              value={
                                deskCustomer.assignedStation?.id ||
                                stationsList.find(s => s.name === (deskCustomer.assignedStation?.name || deskCustomer.assignedStation))?.id ||
                                ""
                              }
                              onChange={(e) => {
                                const selectedId = e.target.value;
                                if (!selectedId) return;
                                const st = stationsList.find(s => s.id === selectedId);
                                if (st) handleAssignStationToServingToken(st, deskCustomer);
                              }}
                              className="w-full appearance-none bg-[#174642] hover:bg-[#123936] focus:bg-[#0e2f2c] text-white text-xs sm:text-sm font-bold py-3 pl-3.5 pr-10 rounded-2xl border border-white/20 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/40 transition-all cursor-pointer shadow-sm"
                            >
                              <option value="" disabled className="bg-[#283B3D] text-slate-400">
                                -- 💈 Select Chair / Counter to Send Customer --
                              </option>
                              {stationsList.filter(s => s.active).map(st => {
                                const isBusy = !!st.currentToken;
                                const statusTag = isBusy
                                  ? `🔴 Busy: ${st.currentToken.customerName || 'Customer'} (${formatTokenNum(st.currentToken.tokenNumber)})`
                                  : "🟢 Free / Ready";
                                return (
                                  <option
                                    key={st.id}
                                    value={st.id}
                                    disabled={isBusy}
                                    className={isBusy ? "bg-slate-700 text-slate-400 py-2 cursor-not-allowed" : "bg-[#283B3D] text-white py-2"}
                                  >
                                    {st.name} {st.role ? `(${st.role})` : ''} — [{statusTag}]
                                  </option>
                                );
                              })}
                            </select>
                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5 text-emerald-300">
                              <ChevronDown className="w-4 h-4" />
                            </div>
                          </div>

                          {/* Quick 1-Tap Horizontal Scroll Chips */}
                          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 pb-0.5">
                            <span className="text-[10px] text-slate-400 shrink-0 font-medium mr-1">Quick 1-Tap:</span>
                            {stationsList.filter(s => s.active).map(st => {
                              const isBusy = !!st.currentToken;
                              return (
                                <button
                                  key={st.id}
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => !isBusy && handleAssignStationToServingToken(st, deskCustomer)}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 ${isBusy
                                    ? 'bg-slate-800/60 text-slate-500 border border-white/5 cursor-not-allowed opacity-75'
                                    : 'bg-white/10 hover:bg-white/20 text-white border border-white/20 active:scale-95 cursor-pointer'
                                    }`}
                                >
                                  <span>{st.name}</span>
                                  {isBusy ? (
                                    <span className="text-[9px] text-slate-400 font-normal">Busy ({formatTokenNum(st.currentToken.tokenNumber)})</span>
                                  ) : (
                                    <span className="text-[10px] text-emerald-300 font-bold">🟢 Free</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Primary Actions: Billing + Call Next Customer (side-by-side when chair is free) */}
                      {isReadyForBilling ? (
                        <div className="space-y-2.5 pt-2">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <button
                              type="button"
                              onClick={() => handleOpenBillingModal(deskCustomer)}
                              className="sm:col-span-2 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-lg shadow-emerald-900/40 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                            >
                              <Receipt className="w-5 h-5 text-amber-300" />
                              <span>Collect Payment & Bill {formatTokenNum(deskCustomer.tokenNumber)} (₹)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveBillingCustomer(deskCustomer);
                                handleFinalizeService({ skipBilling: true });
                              }}
                              className="py-3.5 rounded-2xl bg-white/10 hover:bg-white/20 text-slate-200 font-bold text-xs transition-colors cursor-pointer text-center"
                            >
                              Skip Bill (₹0)
                            </button>
                          </div>

                          {/* Call Next Customer for lowest free chair in ascending order */}
                          {waitingQueue.length > 0 && (() => {
                            const getOrd = (st) => {
                              const m = String(st?.name || '').match(/\d+/);
                              return m ? parseInt(m[0], 10) : 9999;
                            };
                            const nextFreeChair = [...activeStations]
                              .filter(s => !s.currentToken)
                              .sort((a, b) => getOrd(a) - getOrd(b))[0];

                            if (allChairsFull) {
                              return (
                                <div className="py-2.5 px-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-between gap-2 text-amber-200 text-xs font-bold">
                                  <span>All Chairs Busy ({activeStations.length}/{activeStations.length})</span>
                                  <span className="text-[10px] text-amber-300">Next: {formatTokenNum(waitingQueue[0].tokenNumber)}</span>
                                </div>
                              );
                            }
                            return (
                              <button
                                type="button"
                                onClick={handleCallNext}
                                className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] border border-white/15 text-white font-black text-sm shadow-lg shadow-[#176B65]/30 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                              >
                                <Volume2 className="w-5 h-5 text-[#F2A15A]" />
                                <span>
                                  Call Next Customer ({formatTokenNum(waitingQueue[0].tokenNumber)}){nextFreeChair ? ` → ${nextFreeChair.name}` : ''}
                                </span>
                              </button>
                            );
                          })()}
                        </div>
                      ) : (
                        /* Customer In Queue / At Intake: Call Next or Assign to Chair */
                        <div className="space-y-3 pt-2">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {allChairsFull ? (
                              <div className="sm:col-span-3 py-3 px-4 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-between gap-3 text-amber-200">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-8 h-8 rounded-xl bg-amber-400/20 text-amber-300 flex items-center justify-center shrink-0">
                                    <Users className="w-4 h-4 text-amber-300" />
                                  </div>
                                  <div className="text-left">
                                    <p className="text-xs font-black text-white">All Chairs are Full ({activeStations.length}/{activeStations.length} Busy)</p>
                                    <p className="text-[10px] text-slate-300">All chairs are busy. The Call Next button will appear once a chair becomes free.</p>
                                  </div>
                                </div>
                                <span className="text-[10px] font-bold bg-amber-400/20 text-amber-300 px-2.5 py-1 rounded-lg shrink-0 border border-amber-400/30">
                                  Chairs Full ⏳
                                </span>
                              </div>
                            ) : (
                              waitingQueue.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={handleCallNext}
                                  className={`${hasActiveStations ? 'sm:col-span-3' : 'sm:col-span-2'} py-4 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-black text-sm shadow-lg shadow-[#176B65]/30 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98`}
                                >
                                  <Volume2 className="w-5 h-5 text-[#F2A15A]" />
                                  <span>Call Next Customer ({formatTokenNum(waitingQueue[0].tokenNumber)})</span>
                                </button>
                              ) : (
                                <div
                                  className={`${hasActiveStations ? 'sm:col-span-3' : 'sm:col-span-2'} py-3.5 px-4 rounded-2xl bg-white/5 border border-white/10 text-slate-400 font-semibold text-xs flex items-center justify-center gap-2 select-none`}
                                >
                                  <Store className="w-4 h-4 text-slate-400" />
                                  <span>Queue is Clear • No other customers waiting in line</span>
                                </div>
                              )
                            )}

                            {/* If shop does NOT have chairs, show Done & Bill directly */}
                            {!hasActiveStations && (
                              <button
                                type="button"
                                onClick={() => handleOpenBillingModal(deskCustomer)}
                                className="py-4 rounded-2xl bg-white hover:bg-slate-100 text-[#283B3D] font-bold text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                              >
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                <span>Done & Bill</span>
                              </button>
                            )}
                          </div>

                          {/* Secondary: Repeat Voice Call or Direct Counter Bill override */}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-white/10 text-slate-400">
                            <div className="flex items-center gap-2">
                              <span>Customer delayed?</span>
                              <button
                                type="button"
                                onClick={handleRepeatCall}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 text-[#DCE9E3] font-bold text-xs cursor-pointer transition-colors"
                              >
                                <Megaphone className="w-3.5 h-3.5 text-[#F2A15A]" />
                                <span>Repeat Voice Call</span>
                              </button>
                            </div>

                            {hasActiveStations && (
                              <button
                                type="button"
                                onClick={() => handleOpenBillingModal(deskCustomer)}
                                className="text-xs font-bold text-emerald-300 hover:text-emerald-200 underline cursor-pointer"
                                title="If serving directly at counter instead of chair"
                              >
                                Direct Counter Bill →
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

              </div>

              {/* Absent / Skipped Turn Recovery Pill */}
              {absentList.length > 0 && (
                <div className="bg-amber-50 rounded-2xl p-4 border border-amber-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-amber-600" />
                      <span>Absent / Skipped Turn List ({absentList.length})</span>
                    </span>
                    <span className="text-[11px] text-amber-700 font-medium">Click to recall when customer arrives</span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {absentList.map((a) => (
                      <div
                        key={a.tokenNumber}
                        className="p-1.5 pl-2.5 rounded-xl bg-white border border-amber-300 flex items-center gap-2 shadow-2xs"
                      >
                        <span className="text-[#176B65] font-token font-bold text-xs">{a.tokenNumber}</span>
                        <span className="text-xs font-bold text-[#283B3D]">{a.customerName}</span>
                        <button
                          type="button"
                          onClick={() => handleRecallAbsent(a)}
                          className="px-2 py-0.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-[10px] font-bold cursor-pointer transition-colors"
                          title="Recall customer back to active counter"
                        >
                          Recall Desk
                        </button>
                        {a.customerPhone && a.customerPhone !== 'Offline' && (
                          <button
                            type="button"
                            onClick={() => handleDirectWhatsAppSend(a, 'ABSENT_RECALL')}
                            className="p-1 rounded-lg bg-[#25D366] hover:bg-[#20ba59] text-white text-[10px] cursor-pointer transition-colors"
                            title="Send WhatsApp Turn Missed Hold Alert"
                          >
                            <MessageCircle className="w-3.5 h-3.5 fill-current" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}



            </div>

            {/* RIGHT COLUMN (lg:col-span-5): WAITING QUEUE LIST & WALK-IN CTA */}
            <div className="lg:col-span-5 space-y-4">

              <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCE9E3] shadow-sm space-y-4 flex flex-col h-[520px]">

                {/* Header with Walk-in Button */}
                <div className="flex items-center justify-between border-b border-[#DCE9E3] pb-3 shrink-0">
                  <div>
                    <h3 className="font-black text-base text-[#283B3D]">Live Waiting Queue</h3>
                    <span className="text-xs text-[#283B3D]/70 font-medium">{waitingQueue.length} customers in line</span>
                  </div>

                  {(shopStatus === 'CLOSED' || shopStatus === 'PAUSED') ? (
                    <span className={`px-3 py-1.5 rounded-xl text-xs font-black border ${shopStatus === 'CLOSED'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}>
                      {shopStatus === 'CLOSED' ? 'Shop Closed' : 'On Break'}
                    </span>
                  ) : stationsList.filter(s => s.active).length === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setStationModalOpen(true);
                        setAnnouncementMsg('Please create at least 1 Chair / Counter before issuing tokens.');
                        setTimeout(() => setAnnouncementMsg(''), 3500);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-98"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Chair First</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setWalkinModalOpen(true)}
                      className="px-3.5 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-98"
                    >
                      <UserPlus className="w-3.5 h-3.5 text-[#F2A15A]" />
                      <span>+ Walk-in Pass</span>
                    </button>
                  )}
                </div>

                {/* Scrollable Waiting Queue List with WhatsApp Direct Alert */}
                <div className="overflow-y-auto flex-1 space-y-3 pr-1">
                  {waitingQueue.map((item, index) => {
                    const hasPhone = item.customerPhone && item.customerPhone !== 'Offline';
                    const sentTime = whatsappSentMap[item.tokenNumber];
                    const parsed = parseCustomerAndServices(item.customerName, item.service);
                    const isExpanded = !!expandedQueueServices[item.id || item.tokenNumber];
                    const tokenDisplay = formatTokenNum(item.tokenNumber);

                    return (
                      <div
                        key={`${item.id || item.tokenNumber}-${index}`}
                        className="p-3.5 rounded-2xl bg-white border border-[#DCE9E3] hover:border-[#176B65]/40 hover:shadow-xs transition-all space-y-2.5"
                      >
                        {/* Top Row: Token Badge, Full Customer Name, Next/Ahead Status */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="font-token font-bold text-sm sm:text-base text-[#176B65] shrink-0 bg-[#DCE9E3]/70 px-2.5 py-0.5 rounded-lg border border-[#176B65]/20">
                              {tokenDisplay}
                            </span>

                            <button
                              type="button"
                              onClick={() => handleOpenCustomerReviewModal(item)}
                              className="font-black text-sm text-[#283B3D] hover:text-[#176B65] hover:underline text-left cursor-pointer truncate flex items-center gap-1.5 min-w-0"
                              title="Click karke customer details dekhein"
                            >
                              <span className="truncate">{parsed.cleanName}</span>
                              {(() => {
                                const rev = findCustomerReview(item);
                                if (!rev || !rev.rating || Number(rev.rating) <= 0) return null;
                                return (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-black px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                                    ★ {Number(rev.rating).toFixed(1)}
                                  </span>
                                );
                              })()}
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {index === 0 ? (
                              <span className="text-[10px] font-black uppercase text-amber-900 bg-amber-200 border border-amber-400/60 px-2 py-0.5 rounded-md shadow-2xs">
                                ⚡ NEXT
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-[#176B65] bg-[#DCE9E3] px-2 py-0.5 rounded-md">
                                {item.waitAhead} Ahead
                              </span>
                            )}
                            <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-md">
                              {item.estWaitMin > 0 ? `~${item.estWaitMin}m wait` : 'Ready'}
                            </span>
                          </div>
                        </div>

                        {/* Middle Row: Actual Services (or General Service if none chosen) */}
                        <div className="bg-[#F3F1E9]/60 rounded-xl px-3 py-2 border border-[#DCE9E3]/70">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#283B3D] truncate flex-1">
                              {parsed.items.length > 0 && parsed.items[0] !== 'General Service'
                                ? `${parsed.items.join(', ')}${parsed.totalCost ? ` • ${parsed.totalCost}` : ''}`
                                : 'General Service'}
                            </span>
                            {(parsed.items.length > 1 || parsed.items.some(svc => svc && svc.toLowerCase() !== 'general service' && !/₹\s*\d+/.test(svc))) && (
                              <button
                                type="button"
                                onClick={() => toggleQueueService(item.id || item.tokenNumber)}
                                className="text-[10px] bg-white px-2 py-0.5 rounded-md border border-[#DCE9E3] text-[#176B65] shrink-0 font-bold cursor-pointer"
                              >
                                {isExpanded ? 'Hide ▲' : 'Edit ▼'}
                              </button>
                            )}
                          </div>

                          {/* Expanded Services Breakdown */}
                          {isExpanded && (
                            <div className="mt-2 pt-2 border-t border-[#DCE9E3] space-y-1.5 text-xs">
                              {parsed.items.map((svc, sIdx) => {
                                const needsPrice = svc && svc.toLowerCase() !== 'general service' && !/₹\s*\d+/.test(svc);
                                const editKey = `${getTokenUid(item)}-${sIdx}`;
                                const editVal = customSvcEdits[editKey] || { price: '', duration: String(activeShop?.avgWaitMin || 15) };
                                return (
                                  <div key={sIdx} className="bg-white px-2.5 py-2 rounded-lg border border-[#DCE9E3]/60 shadow-2xs space-y-2">
                                    <div className="flex items-center justify-between gap-2 text-[#283B3D] text-xs font-semibold">
                                      <span className="truncate">{sIdx + 1}. {svc}</span>
                                      {needsPrice && (
                                        <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                                          Custom
                                        </span>
                                      )}
                                    </div>
                                    {needsPrice && (
                                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                                        <div className="flex items-center bg-[#F3F1E9] border border-[#DCE9E3] rounded-lg px-2 py-1">
                                          <span className="text-[11px] font-bold text-slate-500 mr-1">₹</span>
                                          <input
                                            type="number"
                                            min="0"
                                            placeholder="Price"
                                            value={editVal.price}
                                            onChange={(e) => setCustomSvcEdits(prev => ({ ...prev, [editKey]: { ...editVal, price: e.target.value } }))}
                                            className="w-16 bg-transparent text-xs font-black text-[#283B3D] focus:outline-none"
                                          />
                                        </div>
                                        <div className="flex items-center bg-[#F3F1E9] border border-[#DCE9E3] rounded-lg px-2 py-1">
                                          <input
                                            type="number"
                                            min="1"
                                            placeholder="Min"
                                            value={editVal.duration}
                                            onChange={(e) => setCustomSvcEdits(prev => ({ ...prev, [editKey]: { ...editVal, duration: e.target.value } }))}
                                            className="w-12 bg-transparent text-xs font-black text-[#283B3D] focus:outline-none"
                                          />
                                          <span className="text-[10px] font-bold text-slate-500 ml-0.5">m</span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => applyCustomServicePriceAndTime(item, sIdx, svc, editVal.price, editVal.duration, false)}
                                          className="px-2.5 py-1 rounded-lg bg-[#176B65] hover:bg-[#125550] text-white text-[11px] font-black cursor-pointer"
                                        >
                                          Set
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => applyCustomServicePriceAndTime(item, sIdx, svc, editVal.price, editVal.duration, true)}
                                          className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#176B65] border border-emerald-200 text-[10px] font-black cursor-pointer"
                                          title="Set price & save to Rate Card"
                                        >
                                          + Rate Card
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                              {(() => {
                                const qUid = getTokenUid(item);
                                const addDraft = queueCustomAdd[qUid] || { name: '', price: '', duration: '' };
                                const addServiceToWaiting = (rawName, rawPrice = 0, rawDuration = 15) => {
                                  const svcName = String(rawName || '').trim();
                                  if (!svcName) return;
                                  const priceNum = Math.max(0, Number(rawPrice) || 0);
                                  const durNum = Math.max(1, Number(rawDuration) || 15);
                                  const label = priceNum > 0 ? `${svcName} (₹${priceNum})` : svcName;
                                  const existingItems = parsed.items.filter(it => it && it.toLowerCase() !== 'general service');
                                  const nextItems = [...existingItems, label];
                                  const nextTotal = nextItems.reduce((sum, it) => {
                                    const m = String(it).match(/₹\s*(\d+(?:,\d+)*)/);
                                    return sum + (m ? Number(m[1].replace(/,/g, '')) || 0 : 0);
                                  }, 0);
                                  const nextServiceStr = nextTotal > 0
                                    ? `${nextItems.join(', ')} • Total: ₹${nextTotal}`
                                    : nextItems.join(', ');
                                  const nextDur = (Number(item.serviceDurationMin) || 15) + durNum;

                                  setWaitingQueue(prev => prev.map(w =>
                                    isTokenMatch(w, item)
                                      ? { ...w, service: nextServiceStr, customerPurpose: nextServiceStr, selectedServices: nextServiceStr, serviceDurationMin: nextDur }
                                      : w
                                  ));
                                  try {
                                    const localStr = localStorage.getItem('ak_customer_tokens');
                                    const localArr = localStr ? JSON.parse(localStr) : [];
                                    if (Array.isArray(localArr)) {
                                      const updatedLocal = localArr.map(lt =>
                                        isTokenMatch(lt, item)
                                          ? { ...lt, service: nextServiceStr, customerPurpose: nextServiceStr, selectedServices: nextServiceStr, serviceDurationMin: nextDur }
                                          : lt
                                      );
                                      localStorage.setItem('ak_customer_tokens', JSON.stringify(updatedLocal));
                                      window.dispatchEvent(new Event('storage'));
                                    }
                                  } catch (e) { }
                                };

                                const quickOptions = (shopServicesList || []).filter(s => s && s.active !== false && s.name);

                                return (
                                  <div className="pt-2 border-t border-[#DCE9E3]/70 space-y-2">
                                    {quickOptions.length > 0 && (
                                      <div className="space-y-1">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                          + Add More Services:
                                        </span>
                                        <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                                          {quickOptions.map((sv, idx) => (
                                            <button
                                              key={sv.id || idx}
                                              type="button"
                                              onClick={() => addServiceToWaiting(sv.name, sv.price, sv.duration || sv.durationMin || 15)}
                                              className="px-2 py-1 rounded-lg bg-white hover:bg-emerald-50 border border-[#DCE9E3] text-[10px] font-bold text-[#176B65] cursor-pointer transition-colors"
                                            >
                                              + {sv.name}{Number(sv.price) > 0 ? ` (₹${sv.price})` : ''} • {sv.duration || sv.durationMin || 15}m
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                                      <input
                                        type="text"
                                        placeholder="Custom service..."
                                        value={addDraft.name}
                                        onChange={(e) => setQueueCustomAdd(prev => ({ ...prev, [qUid]: { ...addDraft, name: e.target.value } }))}
                                        className="flex-1 min-w-[110px] bg-white border border-[#DCE9E3] rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                      />
                                      <div className="relative w-16 shrink-0">
                                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">₹</span>
                                        <input
                                          type="number"
                                          min={0}
                                          placeholder="0"
                                          value={addDraft.price}
                                          onChange={(e) => setQueueCustomAdd(prev => ({ ...prev, [qUid]: { ...addDraft, price: e.target.value } }))}
                                          className="w-full bg-white border border-[#DCE9E3] rounded-lg pl-5 pr-1.5 py-1.5 text-[11px] font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        />
                                      </div>
                                      <input
                                        type="number"
                                        min={1}
                                        placeholder="Min"
                                        value={addDraft.duration || ''}
                                        onChange={(e) => setQueueCustomAdd(prev => ({ ...prev, [qUid]: { ...addDraft, duration: e.target.value } }))}
                                        className="w-14 shrink-0 bg-white border border-[#DCE9E3] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                      />
                                      <button
                                        type="button"
                                        disabled={!addDraft.name.trim()}
                                        onClick={() => {
                                          addServiceToWaiting(addDraft.name, addDraft.price, addDraft.duration || 15);
                                          setQueueCustomAdd(prev => ({ ...prev, [qUid]: { name: '', price: '', duration: '' } }));
                                        }}
                                        className="px-2.5 py-1.5 rounded-lg bg-[#176B65] hover:bg-[#125550] disabled:opacity-40 text-white text-[11px] font-black cursor-pointer shrink-0"
                                      >
                                        + Add
                                      </button>
                                    </div>
                                  </div>
                                );
                              })()}

                              {parsed.totalCost && (
                                <div className="flex items-center justify-end pt-0.5 text-xs font-bold text-[#176B65] px-1">
                                  <span>Total: {parsed.totalCost}</span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Bottom Row: Actions (Call, WhatsApp Icon, Send to Counter) */}
                        <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                          <div className="flex items-center gap-1.5 shrink-0">
                            {hasPhone && (
                              <>
                                <a
                                  href={`tel:${item.customerPhone}`}
                                  title={`Direct phone call to +91 ${item.customerPhone}`}
                                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#283B3D] text-xs font-bold transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <PhoneCall className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                  <span className="text-xs">Call</span>
                                </a>

                                <button
                                  type="button"
                                  onClick={() => handleOpenWhatsAppModal(item, index === 0 ? 'CALLING_SOON' : 'CALLING_SOON')}
                                  title={sentTime ? 'WhatsApp Sent (Tap to send again)' : 'Send WhatsApp Alert'}
                                  aria-label="Send WhatsApp Alert"
                                  className={`p-2 rounded-xl transition-all flex items-center justify-center cursor-pointer shadow-2xs active:scale-95 shrink-0 ${sentTime
                                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300'
                                    : 'bg-[#25D366] hover:bg-[#20ba59] text-white'
                                    }`}
                                >
                                  <MessageCircle className="w-4 h-4 fill-current" />
                                </button>
                              </>
                            )}
                          </div>

                          {stationsList.filter(s => s.active).length > 0 && (
                            <select
                              value=""
                              onChange={(e) => {
                                const targetId = e.target.value;
                                if (!targetId) return;
                                handleCallNextForStation(targetId, item);
                              }}
                              className="text-xs font-bold bg-[#176B65] hover:bg-[#125550] text-white py-1.5 px-3 rounded-xl cursor-pointer border border-emerald-400/50 shadow-2xs focus:outline-none shrink-0"
                              title="1-Tap Send this customer to a specific counter / chair"
                            >
                              <option value="" disabled className="bg-white text-slate-800">Send to Counter ▾</option>
                              {stationsList.filter(s => s.active).map(st => {
                                const isBusy = !!st.currentToken;
                                return (
                                  <option
                                    key={st.id}
                                    value={st.id}
                                    disabled={isBusy}
                                    className={isBusy ? "bg-slate-100 text-slate-400 font-normal cursor-not-allowed" : "bg-white text-slate-800 font-bold"}
                                  >
                                    {st.name} {isBusy ? `(🔴 Busy ${formatTokenNum(st.currentToken.tokenNumber)})` : '• Free 🟢'}
                                  </option>
                                );
                              })}
                            </select>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {waitingQueue.length === 0 && (
                    <div className="py-16 text-center space-y-2">
                      <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                      <h4 className="font-bold text-xs text-[#283B3D]">Queue is Clear</h4>
                      <p className="text-[11px] text-slate-400">All booked customers have been attended.</p>
                    </div>
                  )}
                </div>

              </div>

            </div>

          </div>

          {/* ========================================================= */}
          {/* MULTI-COUNTER & MULTI-CHAIR OPERATIONAL STATIONS (BRD FR-709) */}
          {/* Placed below the main green calling card per merchant preference */}
          {/* ========================================================= */}
          <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCE9E3] shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCE9E3] pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-black text-[#283B3D]">
                      Chairs &amp; Counters
                    </h3>
                    <span className="text-[10px] font-bold text-slate-500">
                      ({stationsList.filter(s => s.active).length} of {stationsList.length} Active)
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => setStationModalOpen(true)}
                  className="px-3.5 py-1.5 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] border border-[#DCE9E3] text-xs font-bold text-[#283B3D] transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs active:scale-95"
                >
                  <Plus className="w-3.5 h-3.5 text-[#176B65]" />
                  <span>Manage Stations</span>
                </button>
              </div>
            </div>

            {/* Stations Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {stationsList.map((station) => {
                const isStationServing = !!station.currentToken;
                return (
                  <div
                    key={station.id}
                    className={`rounded-2xl p-4 border transition-all flex flex-col justify-between ${!station.active
                      ? 'bg-slate-50 border-slate-200 opacity-60'
                      : isStationServing
                        ? 'bg-gradient-to-br from-emerald-50/80 via-white to-white border-emerald-300 shadow-xs'
                        : 'bg-[#F3F1E9]/40 border-[#DCE9E3] hover:border-[#176B65]/40'
                      }`}
                  >
                    <div>
                      {/* Station Header */}
                      <div className="flex items-center justify-between gap-2 border-b border-[#DCE9E3]/70 pb-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-black text-[#283B3D]">{station.name}</span>
                            <span className={`w-2 h-2 rounded-full ${station.active ? (isStationServing ? 'bg-emerald-500 animate-ping' : 'bg-emerald-500') : 'bg-rose-400'}`}></span>
                          </div>
                          <div className="mt-1.5 space-y-1.5">
                            <input
                              type="text"
                              value={station.staffName || ''}
                              onFocus={() => { editingStationInputRef.current = true; lastStationEditRef.current = Date.now(); }}
                              onBlur={() => { editingStationInputRef.current = false; lastStationEditRef.current = Date.now(); }}
                              onChange={(e) => {
                                lastStationEditRef.current = Date.now();
                                setSavedChairMap(prev => ({ ...prev, [station.id]: false }));
                                handleUpdateStationStaff(station.id, e.target.value);
                              }}
                              placeholder="Worker name..."
                              className="w-full max-w-[180px] bg-white/80 border border-[#DCE9E3] focus:border-[#176B65] rounded-lg px-2 py-1 text-[11px] font-bold text-[#283B3D] focus:outline-none"
                              title="Type worker name for this chair"
                            />
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <input
                                type="tel"
                                maxLength={10}
                                value={station.staffPhone || ''}
                                onFocus={() => { editingStationInputRef.current = true; lastStationEditRef.current = Date.now(); }}
                                onBlur={() => { editingStationInputRef.current = false; lastStationEditRef.current = Date.now(); }}
                                onChange={(e) => {
                                  const val = e.target.value.replace(/\D/g, '').slice(0, 10);
                                  setSavedChairMap(prev => ({ ...prev, [station.id]: false }));
                                  const next = stationsList.map(s => s.id === station.id ? { ...s, staffPhone: val } : s);
                                  saveStationsList(next);
                                }}
                                placeholder="Staff mobile (10-digit)"
                                className="w-28 bg-white/80 border border-[#DCE9E3] focus:border-[#176B65] rounded-lg px-2 py-1 text-[10px] font-bold text-[#283B3D] focus:outline-none"
                                title="Staff 10-digit mobile number for self-login"
                              />
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={4}
                                value={station.pin ?? String(1001 + Math.max(0, stationsList.findIndex(s => s.id === station.id)))}
                                onFocus={() => { editingStationInputRef.current = true; lastStationEditRef.current = Date.now(); }}
                                onBlur={() => { editingStationInputRef.current = false; lastStationEditRef.current = Date.now(); }}
                                onChange={(e) => {
                                  const val = e.target.value.replace(/\D/g, '').slice(0, 4);
                                  setSavedChairMap(prev => ({ ...prev, [station.id]: false }));
                                  const next = stationsList.map(s => s.id === station.id ? { ...s, pin: val } : s);
                                  saveStationsList(next);
                                }}
                                placeholder="PIN"
                                className="w-14 text-center bg-white/80 border border-[#DCE9E3] focus:border-[#176B65] rounded-lg px-1.5 py-1 text-[10px] font-black tracking-wider text-[#176B65] focus:outline-none"
                                title="4-digit Chair PIN for staff login"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  const idx = stationsList.findIndex(s => s.id === station.id);
                                  const cleanPhone = String(station.staffPhone || '').replace(/\D/g, '').slice(-10);
                                  const finalPin = String(station.pin || (1001 + Math.max(0, idx))).trim();
                                  if (cleanPhone.length !== 10) {
                                    alert('Please enter a valid 10-digit staff mobile number.');
                                    return;
                                  }
                                  if (finalPin.length !== 4) {
                                    alert('Please enter a 4-digit PIN.');
                                    return;
                                  }
                                  const next = stationsList.map(s =>
                                    s.id === station.id ? { ...s, staffPhone: cleanPhone, pin: finalPin } : s
                                  );
                                  saveStationsList(next);
                                  if (activeShop?.id && String(activeShop.id).includes('-')) {
                                    try {
                                      await shopApi.updateStations(activeShop.id, next);
                                      setSavedChairMap(prev => ({ ...prev, [station.id]: true }));
                                      setChairSaveToast(`${station.name} saved!`);
                                      setTimeout(() => setChairSaveToast(''), 1000);
                                    } catch (err) {
                                      alert(err?.response?.data?.message || 'Could not save to server. Please try again.');
                                    }
                                  } else {
                                    setSavedChairMap(prev => ({ ...prev, [station.id]: true }));
                                    setChairSaveToast(`${station.name} saved!`);
                                    setTimeout(() => setChairSaveToast(''), 1000);
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
                                  savedChairMap[station.id]
                                    ? 'bg-slate-100 text-slate-500 border border-slate-200'
                                    : 'bg-[#176B65]/85 hover:bg-[#176B65] text-white'
                                }`}
                              >
                                {savedChairMap[station.id] ? 'Saved ✓' : 'Save'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setStationStatsTargetId(station.id);
                                  setStationStatsRange('TODAY');
                                  setStationStatsSearch('');
                                }}
                                className="px-2 py-1 rounded-lg bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#176B65] border border-[#DCE9E3] text-[10px] font-black cursor-pointer inline-flex items-center gap-1"
                                title="View worker hours, break time, customers & earnings"
                              >
                                <BarChart3 className="w-3 h-3" />
                                <span>Work &amp; Earnings</span>
                              </button>
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md ${!station.active
                            ? 'bg-rose-100 text-rose-700 border border-rose-200'
                            : isStationServing
                              ? 'bg-emerald-600 text-white animate-pulse'
                              : 'bg-slate-100 text-slate-700'
                            }`}>
                            {!station.active ? '🔒 Absent' : isStationServing ? 'Serving' : 'Available'}
                          </span>
                          {!isStationServing && (
                            <button
                              type="button"
                              onClick={() => handleToggleStationActive(station.id)}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${station.active
                                ? 'bg-white hover:bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                                }`}
                              title={station.active ? 'Mark worker absent & lock chair' : 'Unlock chair & mark present'}
                            >
                              {station.active ? '🔒 Lock' : '🔓 Unlock'}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Station Content */}
                      <div className="py-3">
                        {isStationServing ? (
                          <div className="space-y-3">
                            {/* Token Number & Prominent Live Elapsed Timer Badge */}
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-2xl sm:text-3xl font-token font-bold text-emerald-800">
                                {formatTokenNum(station.currentToken.tokenNumber)}
                              </span>
                              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#283B3D] text-amber-200 border border-emerald-900/30 shadow-2xs">
                                <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                <span className="text-[10px] text-slate-300 font-semibold">Elapsed:</span>
                                <span className="font-mono font-black text-white text-xs tracking-wide">
                                  {formatTimer(station.timerSeconds || 0)}
                                </span>
                              </div>
                            </div>

                            {/* Customer Name & Direct Call / WhatsApp */}
                            {(() => {
                              const parsedStation = parseCustomerAndServices(station.currentToken.customerName, station.currentToken.service);
                              const isStationSvcExpanded = !!expandedStationServices[station.id];
                              return (
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs sm:text-sm font-black text-[#283B3D] truncate">
                                      {parsedStation.cleanName}
                                    </span>
                                    {station.currentToken.customerPhone && station.currentToken.customerPhone !== 'Offline' && (
                                      <div className="flex items-center gap-1 shrink-0">
                                        <a
                                          href={`tel:${station.currentToken.customerPhone}`}
                                          className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#283B3D] text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                                          title="Direct Phone Call"
                                        >
                                          <PhoneCall className="w-3 h-3 text-emerald-600" />
                                          <span>Call</span>
                                        </a>
                                        <button
                                          type="button"
                                          onClick={() => handleDirectWhatsAppSend(station.currentToken, 'SERVING_NOW')}
                                          className="p-1 rounded-lg bg-[#25D366] hover:bg-[#20ba59] text-white inline-flex items-center justify-center cursor-pointer shadow-2xs active:scale-95 transition-all"
                                          title="Send WhatsApp Serving Alert"
                                          aria-label="Send WhatsApp Serving Alert"
                                        >
                                          <MessageCircle className="w-3.5 h-3.5 fill-current" />
                                        </button>
                                      </div>
                                    )}
                                  </div>

                                  {/* Service Dropdown & Party Size Pill */}
                                  <div className="text-[11px] font-semibold bg-[#DCE9E3]/70 px-2.5 py-1.5 rounded-lg border border-[#176B65]/10">
                                    <div className="flex items-center justify-between gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => toggleStationService(station.id)}
                                        className="text-[#176B65] hover:text-[#125550] flex items-center gap-1 font-bold text-left cursor-pointer truncate min-w-0"
                                        title="Counter staff: Click to view full services list"
                                      >
                                        <span className="shrink-0">✂️</span>
                                        <span className="truncate">
                                          {parsedStation.items.length > 0
                                            ? `${parsedStation.items.length} ${parsedStation.items.length === 1 ? 'Service' : 'Services'} ${parsedStation.totalCost ? `(${parsedStation.totalCost})` : ''}`
                                            : parsedStation.servicesString}
                                        </span>
                                        <span className="text-[9px] bg-white px-1.5 py-0.2 rounded border border-[#DCE9E3] font-bold shrink-0">
                                          {isStationSvcExpanded ? '▲' : '▼'}
                                        </span>
                                      </button>
                                      <span className="shrink-0 text-slate-600 font-medium text-[10px]">
                                        Party: {station.currentToken.groupSize || 1}
                                      </span>
                                    </div>

                                    {isStationSvcExpanded && (
                                      <div className="mt-2 pt-2 border-t border-[#176B65]/20 space-y-1 text-xs">
                                        <div className="text-[10px] uppercase font-bold text-[#176B65]">Customer Requirements:</div>
                                        {parsedStation.items.map((svc, sIdx) => (
                                          <div key={sIdx} className="bg-white/80 px-2 py-0.5 rounded text-[11px] text-[#283B3D] font-medium">
                                            • {svc}
                                          </div>
                                        ))}
                                        {parsedStation.totalCost && (
                                          <div className="pt-0.5 font-bold text-emerald-800 text-[11px] flex justify-between">
                                            <span>Total:</span>
                                            <span>{parsedStation.totalCost}</span>
                                          </div>
                                        )}
                                        {/* Add Custom Service (Name, Price ₹, Duration min) */}
                                        <div className="pt-2 mt-1.5 border-t border-[#176B65]/15 flex flex-wrap items-center gap-1.5">
                                          <input
                                            type="text"
                                            placeholder="Custom service..."
                                            value={(stationExtraDrafts[station.id]?.name) || ''}
                                            onChange={(e) => setStationExtraDrafts((prev) => ({
                                              ...prev,
                                              [station.id]: { ...(prev[station.id] || {}), name: e.target.value }
                                            }))}
                                            className="flex-1 min-w-[110px] bg-white border border-[#DCE9E3] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[#283B3D] placeholder:text-slate-400 focus:outline-none focus:border-[#176B65]"
                                          />
                                          <input
                                            type="number"
                                            min={0}
                                            placeholder="₹"
                                            value={(stationExtraDrafts[station.id]?.price) || ''}
                                            onChange={(e) => setStationExtraDrafts((prev) => ({
                                              ...prev,
                                              [station.id]: { ...(prev[station.id] || {}), price: e.target.value }
                                            }))}
                                            className="w-16 bg-white border border-[#DCE9E3] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[#283B3D] placeholder:text-slate-400 focus:outline-none focus:border-[#176B65]"
                                          />
                                          <input
                                            type="number"
                                            min={1}
                                            placeholder="Min"
                                            value={(stationExtraDrafts[station.id]?.duration) || ''}
                                            onChange={(e) => setStationExtraDrafts((prev) => ({
                                              ...prev,
                                              [station.id]: { ...(prev[station.id] || {}), duration: e.target.value }
                                            }))}
                                            className="w-14 bg-white border border-[#DCE9E3] rounded-lg px-2 py-1.5 text-[11px] font-bold text-[#283B3D] placeholder:text-slate-400 focus:outline-none focus:border-[#176B65]"
                                          />
                                          <button
                                            type="button"
                                            disabled={!String(stationExtraDrafts[station.id]?.name || '').trim()}
                                            onClick={() => handleAddCustomServiceToStation(station.id)}
                                            className="px-2.5 py-1.5 rounded-lg bg-[#176B65] hover:bg-[#125550] disabled:opacity-40 text-white text-[11px] font-black cursor-pointer shrink-0"
                                          >
                                            + Add
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        ) : (
                          <div className="py-3 text-center space-y-1">
                            <span className="text-xs font-bold text-slate-400 block">
                              {station.active ? 'Chair / Desk is Empty' : '🔒 Chair Locked (Worker Absent)'}
                            </span>
                            <span className="text-[10px] text-slate-400 block font-medium">
                              {station.totalServedToday || 0} served today
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Station Actions */}
                    <div className="pt-2 border-t border-[#DCE9E3]/70 space-y-1.5">
                      {station.active && isStationServing && (
                        <button
                          type="button"
                          onClick={() => handleCompleteServiceAtStation(station.id)}
                          className="w-full py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer active:scale-98"
                          title="Chair service complete! Customer moves to Cashier Desk for billing and chair becomes Free"
                        >
                          <CheckCircle2 className="w-4 h-4 text-[#F2A15A]" />
                          <span>Service Complete ➔ Send to Cash Desk</span>
                        </button>
                      )}

                      {station.active && !isStationServing && (
                        <button
                          type="button"
                          onClick={() => handleCallNextForStation(station.id)}
                          disabled={waitingQueue.length === 0}
                          className="w-full py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98 shadow-xs"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-[#F2A15A]" />
                          <span>Call Next Here {waitingQueue.length > 0 ? `(${formatTokenNum(waitingQueue[0].tokenNumber)})` : ''}</span>
                        </button>
                      )}

                      {station.active && isStationServing && (
                        <div className="space-y-1 pt-0.5">
                          <button
                            type="button"
                            onClick={() => handleAnnounceStationToken(station.id)}
                            className="w-full py-1 rounded-lg text-slate-500 hover:text-[#176B65] text-[10px] font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Volume2 className="w-3 h-3" />
                            <span>Re-announce to {station.name}</span>
                          </button>

                          {stationsList.filter(s => s.active && s.id !== station.id).length > 0 && (
                            <div className="pt-0.5">
                              <select
                                value=""
                                onChange={(e) => {
                                  const targetId = e.target.value;
                                  if (targetId) handleReassignStation(station.id, targetId);
                                }}
                                className="w-full text-[10px] font-bold bg-[#F3F1E9] text-[#176B65] hover:bg-[#DCE9E3] py-1 px-2 rounded-lg border border-[#DCE9E3] cursor-pointer"
                                title="Transfer this customer to another free chair"
                              >
                                <option value="" disabled>🔀 Transfer / Change Chair...</option>
                                {stationsList.filter(s => s.active && s.id !== station.id).map(targetStation => {
                                  const isTargetBusy = !!targetStation.currentToken;
                                  return (
                                    <option
                                      key={targetStation.id}
                                      value={targetStation.id}
                                      disabled={isTargetBusy}
                                      className={isTargetBusy ? "text-slate-400 bg-slate-100" : "text-emerald-900 bg-white font-bold"}
                                    >
                                      Move to: {targetStation.name} {isTargetBusy ? '(Busy 🔴)' : '(Free 🟢)'}
                                    </option>
                                  );
                                })}
                              </select>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: DAILY ANALYTICS & EOD FOOTFALL REPORTS (BRD FR-710)*/}
      {/* ========================================================= */}
      {activeTab === 'ANALYTICS' && (() => {
        const currentFiltered = getFilteredRecords();
        const totalFilteredCount = currentFiltered.length;
        const completedFilteredCount = currentFiltered.filter(t => t.status === 'COMPLETED').length;
        const waitingFilteredCount = currentFiltered.filter(t => t.status === 'WAITING').length;
        const servingFilteredCount = currentFiltered.filter(t => t.status === 'SERVING').length;
        const noShowFilteredCount = currentFiltered.filter(t => t.status === 'NO_SHOW' || t.status === 'SKIPPED').length;

        const fulfillmentRate = totalFilteredCount > 0
          ? ((completedFilteredCount / totalFilteredCount) * 100).toFixed(1) + '%'
          : '0.0%';

        // Financial & Hisaab Metrics (BRD Section 18 / Revenue Accounting)
        const totalRevenue = currentFiltered.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
        const cashRevenue = currentFiltered.filter(t => t.paymentMode === 'CASH').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
        const upiRevenue = currentFiltered.filter(t => t.paymentMode === 'UPI').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
        const pendingRevenue = currentFiltered.filter(t => t.paymentMode === 'PENDING').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
        const payingCustomersCount = currentFiltered.filter(t => (Number(t.amount) || 0) > 0).length;
        const avgBillAmount = payingCustomersCount > 0 ? Math.round(totalRevenue / payingCustomersCount) : 0;

        const tokensWithWait = currentFiltered.filter(t => typeof t.waitMin === 'number' && t.waitMin > 0);
        const avgWaitDisplay = tokensWithWait.length > 0
          ? `${Math.round(tokensWithWait.reduce((acc, t) => acc + t.waitMin, 0) / tokensWithWait.length)}m`
          : `${activeShop?.avgWaitMin || 12}m`;

        const tokensWithDuration = currentFiltered.filter(t => typeof t.durationMin === 'number' && t.durationMin > 0);
        const avgDurationDisplay = tokensWithDuration.length > 0
          ? `${Math.round(tokensWithDuration.reduce((acc, t) => acc + t.durationMin, 0) / tokensWithDuration.length)}m`
          : '0m';

        // Full 24-Hour Graph Data (Hour 0 to 23: 12 AM to 11 PM / 12 AM next)
        const hourly24Data = Array.from({ length: 24 }, (_, hour) => {
          const matching = currentFiltered.filter(t => {
            let tHour = t.hour;
            if (tHour === undefined && t.createdAt) {
              tHour = new Date(t.createdAt).getHours();
            }
            return tHour === hour;
          });

          const hourNumber = hour === 0 ? 12 : hour <= 12 ? hour : hour - 12;
          const ampm = hour < 12 ? 'AM' : 'PM';
          const displayLabel = `${hourNumber} ${ampm}`;

          return {
            hour,
            hourNumber,
            ampm,
            displayLabel,
            count: matching.length
          };
        });

        const maxHourTokens = Math.max(0, ...hourly24Data.map(h => h.count));
        const peakHours = hourly24Data.filter(h => h.count === maxHourTokens && h.count > 0);
        const peakHourSummary = peakHours.length > 0
          ? `${peakHours.map(h => h.displayLabel).join(', ')} (${maxHourTokens} ${maxHourTokens === 1 ? 'token' : 'tokens'})`
          : 'No traffic rush recorded yet';

        // Real Service Mix Breakdown
        const serviceCounts = {};
        currentFiltered.forEach(t => {
          const s = t.service || 'General Service';
          serviceCounts[s] = (serviceCounts[s] || 0) + (t.groupSize || 1);
        });
        const serviceMixList = Object.entries(serviceCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([service, count]) => ({
            service,
            count,
            percent: totalFilteredCount > 0 ? Math.round((count / totalFilteredCount) * 100) : 0
          }));

        // Customer Details Table Records (Filter & Search)
        const displayedTableRecords = currentFiltered.filter(t => {
          if (customerStatusFilter !== 'ALL' && t.status !== customerStatusFilter) {
            return false;
          }
          if (customerTableSearch.trim()) {
            const q = customerTableSearch.toLowerCase();
            const matchName = (t.customerName || '').toLowerCase().includes(q);
            const matchPhone = (t.customerPhone || '').includes(q);
            const matchToken = (t.tokenNumber || '').toLowerCase().includes(q);
            const matchService = (t.service || '').toLowerCase().includes(q);
            const matchBreakdown = (t.serviceBreakdown || '').toLowerCase().includes(q);
            const matchPayment = (t.paymentMode || '').toLowerCase().includes(q);
            const matchNotes = (t.billNotes || '').toLowerCase().includes(q);
            return matchName || matchPhone || matchToken || matchService || matchBreakdown || matchPayment || matchNotes;
          }
          return true;
        });

        return (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-6"
          >
            {/* Analytics Header with Date Range Filter & Export Actions */}
            <div className="bg-white rounded-3xl p-4 sm:p-6 border border-[#DCE9E3] shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
              <div>
                <h2 className="text-lg sm:text-2xl font-black text-[#283B3D]">
                  Shop Analytics & Queue Insights
                </h2>
              </div>

              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
                {/* 4 Date Filter Pills: Today, Yesterday, 7 Days, Monthly */}
                <div className="grid grid-cols-4 sm:inline-flex items-center bg-[#F3F1E9] p-1 rounded-2xl border border-[#DCE9E3] gap-1 w-full sm:w-auto">
                  {[
                    { id: 'TODAY', label: 'Today' },
                    { id: 'YESTERDAY', label: 'Yesterday' },
                    { id: 'WEEK', label: '7 Days' },
                    { id: 'MONTH', label: 'Monthly' }
                  ].map((range) => (
                    <button
                      key={range.id}
                      type="button"
                      onClick={() => setAnalyticsDateRange(range.id)}
                      className={`px-2 sm:px-3 py-2 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap text-center ${analyticsDateRange === range.id
                        ? 'bg-[#176B65] text-white shadow-xs'
                        : 'text-[#283B3D]/70 hover:text-[#283B3D]'
                        }`}
                    >
                      {range.label}
                    </button>
                  ))}
                </div>

                {/* Single Share / Download Report Button */}
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="px-4 py-2 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer whitespace-nowrap w-full sm:w-auto"
                  title="Download or Share Report"
                >
                  <Download className="w-4 h-4 text-[#F2A15A] shrink-0" />
                  <span>Share / Download</span>
                </button>
              </div>
            </div>

            {/* DEDICATED HISAAB & REVENUE SUMMARY BANNER */}
            <div className="bg-gradient-to-br from-[#176B65] to-[#283B3D] text-[#F3F1E9] rounded-3xl p-6 sm:p-7 shadow-lg relative overflow-hidden space-y-4">
              <div className="absolute top-0 right-0 w-80 h-80 bg-emerald-400/10 rounded-full blur-3xl pointer-events-none" />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4 relative z-10">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center text-[#F2A15A] border border-white/10 shadow-xs shrink-0">
                    <IndianRupee className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-white">
                      {analyticsDateRange === 'TODAY' && "Today's Total Billing & Earning"}
                      {analyticsDateRange === 'YESTERDAY' && "Yesterday's Total Shop Collection"}
                      {analyticsDateRange === 'WEEK' && "Last 7 Days Accumulated Revenue"}
                      {analyticsDateRange === 'MONTH' && "Monthly Total Earning & Revenue"}
                    </h3>
                  </div>
                </div>

                <div className="text-left sm:text-right">
                  <span className="text-[11px] text-emerald-200/90 font-bold block uppercase tracking-wider">
                    Total Revenue Collected
                  </span>
                  <div className="text-3xl sm:text-4xl font-token font-bold text-white tracking-tight mt-0.5">
                    ₹{totalRevenue.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              {/* Payment Mode & Ticket Breakdown Chips */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 relative z-10">
                <div className="p-3.5 rounded-2xl bg-white/10 border border-white/10 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-300 block">💵 Cash (Naqad)</span>
                  <span className="text-base sm:text-lg font-token font-bold text-[#DCE9E3] block">₹{cashRevenue.toLocaleString('en-IN')}</span>
                  <span className="text-[10px] text-slate-400 block">{currentFiltered.filter(t => t.paymentMode === 'CASH').length} cash payments</span>
                </div>

                <div className="p-3.5 rounded-2xl bg-white/10 border border-white/10 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-300 block">📱 UPI / QR Online</span>
                  <span className="text-base sm:text-lg font-token font-bold text-[#DCE9E3] block">₹{upiRevenue.toLocaleString('en-IN')}</span>
                  <span className="text-[10px] text-slate-400 block">{currentFiltered.filter(t => t.paymentMode === 'UPI').length} online payments</span>
                </div>

                <div className="p-3.5 rounded-2xl bg-white/10 border border-white/10 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-300 block">⏳ Pending / Udhaar</span>
                  <span className="text-base sm:text-lg font-token font-bold text-amber-300 block">₹{pendingRevenue.toLocaleString('en-IN')}</span>
                  <span className="text-[10px] text-slate-400 block">{currentFiltered.filter(t => t.paymentMode === 'PENDING').length} pending bills</span>
                </div>

                <div className="p-3.5 rounded-2xl bg-white/10 border border-white/10 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-slate-300 block">📊 Avg Ticket / Visit</span>
                  <span className="text-base sm:text-lg font-token font-bold text-[#F2A15A] block">₹{avgBillAmount.toLocaleString('en-IN')}</span>
                  <span className="text-[10px] text-slate-400 block">{payingCustomersCount} billed visits</span>
                </div>
              </div>
            </div>

            {/* 4 Real KPI Metric Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="urban-card rounded-2xl p-4 space-y-1">
                <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider">Total Tokens</span>
                <div className="text-2xl sm:text-3xl font-token font-bold text-[#176B65]">
                  {totalFilteredCount}
                </div>
                <span className="text-[11px] text-[#283B3D]/70 font-semibold block">Footfall Count</span>
              </div>

              <div className="urban-card rounded-2xl p-4 space-y-1">
                <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider">Served Visits</span>
                <div className="text-2xl sm:text-3xl font-token font-bold text-emerald-700">
                  {completedFilteredCount}
                </div>
                <span className="text-[11px] text-emerald-700 font-semibold block">Fulfillment {fulfillmentRate}</span>
              </div>

              <div className="urban-card rounded-2xl p-4 space-y-1 bg-emerald-50/50 border-emerald-200">
                <span className="text-[10px] uppercase font-bold text-emerald-800 tracking-wider">Total Revenue</span>
                <div className="text-2xl sm:text-3xl font-token font-bold text-emerald-700">
                  ₹{totalRevenue.toLocaleString('en-IN')}
                </div>
                <span className="text-[11px] text-emerald-700 font-semibold block">
                  {analyticsDateRange === 'TODAY' ? "Today's Earnings" : analyticsDateRange === 'YESTERDAY' ? "Yesterday's Total" : analyticsDateRange === 'WEEK' ? "7-Day Revenue" : "Monthly Revenue"}
                </span>
              </div>

              <div className="urban-card rounded-2xl p-4 space-y-1">
                <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider">Missed / Absent</span>
                <div className="text-2xl sm:text-3xl font-token font-bold text-rose-600">
                  {noShowFilteredCount}
                </div>
                <span className="text-[11px] text-rose-600 font-semibold block">No-shows Recorded</span>
              </div>
            </div>

            {/* 24-HOUR GRAPH (12 AM TO 12 AM) — ALL ON ONE SCREEN WITH LINE / BAR / PIE SWITCHER */}
            <div className="bg-white rounded-3xl p-4 sm:p-6 border border-[#DCE9E3] shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-[#DCE9E3] pb-3.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <Flame className="w-5 h-5 text-amber-500 shrink-0" />
                  <h3 className="font-black text-base text-[#283B3D]">
                    24-Hour Rush Stats (12 AM – 12 AM)
                  </h3>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
                  <div className="inline-flex items-center bg-[#F3F1E9] p-1 rounded-xl border border-[#DCE9E3] text-[11px] font-black gap-0.5">
                    {[
                      { id: 'LINE', label: 'Line' },
                      { id: 'BAR', label: 'Bar' },
                      { id: 'PIE', label: 'Pie' }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRushChartType(opt.id)}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                          rushChartType === opt.id
                            ? 'bg-[#176B65] text-white shadow-xs'
                            : 'text-[#283B3D]/70 hover:text-[#283B3D]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                    <span>🔥 Peak:</span>
                    <span className="font-black text-amber-700">{peakHourSummary}</span>
                  </div>
                </div>
              </div>

              {selectedRushHour && (
                <div className="px-3 py-1.5 rounded-xl bg-[#F3F1E9] border border-[#DCE9E3] text-xs font-bold text-[#283B3D] flex items-center justify-between">
                  <span>{selectedRushHour.displayLabel}: <strong className="text-[#176B65]">{selectedRushHour.count}</strong> {selectedRushHour.count === 1 ? 'token' : 'tokens'}</span>
                  <button type="button" onClick={() => setSelectedRushHour(null)} className="text-[10px] text-slate-500 font-bold cursor-pointer">Clear</button>
                </div>
              )}

              {rushChartType === 'LINE' && (() => {
                const w = 600;
                const h = 160;
                const padL = 20;
                const padR = 20;
                const padT = 18;
                const padB = 26;
                const plotW = w - padL - padR;
                const plotH = h - padT - padB;
                const maxVal = Math.max(1, maxHourTokens);
                const pts = hourly24Data.map((item, idx) => {
                  const x = padL + (idx / 23) * plotW;
                  const y = padT + plotH - ((Number(item.count) || 0) / maxVal) * plotH;
                  return { ...item, x, y, idx };
                });
                const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
                const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
                const xTicks = [
                  { idx: 0, label: '12 AM' },
                  { idx: 3, label: '3 AM' },
                  { idx: 6, label: '6 AM' },
                  { idx: 9, label: '9 AM' },
                  { idx: 12, label: '12 PM' },
                  { idx: 15, label: '3 PM' },
                  { idx: 18, label: '6 PM' },
                  { idx: 21, label: '9 PM' },
                  { idx: 23, label: '12 AM' }
                ];

                return (
                  <div className="w-full pt-1">
                    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-44 sm:h-48 overflow-visible">
                      <defs>
                        <linearGradient id="rushLineGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#176B65" stopOpacity="0.28" />
                          <stop offset="100%" stopColor="#176B65" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                      {[0, 0.5, 1].map((frac, gi) => {
                        const gy = padT + plotH * (1 - frac);
                        return (
                          <line key={gi} x1={padL} y1={gy} x2={w - padR} y2={gy} stroke="#E2E8F0" strokeDasharray="3 3" strokeWidth="1" />
                        );
                      })}
                      <path d={areaPath} fill="url(#rushLineGrad)" />
                      <path d={linePath} fill="none" stroke="#176B65" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      {pts.map((p) => {
                        const isPeak = maxHourTokens > 0 && p.count === maxHourTokens;
                        return (
                          <g key={p.idx} className="cursor-pointer" onClick={() => setSelectedRushHour(p)}>
                            <circle cx={p.x} cy={p.y} r={p.count > 0 ? (isPeak ? 5 : 3.5) : 2} fill={isPeak ? '#F2A15A' : p.count > 0 ? '#176B65' : '#CBD5E1'} stroke="#FFFFFF" strokeWidth="1.5" />
                            {p.count > 0 && (
                              <text x={p.x} y={p.y - 8} textAnchor="middle" fontSize="10" fontWeight="800" fill={isPeak ? '#B45309' : '#176B65'}>
                                {p.count}
                              </text>
                            )}
                          </g>
                        );
                      })}
                      {xTicks.map((t) => {
                        const tx = padL + (t.idx / 23) * plotW;
                        return (
                          <text key={`${t.idx}-${t.label}`} x={tx} y={h - 6} textAnchor="middle" fontSize="10" fontWeight="700" fill="#64748B">
                            {t.label}
                          </text>
                        );
                      })}
                    </svg>
                  </div>
                );
              })()}

              {rushChartType === 'BAR' && (
                <div className="w-full pt-1 space-y-1.5">
                  <div className="grid items-end gap-0.5 sm:gap-1 h-40 border-b border-slate-200 pb-1.5" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
                    {hourly24Data.map((item) => {
                      const isPeak = maxHourTokens > 0 && item.count === maxHourTokens;
                      const heightPercent = maxHourTokens > 0 && item.count > 0
                        ? Math.max(14, Math.round((item.count / maxHourTokens) * 100))
                        : 6;
                      return (
                        <button
                          key={item.hour}
                          type="button"
                          onClick={() => setSelectedRushHour(item)}
                          className="flex flex-col items-center justify-end h-full gap-0.5 cursor-pointer group"
                          title={`${item.displayLabel}: ${item.count}`}
                        >
                          {item.count > 0 && (
                            <span className={`text-[8px] sm:text-[9px] font-black leading-none ${isPeak ? 'text-amber-700' : 'text-[#176B65]'}`}>
                              {item.count}
                            </span>
                          )}
                          <div
                            style={{ height: `${heightPercent}%` }}
                            className={`w-full rounded-t-sm sm:rounded-t-md transition-all ${
                              isPeak
                                ? 'bg-gradient-to-t from-amber-500 to-[#F2A15A]'
                                : item.count > 0
                                  ? 'bg-gradient-to-t from-[#176B65] to-[#283B3D]'
                                  : 'bg-slate-100 group-hover:bg-slate-200'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between text-[9px] sm:text-[10px] font-bold text-slate-500 px-0.5">
                    <span>12 AM</span>
                    <span>3 AM</span>
                    <span>6 AM</span>
                    <span>9 AM</span>
                    <span>12 PM</span>
                    <span>3 PM</span>
                    <span>6 PM</span>
                    <span>9 PM</span>
                    <span>12 AM</span>
                  </div>
                </div>
              )}

              {rushChartType === 'PIE' && (() => {
                const buckets = [
                  { label: 'Morning (6 AM–12 PM)', hours: [6, 7, 8, 9, 10, 11], color: '#176B65' },
                  { label: 'Afternoon (12 PM–5 PM)', hours: [12, 13, 14, 15, 16], color: '#F2A15A' },
                  { label: 'Evening (5 PM–9 PM)', hours: [17, 18, 19, 20], color: '#0EA5E9' },
                  { label: 'Night (9 PM–6 AM)', hours: [21, 22, 23, 0, 1, 2, 3, 4, 5], color: '#64748B' }
                ].map((b) => ({
                  ...b,
                  count: hourly24Data
                    .filter((h) => b.hours.includes(h.hour))
                    .reduce((sum, h) => sum + (Number(h.count) || 0), 0)
                }));
                const totalPie = buckets.reduce((sum, b) => sum + b.count, 0);
                const r = 48;
                const circ = 2 * Math.PI * r;
                let accOffset = 0;

                return (
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-6 py-2">
                    <div className="relative w-36 h-36 shrink-0">
                      <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                        <circle cx="60" cy="60" r={r} fill="none" stroke="#E2E8F0" strokeWidth="18" />
                        {totalPie > 0 && buckets.map((b, i) => {
                          if (b.count === 0) return null;
                          const segLen = (b.count / totalPie) * circ;
                          const dashOffset = -accOffset;
                          accOffset += segLen;
                          return (
                            <circle
                              key={i}
                              cx="60"
                              cy="60"
                              r={r}
                              fill="none"
                              stroke={b.color}
                              strokeWidth="18"
                              strokeDasharray={`${segLen} ${circ - segLen}`}
                              strokeDashoffset={dashOffset}
                            />
                          );
                        })}
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-lg font-black text-[#283B3D]">{totalPie}</span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Tokens</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 w-full sm:w-auto">
                      {buckets.map((b, i) => {
                        const pct = totalPie > 0 ? Math.round((b.count / totalPie) * 100) : 0;
                        return (
                          <div key={i} className="p-2.5 rounded-2xl bg-[#F8FAF9] border border-[#DCE9E3] flex items-center gap-2">
                            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: b.color }} />
                            <div className="min-w-0">
                              <p className="text-[11px] font-bold text-[#283B3D] truncate">{b.label}</p>
                              <p className="text-xs font-black text-[#176B65]">{b.count} ({pct}%)</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* CUSTOMER DETAILS & ACTIVITY LOG */}
            <div className="bg-white rounded-3xl p-4 sm:p-6 border border-[#DCE9E3] shadow-sm space-y-4">
              <div className="flex flex-col gap-3 border-b border-[#DCE9E3] pb-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#176B65]/10 text-[#176B65] flex items-center justify-center shrink-0">
                      <Users className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-black text-sm sm:text-base text-[#283B3D] leading-tight">
                        Customer Activity Log
                      </h3>
                      <p className="text-[11px] text-slate-400 font-semibold">
                        {displayedTableRecords.length} {displayedTableRecords.length === 1 ? 'record' : 'records'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Search & Clean Pill Filters */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search name, token, service..."
                      value={customerTableSearch}
                      onChange={(e) => setCustomerTableSearch(e.target.value)}
                      className="pl-9 pr-3 py-2 rounded-2xl border border-[#DCE9E3] bg-[#F8FAF9] text-xs font-bold text-[#283B3D] placeholder:text-slate-400 focus:outline-none focus:border-[#176B65] focus:bg-white w-full transition-colors"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: 'ALL', label: 'All', count: currentFiltered.length },
                      { id: 'COMPLETED', label: 'Completed', count: completedFilteredCount },
                      { id: 'WAITING', label: 'In Queue', count: waitingFilteredCount + servingFilteredCount },
                      { id: 'NO_SHOW', label: 'No-Show', count: noShowFilteredCount }
                    ].map(tab => {
                      const active = customerStatusFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setCustomerStatusFilter(tab.id)}
                          className={`px-3 py-1.5 rounded-full text-[11px] font-black transition-all cursor-pointer inline-flex items-center gap-1.5 border ${
                            active
                              ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                              : 'bg-[#F8FAF9] text-[#283B3D]/75 border-[#DCE9E3] hover:bg-[#DCE9E3]/40'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                            active ? 'bg-white/20 text-white' : 'bg-white text-[#176B65] border border-[#DCE9E3]'
                          }`}>
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

                              {/* Table */}
                              {displayedTableRecords.length > 0 ? (() => {
                                const pageSize = 5;
                                const totalPages = Math.ceil(displayedTableRecords.length / pageSize) || 1;
                                const safePage = Math.min(Math.max(1, analyticsPage), totalPages);
                                const startIdx = (safePage - 1) * pageSize;
                                const pagedRecords = displayedTableRecords.slice(startIdx, startIdx + pageSize);

                                return (
                                  <>
                                    {/* Clean Responsive Card List (Zero Horizontal Scroll on Mobile & Desktop) */}
                                    <div className="space-y-2.5">
                                      {pagedRecords.map((item, idx) => {
                                        const custReview = findCustomerReview(item);
                                        const timeStr = item.completedAt || (item.createdAt ? new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Today');
                                        const durStr = item.durationMin ? `${item.durationMin}m` : (item.duration || '');
                                        return (
                                          <div
                                            key={item.id || idx}
                                            className="p-3.5 rounded-2xl bg-[#F8FAF9] border border-[#DCE9E3] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                          >
                                            <div className="min-w-0 space-y-1">
                                              <div className="flex items-center gap-2 flex-wrap">
                                                <span className="px-2 py-0.5 rounded-lg bg-[#176B65] text-white font-token font-bold text-xs shrink-0">
                                                  {formatTokenNum(item.tokenNumber)}
                                                </span>
                                                <button
                                                  type="button"
                                                  onClick={() => handleOpenCustomerReviewModal(item)}
                                                  className="font-black text-sm text-[#283B3D] hover:text-[#176B65] hover:underline text-left cursor-pointer truncate"
                                                >
                                                  {item.customerName}
                                                </button>
                                                {item.status === 'COMPLETED' && (
                                                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold text-[10px] border border-emerald-200">
                                                    Completed
                                                  </span>
                                                )}
                                                {item.status === 'SERVING' && (
                                                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold text-[10px] border border-blue-200">
                                                    Serving
                                                  </span>
                                                )}
                                                {item.status === 'WAITING' && (
                                                  <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-bold text-[10px] border border-amber-200">
                                                    In Queue
                                                  </span>
                                                )}
                                                {item.status === 'NO_SHOW' && (
                                                  <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-bold text-[10px] border border-rose-200">
                                                    No-Show
                                                  </span>
                                                )}
                                                {custReview && Number(custReview.rating) > 0 && (
                                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-black px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                                                    <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                                                    <span>{Number(custReview.rating).toFixed(1)}</span>
                                                  </span>
                                                )}
                                              </div>

                                              <p className="text-xs font-semibold text-slate-600 line-clamp-1">
                                                {item.serviceBreakdown || item.service || 'General Service'}
                                              </p>

                                              <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium flex-wrap">
                                                <span>{timeStr}</span>
                                                {durStr && <span>• {durStr}</span>}
                                                {item.customerPhone && (
                                                  <span>• {item.customerPhone.startsWith('+') ? item.customerPhone : `+91 ${item.customerPhone}`}</span>
                                                )}
                                                {item.paymentMode === 'UPI' && <span className="text-blue-700 font-bold">• UPI</span>}
                                                {item.paymentMode === 'CASH' && <span className="text-emerald-700 font-bold">• Cash</span>}
                                                {item.paymentMode === 'PENDING' && <span className="text-amber-700 font-bold">• Udhaar</span>}
                                              </div>
                                            </div>

                                            <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#DCE9E3]">
                                              <span className="text-[10px] font-bold text-slate-400 sm:hidden">Bill</span>
                                              {item.amount !== undefined && item.amount > 0 ? (
                                                <span className="font-token font-black text-sm text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                                                  ₹{Number(item.amount).toLocaleString('en-IN')}
                                                </span>
                                              ) : (
                                                <span className="text-xs font-bold text-slate-400">₹0</span>
                                              )}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                    {totalPages > 1 && (
                                      <div className="pt-4 mt-3 border-t border-[#DCE9E3] flex items-center justify-between gap-2 flex-wrap">
                                        <span className="text-[11px] font-semibold text-slate-500">
                                          Showing {startIdx + 1}–{Math.min(startIdx + pageSize, displayedTableRecords.length)} of {displayedTableRecords.length} (Page {safePage} of {totalPages})
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            disabled={safePage <= 1}
                                            onClick={() => setAnalyticsPage(p => Math.max(1, p - 1))}
                                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#283B3D] transition-all cursor-pointer"
                                          >
                                            ◀ Prev
                                          </button>
                                          {Array.from({ length: totalPages }).map((_, i) => (
                                            <button
                                              key={i}
                                              type="button"
                                              onClick={() => setAnalyticsPage(i + 1)}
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
                                            onClick={() => setAnalyticsPage(p => Math.min(totalPages, p + 1))}
                                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#283B3D] transition-all cursor-pointer"
                                          >
                                            Next ▶
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </>
                                );
                              })() : (
                                <div className="py-12 text-center space-y-2">
                                  <Users className="w-8 h-8 text-slate-400 mx-auto" />
                                  <h4 className="font-bold text-xs text-[#283B3D]">No Customer Records Found</h4>
                                  <p className="text-[11px] text-slate-400">
                                    {customerTableSearch ? "No customers match your search criteria." : "No customer visits recorded for this selected time filter."}
                                  </p>
                                </div>
                              )}
                            </div>
                          </motion.div>
                          );
      })()}

                          {/* ========================================================= */}
                          {/* TAB: CUSTOMER KHATA / UDHAAR & BALANCE LEDGER (BRD FR-712) */}
                          {/* ========================================================= */}
                          {activeTab === 'KHATA' && (() => {
                            const totalPendingDue = khataList.reduce((sum, c) => sum + (c.totalPending || 0), 0);
                            const customersWithDue = khataList.filter(c => (c.totalPending || 0) > 0);
                            const settledCustomers = khataList.filter(c => (c.totalPending || 0) === 0);

                            // Filter and search
                            const cleanQuery = khataSearch.trim().toLowerCase();
                            const digitsQuery = khataSearch.replace(/\D/g, '');
                            let filteredKhata = khataList.filter(c => {
                              if (cleanQuery) {
                                const nameMatch = (c.customerName || '').toLowerCase().includes(cleanQuery);
                                const rawPhone = (c.customerPhone || '');
                                const digitsPhone = rawPhone.replace(/\D/g, '');
                                const phoneMatch = rawPhone.includes(cleanQuery) || (digitsQuery && digitsPhone.includes(digitsQuery));
                                const reasonMatch = c.transactions && c.transactions.some(tx => (tx.serviceOrReason || '').toLowerCase().includes(cleanQuery));
                                if (!nameMatch && !phoneMatch && !reasonMatch) return false;
                              }
                              if (khataFilter === 'DUE') return (c.totalPending || 0) > 0;
                              if (khataFilter === 'SETTLED') return (c.totalPending || 0) === 0;
                              if (khataFilter === 'HIGH') return (c.totalPending || 0) >= 300;
                              return true;
                            });

                            return (
                              <motion.div
                                initial={{ opacity: 0, y: 15 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="space-y-6"
                              >
                                {/* Feedback Alert */}
                                {khataFeedbackMsg && (
                                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2 shadow-xs">
                                    <span>{khataFeedbackMsg}</span>
                                  </div>
                                )}

                                {/* KEY METRICS SUMMARY */}
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                                  <div className="urban-card rounded-2xl p-4 space-y-1 bg-gradient-to-br from-rose-50 to-white border-rose-200">
                                    <span className="text-[10px] uppercase font-bold text-rose-700 tracking-wider">Total Market Udhaar</span>
                                    <div className="text-2xl sm:text-3xl font-token font-bold text-rose-700">
                                      ₹{totalPendingDue.toLocaleString('en-IN')}
                                    </div>
                                    <span className="text-[11px] text-rose-600/80 font-semibold block">Pending to be collected</span>
                                  </div>

                                  <div className="urban-card rounded-2xl p-4 space-y-1">
                                    <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider">Khata Customers</span>
                                    <div className="text-2xl sm:text-3xl font-token font-bold text-[#176B65]">
                                      {khataList.length}
                                    </div>
                                    <span className="text-[11px] text-[#283B3D]/70 font-semibold block">Total Registered Accounts</span>
                                  </div>

                                  <div className="urban-card rounded-2xl p-4 space-y-1">
                                    <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider">Accounts Due</span>
                                    <div className="text-2xl sm:text-3xl font-token font-bold text-amber-700">
                                      {customersWithDue.length}
                                    </div>
                                    <span className="text-[11px] text-[#283B3D]/70 font-semibold block">Customers with balance</span>
                                  </div>

                                  <div className="urban-card rounded-2xl p-4 space-y-1 bg-gradient-to-br from-emerald-50 to-white border-emerald-200">
                                    <span className="text-[10px] uppercase font-bold text-emerald-700 tracking-wider">Zero Balance</span>
                                    <div className="text-2xl sm:text-3xl font-token font-bold text-emerald-700">
                                      {settledCustomers.length}
                                    </div>
                                    <span className="text-[11px] text-emerald-700/80 font-semibold block">Fully Cleared / Settled</span>
                                  </div>
                                </div>

                                {/* Khata Ledger Main Table Card */}
                                <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCE9E3] shadow-xs space-y-5">
                                  {/* Card Header with Search & CTAs */}
                                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#DCE9E3] pb-4">
                                    <div className="flex items-center gap-3">
                                      <div className="w-10 h-10 rounded-2xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center shrink-0">
                                        <BookOpen className="w-5 h-5" />
                                      </div>
                                      <div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <h3 className="font-black text-base text-[#283B3D]">
                                            Customer Credit Ledger
                                          </h3>
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setNewCustomerKhataModalOpen(true)}
                                        className="px-4 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white font-bold text-xs shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                                      >
                                        <Plus className="w-4 h-4" />
                                        <span>+ Add Customer Khata</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={handleDownloadKhataCsv}
                                        className="px-3.5 py-2 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] border border-[#DCE9E3] text-xs font-bold text-[#283B3D] transition-colors flex items-center gap-1.5 cursor-pointer active:scale-95"
                                        title="Export customer balances to CSV"
                                      >
                                        <Download className="w-3.5 h-3.5 text-[#176B65]" />
                                        <span>Export CSV</span>
                                      </button>
                                    </div>
                                  </div>

                                  {/* Filters & Search Toolbar */}
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F3F1E9]/50 p-3 rounded-2xl border border-[#DCE9E3]">
                                    {/* Search */}
                                    <div className="relative flex-1">
                                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                      <input
                                        type="text"
                                        placeholder="Search by customer name or phone number..."
                                        value={khataSearch}
                                        onChange={(e) => setKhataSearch(e.target.value)}
                                        className="w-full bg-white border border-[#DCE9E3] rounded-xl pl-9 pr-3 py-1.5 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                      />
                                      {khataSearch && (
                                        <button
                                          type="button"
                                          onClick={() => setKhataSearch('')}
                                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
                                        >
                                          ✕
                                        </button>
                                      )}
                                    </div>

                                    {/* Filter Chips */}
                                    <div className="flex items-center gap-1.5 shrink-0 flex-nowrap sm:flex-wrap overflow-x-auto pb-1 sm:pb-0 no-scrollbar max-w-full">
                                      <span className="text-[11px] font-bold text-slate-500 mr-1 hidden sm:inline">Filter:</span>
                                      {[
                                        { id: 'ALL', label: `All (${khataList.length})` },
                                        { id: 'DUE', label: `Pending Due (${customersWithDue.length})` },
                                        { id: 'SETTLED', label: `Cleared (${settledCustomers.length})` },
                                        { id: 'HIGH', label: `High Due ≥₹300 (${khataList.filter(c => (c.totalPending || 0) >= 300).length})` }
                                      ].map((flt) => (
                                        <button
                                          key={flt.id}
                                          type="button"
                                          onClick={() => setKhataFilter(flt.id)}
                                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer shrink-0 ${khataFilter === flt.id
                                            ? 'bg-[#176B65] text-white shadow-xs'
                                            : 'bg-white border border-[#DCE9E3] text-[#283B3D] hover:bg-slate-50'
                                            }`}
                                        >
                                          {flt.label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>

                                  {/* Khata Customers List / Table */}
                                  {filteredKhata.length > 0 ? (
                                    <>
                                      {/* MOBILE VIEW (< md): Touch-Friendly Responsive Customer Cards */}
                                      <div className="block md:hidden space-y-3">
                                        {filteredKhata.map((customer) => {
                                          const isDue = (customer.totalPending || 0) > 0;
                                          const lastTx = customer.transactions && customer.transactions[0];

                                          // Parse clean name and services/notes
                                          let cleanName = (customer.customerName || 'Customer').trim();
                                          let serviceNote = (lastTx?.serviceOrReason || '').trim();
                                          if (cleanName.includes('(')) {
                                            const match = cleanName.match(/^(.*?)\s*\((.*)\)$/);
                                            if (match) {
                                              cleanName = match[1].trim();
                                              if (!serviceNote) serviceNote = match[2].trim();
                                            }
                                          }

                                          return (
                                            <div
                                              key={customer.id}
                                              className={`p-4 rounded-2xl border transition-all shadow-xs ${isDue ? 'bg-gradient-to-br from-rose-50/40 via-white to-white border-rose-200' : 'bg-white border-[#DCE9E3]'
                                                }`}
                                            >
                                              {/* Card Header: Avatar + Name + Contact + Due Badge */}
                                              <div className="flex items-start justify-between gap-3">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-bold text-sm shrink-0 ${isDue ? 'bg-rose-100 text-rose-800 border border-rose-200 shadow-2xs' : 'bg-emerald-100 text-emerald-800 border border-emerald-200 shadow-2xs'
                                                    }`}>
                                                    {cleanName.charAt(0) || 'C'}
                                                  </div>
                                                  <div className="min-w-0">
                                                    <span className="font-black text-sm text-[#283B3D] truncate block">
                                                      {cleanName}
                                                    </span>
                                                    {customer.customerPhone && customer.customerPhone !== 'Offline' ? (
                                                      <a
                                                        href={`tel:${customer.customerPhone}`}
                                                        className="text-[11px] text-[#176B65] font-bold hover:underline inline-flex items-center gap-1 mt-0.5"
                                                      >
                                                        <PhoneCall className="w-2.5 h-2.5 text-emerald-600" />
                                                        <span>+91 {customer.customerPhone}</span>
                                                      </a>
                                                    ) : (
                                                      <span className="text-[10px] text-slate-400 font-medium block mt-0.5">
                                                        Walk-in / No Phone
                                                      </span>
                                                    )}
                                                  </div>
                                                </div>

                                                {/* Pending Balance Badge */}
                                                <div className="text-right shrink-0">
                                                  <div className={`font-token font-bold text-base leading-tight ${isDue ? 'text-rose-700' : 'text-emerald-700'}`}>
                                                    ₹{(customer.totalPending || 0).toLocaleString('en-IN')}
                                                  </div>
                                                  <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full inline-block mt-0.5 ${isDue ? 'bg-rose-100 text-rose-800 border border-rose-200/60' : 'bg-emerald-100 text-emerald-800 border border-emerald-200/60'
                                                    }`}>
                                                    {isDue ? 'Outstanding Due' : 'Cleared ✓'}
                                                  </span>
                                                </div>
                                              </div>

                                              {/* Middle Strip: Service / Reason + Tx count */}
                                              <div className="mt-3 pt-2.5 border-t border-[#DCE9E3]/70 flex items-center justify-between text-[11px] gap-2">
                                                <span className="text-slate-600 font-medium truncate flex-1">
                                                  <strong className="text-[#283B3D]">Last: </strong>
                                                  {serviceNote || 'Service on credit'}
                                                </span>
                                                <span className="text-slate-400 font-semibold text-[10px] shrink-0">
                                                  {customer.lastUpdated ? new Date(customer.lastUpdated).toLocaleDateString('en-IN') : 'Recent'} • {customer.transactions?.length || 1} entries
                                                </span>
                                              </div>

                                              {/* Mobile Action Buttons (2x2 Grid) */}
                                              <div className="grid grid-cols-2 gap-2 pt-3">
                                                {isDue ? (
                                                  <button
                                                    type="button"
                                                    onClick={() => handleOpenKhataEntryModal(customer, 'PAYMENT')}
                                                    className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-all cursor-pointer shadow-xs active:scale-95 flex items-center justify-center gap-1.5"
                                                  >
                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                    <span>Jama (Pay)</span>
                                                  </button>
                                                ) : (
                                                  <button
                                                    type="button"
                                                    disabled
                                                    className="py-2.5 px-3 rounded-xl bg-slate-100 text-slate-400 font-bold text-xs flex items-center justify-center gap-1.5 cursor-not-allowed"
                                                  >
                                                    <span>No Balance ✓</span>
                                                  </button>
                                                )}

                                                <button
                                                  type="button"
                                                  onClick={() => handleOpenKhataEntryModal(customer, 'CREDIT')}
                                                  className="py-2.5 px-3 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] border border-[#DCE9E3] text-[#283B3D] font-bold text-xs transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-1.5"
                                                >
                                                  <Plus className="w-3.5 h-3.5 text-[#176B65]" />
                                                  <span>+ Udhaar</span>
                                                </button>

                                                {isDue && customer.customerPhone && customer.customerPhone !== 'Offline' ? (
                                                  <button
                                                    type="button"
                                                    onClick={() => handleSendWhatsAppKhataReminder(customer)}
                                                    className="py-2.5 px-3 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-white font-bold text-xs transition-all cursor-pointer active:scale-95 shadow-xs flex items-center justify-center gap-1.5"
                                                  >
                                                    <MessageCircle className="w-3.5 h-3.5 fill-current" />
                                                    <span>Remind WA</span>
                                                  </button>
                                                ) : (
                                                  <a
                                                    href={customer.customerPhone && customer.customerPhone !== 'Offline' ? `tel:${customer.customerPhone}` : '#'}
                                                    className={`py-2.5 px-3 rounded-xl border border-[#DCE9E3] font-bold text-xs transition-all flex items-center justify-center gap-1.5 ${customer.customerPhone && customer.customerPhone !== 'Offline'
                                                      ? 'bg-white hover:bg-slate-50 text-[#283B3D] cursor-pointer'
                                                      : 'bg-slate-50 text-slate-400 cursor-not-allowed'
                                                      }`}
                                                  >
                                                    <PhoneCall className="w-3.5 h-3.5 text-emerald-600" />
                                                    <span>Call Customer</span>
                                                  </a>
                                                )}

                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setStatementCustomer(customer);
                                                    setStatementModalOpen(true);
                                                  }}
                                                  className="py-2.5 px-3 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] text-[#283B3D] font-bold text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs active:scale-95"
                                                >
                                                  <History className="w-3.5 h-3.5 text-[#176B65]" />
                                                  <span>Passbook</span>
                                                </button>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>

                                      {/* DESKTOP VIEW (>= md): Full Wide Table */}
                                      <div className="hidden md:block overflow-x-auto">
                                        <table className="w-full text-left border-collapse">
                                          <thead>
                                            <tr className="border-b border-[#DCE9E3] text-[10px] uppercase font-black text-slate-400 tracking-wider">
                                              <th className="py-3 px-3">Customer</th>
                                              <th className="py-3 px-3">Contact</th>
                                              <th className="py-3 px-3">Pending Udhaar</th>
                                              <th className="py-3 px-3">Last Activity</th>
                                              <th className="py-3 px-3 text-right">Actions</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-[#DCE9E3]/70 text-xs">
                                            {filteredKhata.map((customer) => {
                                              const isDue = (customer.totalPending || 0) > 0;
                                              const lastTx = customer.transactions && customer.transactions[0];

                                              let cleanName = (customer.customerName || 'Customer').trim();
                                              let serviceNote = (lastTx?.serviceOrReason || '').trim();
                                              if (cleanName.includes('(')) {
                                                const match = cleanName.match(/^(.*?)\s*\((.*)\)$/);
                                                if (match) {
                                                  cleanName = match[1].trim();
                                                  if (!serviceNote) serviceNote = match[2].trim();
                                                }
                                              }

                                              return (
                                                <tr key={customer.id} className="hover:bg-[#F3F1E9]/40 transition-colors">
                                                  {/* Customer Name */}
                                                  <td className="py-3.5 px-3">
                                                    <div className="flex items-center gap-2.5">
                                                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${isDue ? 'bg-rose-100 text-rose-800 border border-rose-200' : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                        }`}>
                                                        {cleanName.charAt(0) || 'C'}
                                                      </div>
                                                      <div>
                                                        <span className="font-black text-[#283B3D] block">{cleanName}</span>
                                                        <span className="text-[10px] text-slate-400 font-semibold">
                                                          {customer.transactions?.length || 1} transactions
                                                        </span>
                                                      </div>
                                                    </div>
                                                  </td>

                                                  {/* Contact */}
                                                  <td className="py-3.5 px-3">
                                                    <span className="font-semibold text-slate-600 block">
                                                      {customer.customerPhone && customer.customerPhone !== 'Offline'
                                                        ? `+91 ${customer.customerPhone}`
                                                        : 'Walk-in / No Phone'
                                                      }
                                                    </span>
                                                  </td>

                                                  {/* Pending Udhaar */}
                                                  <td className="py-3.5 px-3">
                                                    <div className="flex items-center gap-2">
                                                      <span className={`font-token font-bold text-sm ${isDue ? 'text-rose-700' : 'text-emerald-700'}`}>
                                                        ₹{(customer.totalPending || 0).toLocaleString('en-IN')}
                                                      </span>
                                                      <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full whitespace-nowrap ${isDue ? 'bg-rose-100 text-rose-800 border border-rose-200/60' : 'bg-emerald-100 text-emerald-800 border border-emerald-200/60'
                                                        }`}>
                                                        {isDue ? 'Outstanding Due' : 'Cleared ✓'}
                                                      </span>
                                                    </div>
                                                  </td>

                                                  {/* Last Activity */}
                                                  <td className="py-3.5 px-3">
                                                    <div className="space-y-0.5 max-w-[220px]">
                                                      <span className="text-[11px] font-bold text-[#283B3D] block line-clamp-1">
                                                        {serviceNote || 'Account opened'}
                                                      </span>
                                                      <span className="text-[10px] text-slate-400 font-semibold block">
                                                        {customer.lastUpdated ? new Date(customer.lastUpdated).toLocaleDateString('en-IN') : 'Recent'}
                                                      </span>
                                                    </div>
                                                  </td>

                                                  {/* Actions */}
                                                  <td className="py-3.5 px-3 text-right">
                                                    <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                                      {/* Jama (Receive Payment) */}
                                                      {isDue && (
                                                        <button
                                                          type="button"
                                                          onClick={() => handleOpenKhataEntryModal(customer, 'PAYMENT')}
                                                          className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 font-bold text-[11px] transition-all cursor-pointer shadow-2xs active:scale-95 flex items-center gap-1"
                                                          title="Receive payment from customer (Jama)"
                                                        >
                                                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                                          <span>Jama</span>
                                                        </button>
                                                      )}

                                                      {/* Add Udhaar */}
                                                      <button
                                                        type="button"
                                                        onClick={() => handleOpenKhataEntryModal(customer, 'CREDIT')}
                                                        className="px-2.5 py-1.5 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] border border-[#DCE9E3] text-[#283B3D] font-bold text-[11px] transition-all cursor-pointer active:scale-95 flex items-center gap-1"
                                                        title="Add manual credit / udhaar entry"
                                                      >
                                                        <Plus className="w-3.5 h-3.5 text-[#176B65]" />
                                                        <span>+ Udhaar</span>
                                                      </button>

                                                      {/* WhatsApp Reminder */}
                                                      {isDue && customer.customerPhone && customer.customerPhone !== 'Offline' && (
                                                        <button
                                                          type="button"
                                                          onClick={() => handleSendWhatsAppKhataReminder(customer)}
                                                          className="px-2.5 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-white font-bold text-[11px] transition-all cursor-pointer active:scale-95 shadow-2xs flex items-center gap-1"
                                                          title="Send polite WhatsApp payment reminder"
                                                        >
                                                          <MessageCircle className="w-3.5 h-3.5 fill-current" />
                                                          <span>Remind</span>
                                                        </button>
                                                      )}

                                                      {/* Statement / Passbook */}
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          setStatementCustomer(customer);
                                                          setStatementModalOpen(true);
                                                        }}
                                                        className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] text-[#283B3D] font-bold text-[11px] transition-colors cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
                                                        title="View complete Khata statement passbook"
                                                      >
                                                        <History className="w-3.5 h-3.5 text-[#176B65]" />
                                                        <span>Passbook</span>
                                                      </button>
                                                    </div>
                                                  </td>
                                                </tr>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                    </>
                                  ) : (
                                    <div className="py-12 text-center space-y-3">
                                      <BookOpen className="w-10 h-10 text-slate-400 mx-auto" />
                                      <div className="space-y-1">
                                        <h4 className="font-bold text-sm text-[#283B3D]">No Customer Khata Accounts Found</h4>
                                        <p className="text-xs text-slate-400 max-w-sm mx-auto">
                                          {khataSearch
                                            ? `No customers match "${khataSearch}". Try searching with another name or phone number.`
                                            : "Start recording customer udhaar and payments to maintain your digital Khata."
                                          }
                                        </p>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setNewCustomerKhataModalOpen(true)}
                                        className="px-4 py-2 rounded-xl bg-[#176B65] text-white text-xs font-bold hover:bg-[#125550] transition-colors cursor-pointer shadow-xs inline-flex items-center gap-1.5"
                                      >
                                        <Plus className="w-4 h-4" />
                                        <span>Register First Khata Customer</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </motion.div>
                            );
                          })()}

                          {/* ========================================================= */}
                          {/* TAB 3: SHOP PROFILE & OPERATING HOURS EDITOR (BRD FR-602) */}
                          {/* ========================================================= */}
                          {activeTab === 'PROFILE' && (
                            <motion.div
                              initial={{ opacity: 0, y: 15 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="space-y-6"
                            >
                              {/* Hero Profile Summary Card */}
                              <div className="bg-white rounded-3xl p-6 sm:p-7 border border-[#DCE9E3] shadow-xs space-y-6">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#DCE9E3] pb-6">
                                  <div className="flex items-center gap-4">
                                    <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-[#176B65] to-[#283B3D] text-[#F3F1E9] flex items-center justify-center font-black text-2xl shadow-md border-2 border-[#176B65]">
                                      {activeShop?.name?.charAt(0) || 'A'}
                                    </div>
                                    <div>
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <h2 className="text-xl sm:text-2xl font-black text-[#283B3D]">
                                          {activeShop?.name || 'Local Merchant Shop'}
                                        </h2>
                                        <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                                          Verified Shopkeeper
                                        </span>
                                      </div>
                                      <p className="text-xs text-[#283B3D]/70 font-semibold mt-1 flex items-center gap-2">
                                        <MapPin className="w-3.5 h-3.5 text-[#176B65]" />
                                        <span>{activeShop?.zone || 'Hazratganj Main Market'}</span>
                                        <span>•</span>
                                        <span className="font-bold text-[#176B65]">{activeShop?.categoryName || 'General Store'}</span>
                                        <span>•</span>
                                        <span>Owner: {activeShop?.ownerName || 'Merchant'}</span>
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className={`px-3 py-1.5 rounded-2xl text-xs font-black flex items-center gap-1.5 ${shopStatus === 'OPEN'
                                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                      : shopStatus === 'PAUSED'
                                        ? 'bg-amber-100 text-amber-800 border border-amber-200 animate-pulse'
                                        : 'bg-rose-100 text-rose-800 border border-rose-200'
                                      }`}>
                                      <span className={`w-2 h-2 rounded-full ${shopStatus === 'OPEN' ? 'bg-emerald-600' : shopStatus === 'PAUSED' ? 'bg-amber-600' : 'bg-rose-600'
                                        }`} />
                                      <span>Currently {shopStatus}</span>
                                    </span>
                                  </div>
                                </div>

                                {/* Quick Metrics Bar */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                                  <div className="p-4 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] space-y-1">
                                    <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider flex items-center gap-1">
                                      <Clock className="w-3 h-3 text-[#176B65]" />
                                      <span>Daily Timings</span>
                                    </span>
                                    <div className="text-sm sm:text-base font-black text-[#283B3D]">
                                      {activeShop?.openingHours || '10:00 AM - 08:30 PM'}
                                    </div>
                                    <span className="text-[10px] text-[#283B3D]/60 font-semibold block">Customer Open Window</span>
                                  </div>

                                  <div className="p-4 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] space-y-1">
                                    <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider flex items-center gap-1">
                                      <CalendarDays className="w-3 h-3 text-amber-700" />
                                      <span>Weekly Off</span>
                                    </span>
                                    <div className="text-sm sm:text-base font-black text-[#283B3D]">
                                      {(() => {
                                        const offInfo = isShopWeeklyOffToday(activeShop?.weeklyOff);
                                        if (offInfo.offDaysList.length === 0) return 'Open 7 Days';
                                        return offInfo.isOffToday ? `${offInfo.formattedSummary} (Today Off)` : offInfo.formattedSummary;
                                      })()}
                                    </div>
                                    <span className="text-[10px] text-[#283B3D]/60 font-semibold block">Official Holiday</span>
                                  </div>

                                  <div className="p-4 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] space-y-1">
                                    <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider flex items-center gap-1">
                                      <PhoneCall className="w-3 h-3 text-emerald-700" />
                                      <span>Support Line</span>
                                    </span>
                                    <div className="text-sm sm:text-base font-black text-[#283B3D]">
                                      +91 {activeShop?.phone || '9876543210'}
                                    </div>
                                    <span className="text-[10px] text-[#283B3D]/60 font-semibold block">Customer WhatsApp</span>
                                  </div>
                                </div>
                              </div>

                              {/* Success Feedback Alert */}
                              {profileSavedFeedback && (
                                <motion.div
                                  initial={{ opacity: 0, y: -10 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-900 flex items-center gap-3 shadow-sm"
                                >
                                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                                  <div className="text-xs font-bold">
                                    Shop profile, operating hours, and service pace updated successfully! All active customer pass screens are synced.
                                  </div>
                                </motion.div>
                              )}

                              {/* Settings Editor Form */}
                              <form onSubmit={handleSaveShopProfile} className="space-y-6">
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

                                  {/* PANEL 1: SHOP IDENTITY & CONTACTS */}
                                  <div className="bg-white rounded-3xl p-6 sm:p-7 border border-[#DCE9E3] shadow-xs space-y-4">
                                    <div className="flex items-center gap-2.5 border-b border-[#DCE9E3] pb-3">
                                      <div className="w-8 h-8 rounded-xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center">
                                        <Building className="w-4 h-4" />
                                      </div>
                                      <div>
                                        <h3 className="text-sm font-black text-[#283B3D]">Shop Identity & Details</h3>
                                        <p className="text-[11px] text-[#283B3D]/60 font-semibold">Basic business listing and customer contact</p>
                                      </div>
                                    </div>

                                    <div className="space-y-3">
                                      <div className="space-y-1">
                                        <label className="block text-xs font-bold text-[#283B3D]">
                                          Shop / Counter Name <span className="text-rose-500">*</span>
                                        </label>
                                        <input
                                          type="text"
                                          required
                                          value={editShopName}
                                          onChange={(e) => setEditShopName(e.target.value)}
                                          placeholder="e.g. Royal Salon & Grooming"
                                          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-4 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        />
                                      </div>

                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                          <label className="block text-xs font-bold text-[#283B3D]">
                                            Owner / Manager Name
                                          </label>
                                          <input
                                            type="text"
                                            value={editOwnerName}
                                            onChange={(e) => setEditOwnerName(e.target.value)}
                                            placeholder="e.g. Noor Mohammad"
                                            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-4 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>

                                        <div className="space-y-1">
                                          <label className="block text-xs font-bold text-[#283B3D]">
                                            Business Category
                                          </label>
                                          <select
                                            value={editCategory}
                                            onChange={(e) => setEditCategory(e.target.value)}
                                            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          >
                                            <option value="Barber & Men's Salon">✂️ Barber & Men's Salon</option>
                                            <option value="Beauty Parlour & Women's Spa">💇‍♀️ Beauty Parlour & Spa</option>
                                            <option value="Doctor Clinic & Healthcare">🩺 Doctor Clinic & Healthcare</option>
                                            <option value="Food Stall & Chaat Corner">🍲 Food Stall & Chaat Corner</option>
                                            <option value="Mobile & Electronics Repair">📱 Mobile & Electronics Repair</option>
                                            <option value="Kirana & Daily Grocery">🛒 Kirana & Daily Grocery</option>
                                            <option value="Boutique & Custom Tailoring">🧵 Boutique & Custom Tailoring</option>
                                            <option value="CSC & Jan Seva Kendra">🏛️ CSC & Jan Seva Kendra</option>
                                            <option value="General Store">🏪 General Retail Store</option>
                                          </select>
                                        </div>
                                      </div>

                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                          <label className="block text-xs font-bold text-[#283B3D]">
                                            Primary WhatsApp / Phone <span className="text-rose-500">*</span>
                                          </label>
                                          <div className="flex items-center bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3 py-2 text-xs font-bold text-[#283B3D] focus-within:border-[#176B65]">
                                            <span className="text-slate-400 mr-1.5">+91</span>
                                            <input
                                              type="tel"
                                              maxLength={10}
                                              required
                                              value={editPhone}
                                              onChange={(e) => setEditPhone(e.target.value.replace(/\D/g, ''))}
                                              placeholder="9876543210"
                                              className="w-full bg-transparent font-bold focus:outline-none text-[#283B3D]"
                                            />
                                          </div>
                                        </div>
                                      </div>

                                      <SmartAddressPicker
                                        stateVal={editState}
                                        cityVal={editCity || editZone}
                                        pincodeVal={editPincode}
                                        localityVal={editLocality}
                                        addressVal={editAddress}
                                        latVal={editLat}
                                        lngVal={editLng}
                                        compact
                                        onValidationChange={(v) => {
                                          setProfileAddressValid(Boolean(v?.valid));
                                          setProfileAddressError(v?.error || '');
                                        }}
                                        onChangeFields={(patch) => {
                                          if (patch.state !== undefined) setEditState(patch.state);
                                          if (patch.city !== undefined) {
                                            setEditCity(patch.city);
                                            setEditZone(patch.city);
                                          }
                                          if (patch.pincode !== undefined) setEditPincode(patch.pincode);
                                          if (patch.locality !== undefined) setEditLocality(patch.locality);
                                          if (patch.fullAddress !== undefined) setEditAddress(patch.fullAddress);
                                          if (patch.lat !== undefined && patch.lng !== undefined) {
                                            setEditLat(patch.lat);
                                            setEditLng(patch.lng);
                                          }
                                        }}
                                      />
                                    </div>
                                  </div>

                                  {/* PANEL 2: TIMINGS & OPERATING SCHEDULE (BRD FR-602) */}
                                  <div className="bg-white rounded-3xl p-5 sm:p-7 border border-[#DCE9E3] shadow-xs space-y-4">
                                    <div className="flex items-center gap-2.5 border-b border-[#DCE9E3] pb-3">
                                      <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                                        <Clock className="w-4 h-4" />
                                      </div>
                                      <h3 className="text-sm font-black text-[#283B3D]">Operating Hours &amp; Schedule</h3>
                                    </div>

                                    <div className="space-y-4">
                                      {/* Daily Opening & Closing Hours */}
                                      <div className="grid grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                          <label className="block text-xs font-bold text-[#283B3D]">
                                            Daily Opening Time
                                          </label>
                                          <select
                                            value={editOpenTime}
                                            onChange={(e) => setEditOpenTime(e.target.value)}
                                            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          >
                                            <option value="08:00 AM">08:00 AM</option>
                                            <option value="08:30 AM">08:30 AM</option>
                                            <option value="09:00 AM">09:00 AM</option>
                                            <option value="09:30 AM">09:30 AM</option>
                                            <option value="10:00 AM">10:00 AM</option>
                                            <option value="10:30 AM">10:30 AM</option>
                                            <option value="11:00 AM">11:00 AM</option>
                                          </select>
                                        </div>

                                        <div className="space-y-1">
                                          <label className="block text-xs font-bold text-[#283B3D]">
                                            Daily Closing Time
                                          </label>
                                          <select
                                            value={editCloseTime}
                                            onChange={(e) => setEditCloseTime(e.target.value)}
                                            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          >
                                            <option value="06:00 PM">06:00 PM</option>
                                            <option value="07:00 PM">07:00 PM</option>
                                            <option value="08:00 PM">08:00 PM</option>
                                            <option value="08:30 PM">08:30 PM</option>
                                            <option value="09:00 PM">09:00 PM</option>
                                            <option value="09:30 PM">09:30 PM</option>
                                            <option value="10:00 PM">10:00 PM</option>
                                            <option value="11:00 PM">11:00 PM</option>
                                          </select>
                                        </div>
                                      </div>

                                      {/* Weekly Off Day Selector */}
                                      <div className="space-y-1.5">
                                        <label className="block text-xs font-bold text-[#283B3D] uppercase tracking-wider">
                                          Weekly Off Days
                                        </label>
                                        {(() => {
                                          const selectedOffDays = parseWeeklyOffDays(editWeeklyOff);
                                          const isOpenAllDays = selectedOffDays.length === 0;
                                          const allWeekDays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

                                          const toggleDay = (day) => {
                                            if (day === 'None') {
                                              setEditWeeklyOff('None');
                                              return;
                                            }
                                            const exists = selectedOffDays.includes(day);
                                            const nextDays = exists
                                              ? selectedOffDays.filter(d => d !== day)
                                              : allWeekDays.filter(d => d === day || selectedOffDays.includes(d));
                                            setEditWeeklyOff(nextDays.length > 0 ? nextDays.join(', ') : 'None');
                                          };

                                          return (
                                            <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                                              <button
                                                type="button"
                                                onClick={() => toggleDay('None')}
                                                className={`py-2 px-1 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer text-center border whitespace-nowrap ${isOpenAllDays
                                                  ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                                  : 'bg-[#F3F1E9]/60 hover:bg-[#DCE9E3] text-[#283B3D] border-[#DCE9E3]'
                                                  }`}
                                              >
                                                Open 7 Days
                                              </button>
                                              {allWeekDays.map((day) => {
                                                const isSelected = !isOpenAllDays && selectedOffDays.includes(day);
                                                return (
                                                  <button
                                                    key={day}
                                                    type="button"
                                                    onClick={() => toggleDay(day)}
                                                    className={`py-2 px-1 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer text-center border whitespace-nowrap ${isSelected
                                                      ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                                      : 'bg-[#F3F1E9]/60 hover:bg-[#DCE9E3] text-[#283B3D] border-[#DCE9E3]'
                                                      }`}
                                                  >
                                                    {day.slice(0, 3)}
                                                  </button>
                                                );
                                              })}
                                            </div>
                                          );
                                        })()}
                                      </div>

                                      {/* Afternoon / Lunch Break Window */}
                                      <div className="space-y-1">
                                        <label className="block text-xs font-bold text-[#283B3D]">
                                          Afternoon Break Window
                                        </label>
                                        <input
                                          type="text"
                                          value={editLunchBreak}
                                          onChange={(e) => setEditLunchBreak(e.target.value)}
                                          placeholder="02:00 PM - 03:00 PM"
                                          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-4 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        />
                                      </div>

                                      {/* Summary Preview */}
                                      <div className="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 text-xs text-amber-900 font-semibold flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                                        <span>Active Schedule:</span>
                                        <strong className="text-amber-800">
                                          {editOpenTime} – {editCloseTime} ({isShopWeeklyOffToday(editWeeklyOff).formattedSummary})
                                        </strong>
                                      </div>

                                      {/* WhatsApp Alerts Toggle */}
                                      <div className="flex items-center justify-between p-3 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3]">
                                        <div>
                                          <span className="text-xs font-black text-[#283B3D] block">WhatsApp Alerts</span>
                                          <span className="text-[10px] text-[#283B3D]/60 font-semibold">Notify when 2 turns remain</span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => setEditEnableWhatsapp(!editEnableWhatsapp)}
                                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${editEnableWhatsapp ? 'bg-[#176B65]' : 'bg-slate-300'
                                            }`}
                                        >
                                          <span
                                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${editEnableWhatsapp ? 'translate-x-5' : 'translate-x-0'
                                              }`}
                                          />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex justify-end">
                                  <button
                                    type="submit"
                                    disabled={!profileAddressValid}
                                    className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-[#176B65] hover:bg-[#135853] text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed"
                                  >
                                    <Save className="w-4 h-4 text-emerald-300" />
                                    <span>Save Shop Profile & Timings</span>
                                  </button>
                                </div>
                              </form>
                            </motion.div>
                          )}

                          {/* ========================================================= */}
                          {/* TAB 4: CUSTOMER REVIEWS & RATINGS CONSOLE (BRD FR-1105)   */}
                          {/* ========================================================= */}
                          {activeTab === 'REVIEWS' && (() => {
                            const filteredReviews = reviewsList.filter(r => {
                              if (reviewFilterRating === 5 && r.rating !== 5) return false;
                              if (reviewFilterRating === 4 && r.rating !== 4) return false;
                              if (reviewFilterRating === 3 && r.rating !== 3) return false;
                              if (reviewFilterRating === 'LOW' && r.rating > 3) return false;
                              if (reviewFilterRating === 'AWAITING_REPLY' && r.merchantReply) return false;

                              if (reviewSearchQuery.trim()) {
                                const q = reviewSearchQuery.toLowerCase();
                                const matchName = (r.customerName || '').toLowerCase().includes(q);
                                const matchToken = (r.tokenNumber || '').toLowerCase().includes(q);
                                const matchComment = (r.comment || '').toLowerCase().includes(q);
                                const matchService = (r.serviceName || '').toLowerCase().includes(q);
                                return matchName || matchToken || matchComment || matchService;
                              }
                              return true;
                            });

                            const pendingRepliesCount = reviewsList.filter(r => !r.merchantReply).length;

                            return (
                              <motion.div
                                initial={{ opacity: 0, y: 15 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="space-y-6"
                              >
                                {/* OVERVIEW SCORE & DISTRIBUTION CARD */}
                                <div className="bg-white rounded-3xl p-6 sm:p-7 border border-[#DCE9E3] shadow-xs space-y-6">
                                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-b border-[#DCE9E3] pb-6">

                                    {/* Score & Stars */}
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5">
                                      <div className="flex sm:block items-center justify-between gap-3 p-3.5 sm:p-4 bg-gradient-to-br from-amber-50 to-orange-50/60 rounded-2xl sm:rounded-3xl border border-amber-200/80 shrink-0 sm:min-w-[120px] sm:text-center">
                                        <div className="flex items-center sm:block gap-3">
                                          <span className="text-3xl sm:text-5xl font-token font-black text-amber-900 block leading-none">
                                            {avgRating}
                                          </span>
                                          <div className="flex items-center sm:justify-center gap-0.5 sm:my-1.5">
                                            {[1, 2, 3, 4, 5].map((s) => (
                                              <Star
                                                key={s}
                                                className={`w-4 h-4 ${s <= Math.round(Number(avgRating))
                                                  ? 'fill-amber-400 text-amber-500'
                                                  : 'fill-slate-200 text-slate-300'
                                                  }`}
                                              />
                                            ))}
                                          </div>
                                        </div>
                                        <span className="text-[10px] uppercase font-bold text-amber-800 tracking-wider">
                                          Overall Score
                                        </span>
                                      </div>

                                      <div className="space-y-2 min-w-0">
                                        <h2 className="text-lg sm:text-2xl font-black text-[#283B3D]">
                                          Customer Reviews
                                        </h2>
                                        <div className="flex flex-wrap items-center gap-2 text-xs">
                                          <span className="font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-xl flex items-center gap-1 whitespace-nowrap">
                                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                            <span>{totalReviewsCount} {totalReviewsCount === 1 ? 'Review' : 'Reviews'}</span>
                                          </span>
                                          <span className="font-bold text-[#176B65] bg-[#DCE9E3]/50 border border-[#DCE9E3] px-2.5 py-1 rounded-xl flex items-center gap-1 whitespace-nowrap">
                                            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                                            <span>{repliedCount} Replied</span>
                                          </span>
                                        </div>
                                      </div>
                                    </div>

                                    {/* Rating Distribution Breakdown */}
                                    <div className="w-full lg:w-72 space-y-1.5 bg-[#F3F1E9]/50 p-4 rounded-2xl border border-[#DCE9E3]">
                                      {ratingDistribution.map(({ stars, count, percent }) => (
                                        <div key={stars} className="flex items-center gap-2 text-xs font-semibold text-[#283B3D]">
                                          <span className="w-7 text-right shrink-0 flex items-center justify-end gap-0.5 text-xs font-bold">
                                            {stars} <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                                          </span>
                                          <div className="flex-1 h-2 bg-white rounded-full overflow-hidden border border-[#DCE9E3]">
                                            <div
                                              className="h-full bg-amber-400 rounded-full transition-all duration-500"
                                              style={{ width: `${percent}%` }}
                                            />
                                          </div>
                                          <span className="w-8 text-[11px] font-bold text-slate-500 text-right">{count}</span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>

                                  {/* Customer Compliments / Sentiment Badges */}
                                  {(() => {
                                    const allTags = reviewsList.flatMap(r => r.tags || []);
                                    const tagCounts = allTags.reduce((acc, t) => {
                                      acc[t] = (acc[t] || 0) + 1;
                                      return acc;
                                    }, {});
                                    const uniqueTags = Object.entries(tagCounts);
                                    if (uniqueTags.length === 0) return null;
                                    return (
                                      <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <span className="text-[11px] font-black uppercase tracking-wider text-slate-400 mr-1">
                                          Customer Praise:
                                        </span>
                                        {uniqueTags.map(([tag, count], idx) => (
                                          <span key={idx} className="px-3 py-1 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold flex items-center gap-1">
                                            <ThumbsUp className="w-3 h-3 text-emerald-600" />
                                            <span>{tag} ({count})</span>
                                          </span>
                                        ))}
                                      </div>
                                    );
                                  })()}
                                </div>

                                {/* SEARCH & RATING FILTER BAR */}
                                <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#DCE9E3] shadow-xs space-y-3">
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    {/* Search */}
                                    <div className="relative flex-1">
                                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                                      <input
                                        type="text"
                                        value={reviewSearchQuery}
                                        onChange={(e) => setReviewSearchQuery(e.target.value)}
                                        placeholder="Search reviews..."
                                        className="w-full pl-9 pr-4 py-2.5 bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                      />
                                      {reviewSearchQuery && (
                                        <button
                                          onClick={() => setReviewSearchQuery('')}
                                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
                                        >
                                          Clear
                                        </button>
                                      )}
                                    </div>

                                    <div className="text-xs text-[#283B3D]/70 font-semibold shrink-0">
                                      Showing <strong>{filteredReviews.length}</strong> of {totalReviewsCount} reviews
                                    </div>
                                  </div>

                                  {/* Filter Pills */}
                                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                    <button
                                      type="button"
                                      onClick={() => setReviewFilterRating('ALL')}
                                      className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border whitespace-nowrap ${reviewFilterRating === 'ALL'
                                        ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                        : 'bg-white hover:bg-[#F3F1E9] text-[#283B3D] border-[#DCE9E3]'
                                        }`}
                                    >
                                      All ({totalReviewsCount})
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setReviewFilterRating(5)}
                                      className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border flex items-center gap-1 whitespace-nowrap ${reviewFilterRating === 5
                                        ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                        : 'bg-white hover:bg-[#F3F1E9] text-[#283B3D] border-[#DCE9E3]'
                                        }`}
                                    >
                                      <span>5 ★</span>
                                      <span className="text-[10px] opacity-80">({reviewsList.filter(r => r.rating === 5).length})</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setReviewFilterRating(4)}
                                      className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border flex items-center gap-1 whitespace-nowrap ${reviewFilterRating === 4
                                        ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                        : 'bg-white hover:bg-[#F3F1E9] text-[#283B3D] border-[#DCE9E3]'
                                        }`}
                                    >
                                      <span>4 ★</span>
                                      <span className="text-[10px] opacity-80">({reviewsList.filter(r => r.rating === 4).length})</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setReviewFilterRating('LOW')}
                                      className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border flex items-center gap-1 whitespace-nowrap ${reviewFilterRating === 'LOW'
                                        ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                        : 'bg-white hover:bg-[#F3F1E9] text-[#283B3D] border-[#DCE9E3]'
                                        }`}
                                    >
                                      <span>3 ★ &amp; Below</span>
                                      <span className="text-[10px] opacity-80">({reviewsList.filter(r => r.rating <= 3).length})</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setReviewFilterRating('AWAITING_REPLY')}
                                      className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer border flex items-center gap-1 whitespace-nowrap ${reviewFilterRating === 'AWAITING_REPLY'
                                        ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                        : 'bg-white hover:bg-[#F3F1E9] text-[#283B3D] border-[#DCE9E3]'
                                        }`}
                                    >
                                      <span>Awaiting Reply</span>
                                      <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${reviewFilterRating === 'AWAITING_REPLY' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                                        }`}>
                                        {pendingRepliesCount}
                                      </span>
                                    </button>
                                  </div>
                                </div>

                                {/* REVIEWS LIST (5 per page) */}
                                {filteredReviews.length > 0 ? (() => {
                                  const pageSize = 5;
                                  const totalPages = Math.ceil(filteredReviews.length / pageSize) || 1;
                                  const safePage = Math.min(Math.max(1, merchantReviewsPage), totalPages);
                                  const startIdx = (safePage - 1) * pageSize;
                                  const pagedReviews = filteredReviews.slice(startIdx, startIdx + pageSize);

                                  return (
                                    <div className="space-y-4">
                                      {pagedReviews.map((rev) => (
                                        <div
                                          key={rev.id}
                                          className={`bg-white rounded-3xl p-4 sm:p-6 border shadow-xs transition-all space-y-3.5 ${rev.flagged ? 'border-rose-200 bg-rose-50/20' : 'border-[#DCE9E3]'
                                            }`}
                                        >
                                          {/* Header: Customer Name, Token Badge, Rating, Date */}
                                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#DCE9E3] pb-3">
                                            <div className="flex items-center gap-3 min-w-0">
                                              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#176B65] to-[#283B3D] text-white flex items-center justify-center font-bold text-sm shadow-xs shrink-0">
                                                {rev.customerName?.charAt(0) || 'C'}
                                              </div>
                                              <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  <span className="font-black text-sm text-[#283B3D] truncate">{rev.customerName}</span>
                                                  <span className="text-xs font-mono font-bold bg-[#F3F1E9] text-[#176B65] px-2 py-0.5 rounded-md border border-[#DCE9E3] shrink-0">
                                                    {formatTokenNum(rev.tokenNumber)}
                                                  </span>
                                                  {rev.verifiedVisit && (
                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 flex items-center gap-1">
                                                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                                      <span>Verified Token Visit</span>
                                                    </span>
                                                  )}
                                                  {rev.flagged && (
                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 flex items-center gap-1 border border-rose-300">
                                                      <Flag className="w-3 h-3 text-rose-600" />
                                                      <span>Flagged for Admin Moderation</span>
                                                    </span>
                                                  )}
                                                </div>
                                                <span className="text-[11px] text-slate-400 font-medium block mt-0.5">
                                                  {rev.serviceName || 'General Service'} • {rev.date}
                                                </span>
                                              </div>
                                            </div>

                                            {/* Stars */}
                                            <div className="flex items-center gap-1">
                                              {[1, 2, 3, 4, 5].map((s) => (
                                                <Star
                                                  key={s}
                                                  className={`w-4 h-4 ${s <= rev.rating
                                                    ? 'fill-amber-400 text-amber-500'
                                                    : 'fill-slate-200 text-slate-300'
                                                    }`}
                                                />
                                              ))}
                                              <span className="text-xs font-black text-amber-900 ml-1">
                                                {Number(rev.rating || 0).toFixed(1)}
                                              </span>
                                            </div>
                                          </div>

                                          {/* Customer Review Text */}
                                          <p className="text-xs sm:text-sm text-[#283B3D] font-medium leading-relaxed">
                                            &ldquo;{rev.comment}&rdquo;
                                          </p>

                                          {/* Tags */}
                                          {rev.tags && rev.tags.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5">
                                              {rev.tags.map((tag) => (
                                                <span
                                                  key={tag}
                                                  className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#F3F1E9] text-slate-600 border border-[#DCE9E3]"
                                                >
                                                  ✓ {tag}
                                                </span>
                                              ))}
                                            </div>
                                          )}

                                          {/* Merchant Public Reply Box (BRD FR-1106) */}
                                          {rev.merchantReply ? (
                                            <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-1.5 ml-2 sm:ml-4">
                                              <div className="flex items-center justify-between">
                                                <span className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
                                                  <Store className="w-3.5 h-3.5 text-emerald-700" />
                                                  <span>Response from {activeShop?.name || 'Shopkeeper'} (Owner)</span>
                                                </span>
                                                <span className="text-[10px] text-emerald-700 font-bold">
                                                  {rev.merchantReplyDate || 'Recent'}
                                                </span>
                                              </div>
                                              <p className="text-xs text-emerald-950 font-medium">
                                                {rev.merchantReply}
                                              </p>
                                              <div className="pt-1 flex items-center justify-end">
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setReplyingToReview(rev);
                                                    setReplyText(rev.merchantReply || '');
                                                    setReplyModalOpen(true);
                                                  }}
                                                  className="text-[11px] font-bold text-emerald-800 hover:text-emerald-900 underline cursor-pointer"
                                                >
                                                  Edit Reply
                                                </button>
                                              </div>
                                            </div>
                                          ) : (
                                            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#DCE9E3]/70 flex-wrap">
                                              {!rev.flagged && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setFlaggingReview(rev);
                                                    setFlagReason('Not a real customer visit');
                                                    setFlagModalOpen(true);
                                                  }}
                                                  className="px-3 py-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                                  title="Report suspicious or fake review"
                                                >
                                                  <Flag className="w-3.5 h-3.5 shrink-0" />
                                                  <span>Report</span>
                                                </button>
                                              )}

                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setReplyingToReview(rev);
                                                  setReplyText('');
                                                  setReplyModalOpen(true);
                                                }}
                                                className="px-4 py-1.5 rounded-xl bg-[#176B65] hover:bg-[#135853] text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95 whitespace-nowrap shrink-0"
                                              >
                                                <Reply className="w-3.5 h-3.5 shrink-0" />
                                                <span>Reply</span>
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      ))}

                                      {totalPages > 1 && (
                                        <div className="bg-white rounded-2xl p-3 sm:p-4 border border-[#DCE9E3] flex items-center justify-between gap-2 flex-wrap">
                                          <span className="text-[11px] font-semibold text-slate-500">
                                            Showing {startIdx + 1}–{Math.min(startIdx + pageSize, filteredReviews.length)} of {filteredReviews.length} (Page {safePage} of {totalPages})
                                          </span>
                                          <div className="flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              disabled={safePage <= 1}
                                              onClick={() => setMerchantReviewsPage(p => Math.max(1, p - 1))}
                                              className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#283B3D] transition-all cursor-pointer"
                                            >
                                              ◀ Prev
                                            </button>
                                            {Array.from({ length: totalPages }).map((_, i) => (
                                              <button
                                                key={i}
                                                type="button"
                                                onClick={() => setMerchantReviewsPage(i + 1)}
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
                                              onClick={() => setMerchantReviewsPage(p => Math.min(totalPages, p + 1))}
                                              className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#283B3D] transition-all cursor-pointer"
                                            >
                                              Next ▶
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })() : (
                                  <div className="bg-white rounded-3xl p-12 text-center border border-[#DCE9E3] shadow-xs space-y-3">
                                    <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                                      <Star className="w-6 h-6" />
                                    </div>
                                    <h4 className="text-base font-black text-[#283B3D]">No Reviews Found</h4>
                                    <p className="text-xs text-slate-400 max-w-sm mx-auto">
                                      {reviewSearchQuery
                                        ? `No reviews match "${reviewSearchQuery}". Try clearing search or selecting "All".`
                                        : 'No customer reviews match your active filter.'}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReviewFilterRating('ALL');
                                        setReviewSearchQuery('');
                                      }}
                                      className="px-4 py-2 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-xs font-bold text-[#283B3D] transition-colors cursor-pointer"
                                    >
                                      Reset Filters
                                    </button>
                                  </div>
                                )}
                              </motion.div>
                            );
                          })()}

                          {/* ========================================================= */}
                          {/* TAB 5: STAFF ATTENDANCE & MULTI-OPERATOR (BRD FR-711)   */}
                          {/* ========================================================= */}
                          {activeTab === 'STAFF' && (() => {
                            const onDutyStaff = staffList.filter(s => s.status === 'ON_DUTY');
                            const onBreakStaff = staffList.filter(s => s.status === 'ON_BREAK');
                            const offDutyStaff = staffList.filter(s => s.status === 'OFF_DUTY');
                            const totalServedAll = staffList.reduce((acc, s) => acc + (s.servedCountToday || 0), 0);
                            const totalRevenueAll = staffList.reduce((acc, s) => acc + (s.revenueGeneratedToday || 0), 0);

                            return (
                              <motion.div
                                initial={{ opacity: 0, y: 15 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="space-y-6"
                              >
                                {/* Feedback Alert */}
                                {staffFeedbackMsg && (
                                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center justify-between shadow-xs">
                                    <span>{staffFeedbackMsg}</span>
                                    <button onClick={() => setStaffFeedbackMsg('')} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                )}

                                {/* KEY METRICS SUMMARY */}
                                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 sm:gap-4">
                                  <div className="urban-card rounded-2xl p-4 space-y-1">
                                    <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider">Total Staff</span>
                                    <div className="text-2xl sm:text-3xl font-token font-bold text-[#176B65]">
                                      {staffList.length}
                                    </div>
                                    <span className="text-[11px] text-[#283B3D]/70 font-semibold block">Registered Operators</span>
                                  </div>

                                  <div className="urban-card rounded-2xl p-4 space-y-1 bg-gradient-to-br from-emerald-50 to-white border-emerald-200">
                                    <span className="text-[10px] uppercase font-bold text-emerald-700 tracking-wider">On Duty Now</span>
                                    <div className="text-2xl sm:text-3xl font-token font-bold text-emerald-700 flex items-center gap-1.5">
                                      <span>{onDutyStaff.length}</span>
                                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                                    </div>
                                    <span className="text-[11px] text-emerald-600/80 font-semibold block">Active at counter stations</span>
                                  </div>

                                  <div className="urban-card rounded-2xl p-4 space-y-1 bg-gradient-to-br from-amber-50 to-white border-amber-200">
                                    <span className="text-[10px] uppercase font-bold text-amber-700 tracking-wider">On Break</span>
                                    <div className="text-2xl sm:text-3xl font-token font-bold text-amber-700">
                                      {onBreakStaff.length}
                                    </div>
                                    <span className="text-[11px] text-amber-600/80 font-semibold block">Tea / Lunch Paused</span>
                                  </div>

                                  <div className="urban-card rounded-2xl p-4 space-y-1">
                                    <span className="text-[10px] uppercase font-bold text-[#283B3D]/60 tracking-wider">Customers Served</span>
                                    <div className="text-2xl sm:text-3xl font-token font-bold text-[#283B3D]">
                                      {totalServedAll}
                                    </div>
                                    <span className="text-[11px] text-[#283B3D]/70 font-semibold block">Staff cuts / visits today</span>
                                  </div>

                                  <div className="urban-card rounded-2xl p-4 space-y-1 col-span-2 sm:col-span-1 bg-gradient-to-br from-teal-50 to-white border-teal-200">
                                    <span className="text-[10px] uppercase font-bold text-teal-800 tracking-wider">Revenue Attributed</span>
                                    <div className="text-2xl sm:text-3xl font-token font-bold text-teal-800">
                                      ₹{totalRevenueAll.toLocaleString('en-IN')}
                                    </div>
                                    <span className="text-[11px] text-teal-700/80 font-semibold block">Combined shift billing</span>
                                  </div>
                                </div>

                                {/* ACTION TOOLBAR & SEARCH */}
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-[#DCE9E3]">
                                  <div className="flex items-center gap-3 flex-wrap">
                                    <div className="flex items-center gap-2 text-xs font-black text-[#283B3D]">
                                      <BadgeCheck className="w-4 h-4 text-[#176B65]" />
                                      <span>Shop Staff Roster ({staffList.length} Members)</span>
                                    </div>
                                    {currentLiveClock && (
                                      <span className="text-[11px] font-mono font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-xl border border-emerald-200 flex items-center gap-1.5 shadow-2xs">
                                        <Clock className="w-3.5 h-3.5 text-emerald-600 animate-spin" style={{ animationDuration: '6s' }} />
                                        <span>Real-Time Clock: {currentLiveClock}</span>
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={handleDownloadStaffAttendanceCsv}
                                      className="px-3.5 py-2 rounded-xl bg-white border border-[#DCE9E3] hover:bg-[#DCE9E3]/40 text-[#283B3D] text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs active:scale-95"
                                      title="Export Attendance & Performance Log to CSV (FR-711)"
                                    >
                                      <Download className="w-4 h-4 text-[#176B65]" />
                                      <span>Export CSV</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setStaffManageModalOpen(true)}
                                      className="px-4 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black transition-colors flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95"
                                    >
                                      <Plus className="w-4 h-4" />
                                      <span>+ Add Staff Member</span>
                                    </button>
                                  </div>
                                </div>

                                {/* STAFF ROSTER CARDS GRID */}
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                  {staffList.map((staff) => {
                                    const cleanWords = (staff.name || '').replace(/[()]/g, '').trim().split(/\s+/);
                                    const initials = cleanWords.slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'ST';
                                    const assignedChair = stationsList.find(
                                      s => (s.staffName || '').trim().toLowerCase() === (staff.name || '').trim().toLowerCase()
                                    );

                                    return (
                                      <div
                                        key={staff.id}
                                        className="urban-card rounded-3xl p-4 sm:p-5 space-y-3.5 transition-all relative hover:border-[#176B65]/40"
                                      >
                                        {/* Header: Photo / Initials, Name, Status Badge (Responsive) */}
                                        <div className="flex items-start justify-between gap-2.5">
                                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black text-sm shrink-0 relative ${staff.status === 'ON_DUTY'
                                              ? 'bg-emerald-100 text-emerald-800 border-2 border-emerald-400'
                                              : staff.status === 'ON_BREAK'
                                                ? 'bg-amber-100 text-amber-800 border-2 border-amber-400'
                                                : 'bg-slate-100 text-slate-600 border border-slate-300'
                                              }`}>
                                              {initials}
                                              <span className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-white ${staff.status === 'ON_DUTY'
                                                ? 'bg-emerald-500 animate-pulse'
                                                : staff.status === 'ON_BREAK'
                                                  ? 'bg-amber-500'
                                                  : 'bg-slate-300'
                                                }`} />
                                            </div>

                                            <div className="min-w-0 flex-1">
                                              <h4 className="font-black text-sm text-[#283B3D] truncate" title={staff.name}>{staff.name}</h4>
                                              <span className="text-[11px] font-semibold text-[#176B65] bg-[#DCE9E3]/70 px-2 py-0.5 rounded-md inline-block mt-0.5 truncate max-w-full">
                                                {staff.role}
                                              </span>
                                            </div>
                                          </div>

                                          <span className={`text-[10px] uppercase font-black px-2.5 py-1 rounded-full shrink-0 whitespace-nowrap self-start ${staff.status === 'ON_DUTY'
                                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                            : staff.status === 'ON_BREAK'
                                              ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                                            }`}>
                                            {staff.status === 'ON_DUTY' ? '● On Duty' : staff.status === 'ON_BREAK' ? '☕ On Break' : 'Off Duty'}
                                          </span>
                                        </div>

                                        {/* Today's Punch Clock & Contact Info */}
                                        <div className="grid grid-cols-2 gap-2 p-3 bg-[#F3F1E9]/60 rounded-2xl border border-[#DCE9E3]/60 text-xs">
                                          <div>
                                            <span className="text-[10px] text-slate-400 uppercase font-bold block">
                                              {staff.status === 'ON_BREAK' ? '☕ On Break At' : staff.status === 'OFF_DUTY' && staff.clockOutTime ? '👋 Clock Out' : '⏰ Clock In'}
                                            </span>
                                            <span className="font-bold text-[#283B3D]">
                                              {staff.status === 'ON_BREAK'
                                                ? (staff.breakTime || 'Just now')
                                                : staff.status === 'OFF_DUTY' && staff.clockOutTime
                                                  ? staff.clockOutTime
                                                  : (staff.clockInTime || 'Not punched yet')}
                                            </span>
                                          </div>
                                          <div>
                                            <span className="text-[10px] text-slate-400 uppercase font-bold block">Contact Phone</span>
                                            <span className="font-mono font-bold text-[#176B65]">
                                              {staff.phone || '9876543210'}
                                            </span>
                                          </div>
                                          <div>
                                            <span className="text-[10px] text-slate-400 uppercase font-bold block">Customers</span>
                                            <span className="font-bold text-emerald-700">{staff.servedCountToday || 0} served</span>
                                          </div>
                                          <div>
                                            <span className="text-[10px] text-slate-400 uppercase font-bold block">Today Revenue</span>
                                            <span className="font-bold text-[#176B65]">₹{(staff.revenueGeneratedToday || 0).toLocaleString('en-IN')}</span>
                                          </div>
                                        </div>

                                        {/* Assigned Chair / Station Selector */}
                                        <div className="p-2.5 rounded-2xl bg-white border border-[#DCE9E3] flex items-center justify-between gap-2">
                                          <div className="min-w-0">
                                            <span className="text-[10px] text-slate-400 uppercase font-bold block">Assigned Chair</span>
                                            {assignedChair?.currentToken ? (
                                              <span className="text-[10px] font-bold text-rose-600">
                                                Serving {formatTokenNum(assignedChair.currentToken.tokenNumber)}
                                              </span>
                                            ) : assignedChair ? (
                                              <span className="text-[10px] font-bold text-emerald-700">Free Now</span>
                                            ) : (
                                              <span className="text-[10px] font-semibold text-amber-700">Not assigned</span>
                                            )}
                                          </div>
                                          <select
                                            value={assignedChair?.id || 'NONE'}
                                            onChange={(e) => {
                                              const targetVal = e.target.value;
                                              const resName = handleAssignStaffToStation(staff.name, targetVal, staff.role);
                                              setStaffFeedbackMsg(
                                                resName
                                                  ? `✅ ${staff.name} assigned to ${resName}`
                                                  : `ℹ️ ${staff.name} unassigned from chair`
                                              );
                                              setTimeout(() => setStaffFeedbackMsg(''), 3000);
                                            }}
                                            className="bg-[#F3F1E9] border border-[#DCE9E3] rounded-xl px-2.5 py-1.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65] cursor-pointer"
                                          >
                                            <option value="NONE">Unassigned</option>
                                            {stationsList.map(st => (
                                              <option key={st.id} value={st.id}>
                                                {st.name}{st.staffName && st.staffName.toLowerCase() !== staff.name.toLowerCase() ? ` (${st.staffName})` : ''}
                                              </option>
                                            ))}
                                            <option value="NEW">+ Add New Chair ({`Chair ${stationsList.length + 1}`})</option>
                                          </select>
                                        </div>

                                        {/* Direct Attendance Action Buttons (Shopkeeper Controlled) */}
                                        <div className="pt-1 border-t border-[#DCE9E3]">
                                          <div className="grid grid-cols-2 gap-2">
                                            {staff.status === 'OFF_DUTY' ? (
                                              <button
                                                type="button"
                                                onClick={() => handleDirectStaffAttendance(staff, 'CLOCK_IN')}
                                                className="col-span-2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                                              >
                                                <CheckCircle2 className="w-4 h-4" />
                                                <span>Mark Present (Clock In)</span>
                                              </button>
                                            ) : (
                                              <>
                                                <button
                                                  type="button"
                                                  onClick={() => handleDirectStaffAttendance(staff, 'BREAK')}
                                                  className={`py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer border active:scale-95 ${staff.status === 'ON_BREAK'
                                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                                    : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                                                    }`}
                                                >
                                                  <Coffee className="w-3.5 h-3.5" />
                                                  <span>{staff.status === 'ON_BREAK' ? 'Resume Duty' : 'Take Break'}</span>
                                                </button>

                                                <button
                                                  type="button"
                                                  onClick={() => handleDirectStaffAttendance(staff, 'CLOCK_OUT')}
                                                  className="py-2 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                                                >
                                                  <LogOut className="w-3.5 h-3.5" />
                                                  <span>Clock Out</span>
                                                </button>
                                              </>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </motion.div>
                            );
                          })()}

                          {/* ========================================================= */}
                          {/* Floating 1-second Save Toast */}
                          {chairSaveToast && (
                            <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-full bg-[#176B65] text-white text-xs font-black shadow-lg flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                              <span>{chairSaveToast}</span>
                            </div>
                          )}

                          {/* ========================================================= */}
                          {/* FULL-PAGE ISSUE WALK-IN PASS                              */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {walkinModalOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 12 }}
                                className="fixed inset-0 z-50 bg-white overflow-y-auto no-scrollbar"
                              >
                                {/* Sticky Top Bar */}
                                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                  <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <button
                                        type="button"
                                        onClick={() => setWalkinModalOpen(false)}
                                        className="px-3 py-1.5 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] font-bold text-xs flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                                      >
                                        <span>← Back</span>
                                      </button>
                                      <div className="w-8 h-8 rounded-xl bg-[#DCE9E3] text-[#176B65] hidden sm:flex items-center justify-center shrink-0">
                                        <UserPlus className="w-4 h-4" />
                                      </div>
                                      <h3 className="font-black text-sm sm:text-base text-[#283B3D] truncate">Issue Walk-in Pass</h3>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setWalkinModalOpen(false)}
                                      className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors cursor-pointer shrink-0"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-5">

                                  <form onSubmit={handleAddWalkin} className="space-y-4">
                                    {Number(walkinGroupSize || 1) === 1 && (
                                      <>
                                        <div>
                                          <label className="block text-xs font-bold text-[#283B3D] mb-1">Customer Name (Optional)</label>
                                          <input
                                            type="text"
                                            placeholder="e.g. Ramesh Kumar / Walk-in Guest"
                                            value={walkinName}
                                            onChange={(e) => setWalkinName(e.target.value)}
                                            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-4 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>

                                        <div>
                                          <label className="block text-xs font-bold text-[#283B3D] mb-1">Mobile Number (Optional)</label>
                                          <input
                                            type="tel"
                                            maxLength={10}
                                            placeholder="9876543210 (Leave blank for offline)"
                                            value={walkinPhone}
                                            onChange={(e) => setWalkinPhone(e.target.value)}
                                            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-4 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>
                                      </>
                                    )}

                                    <div className="space-y-3">
                                      <div>
                                        <div className="flex items-center justify-between mb-1">
                                          <label className="block text-xs font-bold text-[#283B3D]">
                                            Party Size ({walkinGroupSize} {walkinGroupSize === 1 ? 'Person' : 'People'})
                                          </label>
                                          <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                            Custom Group Allowed
                                          </span>
                                        </div>

                                        <div className="flex items-center gap-2">
                                          {/* Stepper with - and + and direct number typing */}
                                          <div className="flex items-center bg-[#F3F1E9] border border-[#DCE9E3] rounded-2xl p-1">
                                            <button
                                              type="button"
                                              onClick={() => setWalkinGroupSize(prev => Math.max(1, Number(prev || 1) - 1))}
                                              className="w-8 h-8 rounded-xl bg-white text-[#283B3D] font-black text-sm flex items-center justify-center hover:bg-slate-100 shadow-2xs cursor-pointer active:scale-95"
                                              title="Decrease party size"
                                            >
                                              -
                                            </button>
                                            <input
                                              type="text"
                                              inputMode="numeric"
                                              pattern="[0-9]*"
                                              maxLength={2}
                                              value={walkinGroupSize}
                                              onChange={(e) => {
                                                const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                                                if (digits === '') {
                                                  setWalkinGroupSize('');
                                                  return;
                                                }
                                                const val = parseInt(digits, 10);
                                                setWalkinGroupSize(val < 1 ? 1 : Math.min(99, val));
                                              }}
                                              onBlur={() => {
                                                if (walkinGroupSize === '' || Number(walkinGroupSize) < 1) {
                                                  setWalkinGroupSize(1);
                                                }
                                              }}
                                              className="w-12 text-center bg-transparent font-black text-sm text-[#283B3D] focus:outline-none"
                                            />
                                            <button
                                              type="button"
                                              onClick={() => setWalkinGroupSize(prev => Math.min(99, Number(prev || 1) + 1))}
                                              className="w-8 h-8 rounded-xl bg-[#176B65] text-white font-black text-sm flex items-center justify-center hover:bg-[#125550] shadow-2xs cursor-pointer active:scale-95"
                                              title="Increase party size"
                                            >
                                              +
                                            </button>
                                          </div>

                                          {/* Quick preset buttons */}
                                          <div className="flex items-center gap-1.5 flex-1">
                                            {[1, 2, 3, 4, 5, 8].map((num) => (
                                              <button
                                                key={num}
                                                type="button"
                                                onClick={() => setWalkinGroupSize(num)}
                                                className={`flex-1 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${walkinGroupSize === num
                                                  ? 'bg-[#176B65] text-white shadow-xs'
                                                  : 'bg-white border border-[#DCE9E3] text-[#283B3D]/70 hover:bg-[#DCE9E3]/40'
                                                  }`}
                                              >
                                                {num}
                                              </button>
                                            ))}
                                          </div>
                                        </div>
                                      </div>

                                      {(() => {
                                        const activeWalkinList = walkinActivePersonIdx === 'ALL'
                                          ? walkinSelectedServices
                                          : (walkinPersonServices[walkinActivePersonIdx] || []);
                                        const activeTotal = activeWalkinList.reduce((sum, s) => sum + (Number(s.price) || 0), 0);
                                        const activeDur = activeWalkinList.reduce((sum, s) => sum + (Number(s.durationMin) || 15), 0);
                                        const activeRateCards = shopServicesList.filter(s => s.active);

                                        return (
                                          <div className="space-y-2.5">
                                            <div className="flex items-center justify-between">
                                              <label className="block text-xs font-bold text-[#283B3D]">
                                                Services Selection <span className="text-slate-400 font-normal">(Select Multiple)</span>
                                              </label>
                                              {activeWalkinList.length > 0 && (
                                                <span className="text-[11px] font-bold text-[#176B65] bg-[#DCE9E3]/60 px-2 py-0.5 rounded-lg border border-[#176B65]/20">
                                                  {activeWalkinList.length} Selected{activeDur > 0 ? ` • ~${activeDur}m` : ''}{activeTotal > 0 ? ` • ₹${activeTotal}` : ''}
                                                </span>
                                              )}
                                            </div>

                                            {/* Optional Per-Person Dropdown Selector when Party Size > 1 */}
                                            {walkinGroupSize > 1 && (
                                              <div className="space-y-2.5">
                                                <div className="relative">
                                                  <select
                                                    value={walkinActivePersonIdx === 'ALL' ? 'ALL' : String(walkinActivePersonIdx)}
                                                    onChange={(e) => {
                                                      const val = e.target.value;
                                                      setWalkinActivePersonIdx(val === 'ALL' ? 'ALL' : parseInt(val, 10));
                                                    }}
                                                    className="w-full appearance-none bg-[#F3F1E9]/80 border border-[#DCE9E3] rounded-2xl px-4 py-2.5 pr-9 text-xs font-black text-[#176B65] focus:outline-none focus:border-[#176B65] cursor-pointer"
                                                  >
                                                    <option value="ALL">
                                                      All Members ({walkinSelectedServices.length} services)
                                                    </option>
                                                    {Array.from({ length: Math.min(Number(walkinGroupSize) || 1, 99) }, (_, pIdx) => {
                                                      const pCount = (walkinPersonServices[pIdx] || []).length;
                                                      const pName = walkinPersonDetails[pIdx]?.name?.trim();
                                                      return (
                                                        <option key={pIdx} value={String(pIdx)}>
                                                          {pName ? `Person ${pIdx + 1} (${pName})` : `Person ${pIdx + 1}`}{pCount > 0 ? ` • ${pCount} services` : ''}
                                                        </option>
                                                      );
                                                    })}
                                                  </select>
                                                  <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-[#176B65]">
                                                    <ChevronDown className="w-4 h-4" />
                                                  </div>
                                                </div>

                                                {/* Optional Name & Mobile for Selected Person */}
                                                {walkinActivePersonIdx !== 'ALL' && (
                                                  <div className="p-3 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                    <div>
                                                      <label className="block text-[10px] font-bold text-[#176B65] mb-1">
                                                        Person {walkinActivePersonIdx + 1} Name (Optional)
                                                      </label>
                                                      <input
                                                        type="text"
                                                        placeholder={`e.g. Guest ${walkinActivePersonIdx + 1}`}
                                                        value={walkinPersonDetails[walkinActivePersonIdx]?.name || ''}
                                                        onChange={(e) => {
                                                          const val = e.target.value;
                                                          setWalkinPersonDetails(prev => ({
                                                            ...prev,
                                                            [walkinActivePersonIdx]: { ...(prev[walkinActivePersonIdx] || {}), name: val }
                                                          }));
                                                        }}
                                                        className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                                      />
                                                    </div>
                                                    <div>
                                                      <label className="block text-[10px] font-bold text-[#176B65] mb-1">
                                                        Person {walkinActivePersonIdx + 1} Mobile (Optional)
                                                      </label>
                                                      <input
                                                        type="tel"
                                                        maxLength={10}
                                                        placeholder="10-digit mobile (optional)"
                                                        value={walkinPersonDetails[walkinActivePersonIdx]?.phone || ''}
                                                        onChange={(e) => {
                                                          const val = e.target.value.replace(/\D/g, '').slice(0, 10);
                                                          setWalkinPersonDetails(prev => ({
                                                            ...prev,
                                                            [walkinActivePersonIdx]: { ...(prev[walkinActivePersonIdx] || {}), phone: val }
                                                          }));
                                                        }}
                                                        className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                                      />
                                                    </div>
                                                  </div>
                                                )}
                                              </div>
                                            )}

                                            {/* Top 10 Rate Card Chips + View More Services Button */}
                                            {activeRateCards.length > 0 && (
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                {activeRateCards.slice(0, 10).map((srv) => {
                                                  const isSelected = activeWalkinList.some(item => item.name.toLowerCase() === srv.name.toLowerCase());
                                                  return (
                                                    <button
                                                      key={srv.id}
                                                      type="button"
                                                      onClick={() => handleToggleWalkinService(srv)}
                                                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1 active:scale-95 ${isSelected
                                                        ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                                        : 'bg-white hover:bg-slate-50 text-[#283B3D] border-[#DCE9E3] hover:border-[#176B65]'
                                                        }`}
                                                    >
                                                      <span>{isSelected ? '✓' : '+'}</span>
                                                      <span>{srv.name}</span>
                                                      {srv.price > 0 && (
                                                        <span className={`text-[10px] px-1 rounded ${isSelected ? 'bg-white/20 text-white' : 'bg-[#F3F1E9] text-[#176B65]'}`}>
                                                          ₹{srv.price}
                                                        </span>
                                                      )}
                                                    </button>
                                                  );
                                                })}
                                              </div>
                                            )}

                                            <button
                                              type="button"
                                              onClick={() => {
                                                setWalkinServiceSearch('');
                                                setWalkinServicePickerOpen(true);
                                              }}
                                              className="w-full py-2.5 px-4 rounded-xl bg-[#F3F1E9]/80 hover:bg-[#DCE9E3]/70 border border-[#DCE9E3] text-xs font-black text-[#176B65] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                                            >
                                              <span>
                                                {activeRateCards.length > 10
                                                  ? `View More Services (${activeRateCards.length - 10} more) & Custom`
                                                  : 'Search or Add Custom Service'}
                                              </span>
                                              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                                            </button>

                                            {/* Selected Services Pill Breakdown */}
                                            {activeWalkinList.length > 0 && (
                                              <div className="flex flex-wrap gap-1.5 p-2.5 bg-[#F3F1E9]/60 rounded-2xl border border-[#DCE9E3]">
                                                {activeWalkinList.map((item, idx) => (
                                                  <span
                                                    key={item.id || idx}
                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-[#DCE9E3] text-[11px] font-bold text-[#283B3D]"
                                                  >
                                                    <span>{item.name}{item.price > 0 ? ` (₹${item.price})` : ''}</span>
                                                    <button
                                                      type="button"
                                                      onClick={() => handleToggleWalkinService(item)}
                                                      className="text-slate-400 hover:text-rose-600 font-black cursor-pointer"
                                                      title="Remove service"
                                                    >
                                                      ✕
                                                    </button>
                                                  </span>
                                                ))}
                                              </div>
                                            )}

                                            {/* Optional Freeform Service Note (when not using Rate Card chips) */}
                                            {activeRateCards.length === 0 && activeWalkinList.length === 0 && (
                                              <input
                                                type="text"
                                                placeholder="Service Note (Optional, e.g. Haircut, Checkup)"
                                                value={walkinService}
                                                onChange={(e) => setWalkinService(e.target.value)}
                                                className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-4 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                              />
                                            )}
                                          </div>
                                        );
                                      })()}
                                    </div>

                                    <button
                                      type="submit"
                                      className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                                    >
                                      <Ticket className="w-4 h-4 text-[#F2A15A]" />
                                      <span>
                                        {walkinGroupSize > 1
                                          ? `Generate ${walkinGroupSize} Consecutive Tokens (1 to ${walkinGroupSize})`
                                          : `Generate Token & Add to Line`
                                        }
                                      </span>
                                    </button>
                                  </form>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* FULL-PAGE VIEW MORE SERVICES & CUSTOM SERVICE PICKER      */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {walkinServicePickerOpen && (() => {
                              const activeWalkinList = walkinActivePersonIdx === 'ALL'
                                ? walkinSelectedServices
                                : (walkinPersonServices[walkinActivePersonIdx] || []);
                              const activeRateCards = shopServicesList.filter(s => s.active);
                              const searchQ = walkinServiceSearch.trim().toLowerCase();
                              const filteredRateCards = activeRateCards.filter(s =>
                                !searchQ || String(s.name || '').toLowerCase().includes(searchQ)
                              );
                              const activeTotal = activeWalkinList.reduce((sum, s) => sum + (Number(s.price) || 0), 0);
                              const activeDur = activeWalkinList.reduce((sum, s) => sum + (Number(s.durationMin) || 15), 0);

                              return (
                                <motion.div
                                  initial={{ opacity: 0, y: 12 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: 12 }}
                                  className="fixed inset-0 z-[60] bg-[#FDFBF7] flex flex-col overflow-hidden"
                                >
                                  {/* Sticky Header */}
                                  <div className="bg-white/95 backdrop-blur-md border-b border-[#DCE9E3] px-4 sm:px-6 py-3 shrink-0">
                                    <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <button
                                          type="button"
                                          onClick={() => setWalkinServicePickerOpen(false)}
                                          className="px-3 py-1.5 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] font-bold text-xs flex items-center gap-1 cursor-pointer shrink-0"
                                        >
                                          <ArrowLeft className="w-4 h-4" />
                                          <span>Back</span>
                                        </button>
                                        <div className="min-w-0">
                                          <h3 className="font-black text-sm sm:text-base text-[#283B3D] truncate">
                                            Select Services
                                          </h3>
                                          {activeWalkinList.length > 0 && (
                                            <p className="text-[11px] font-bold text-[#176B65]">
                                              {activeWalkinList.length} Selected{activeDur > 0 ? ` • ~${activeDur}m` : ''}{activeTotal > 0 ? ` • ₹${activeTotal}` : ''}
                                            </p>
                                          )}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setWalkinServicePickerOpen(false)}
                                        className="px-4 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black cursor-pointer shrink-0"
                                      >
                                        Done
                                      </button>
                                    </div>
                                  </div>

                                  {/* Top Search + Full Services List + Custom Service */}
                                  <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                                    <div className="max-w-3xl mx-auto space-y-4">
                                      {/* Top Search Bar */}
                                      <div className="relative">
                                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                                        <input
                                          type="text"
                                          placeholder="Search services..."
                                          value={walkinServiceSearch}
                                          onChange={(e) => setWalkinServiceSearch(e.target.value)}
                                          className="w-full bg-white border border-[#DCE9E3] rounded-2xl pl-10 pr-9 py-3 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65] shadow-2xs"
                                        />
                                        {walkinServiceSearch && (
                                          <button
                                            type="button"
                                            onClick={() => setWalkinServiceSearch('')}
                                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                          >
                                            <X className="w-4 h-4" />
                                          </button>
                                        )}
                                      </div>

                                      {/* Services Grid */}
                                      {filteredRateCards.length > 0 ? (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                          {filteredRateCards.map((srv) => {
                                            const isSelected = activeWalkinList.some(item => item.name.toLowerCase() === srv.name.toLowerCase());
                                            const dur = srv.durationMin || srv.duration || 15;
                                            return (
                                              <button
                                                key={srv.id}
                                                type="button"
                                                onClick={() => handleToggleWalkinService(srv)}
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
                                      ) : (
                                        <div className="p-4 rounded-2xl bg-white border border-[#DCE9E3] text-center text-xs font-semibold text-slate-500">
                                          No matching service found. Add it as a custom service below.
                                        </div>
                                      )}

                                      {/* Custom Service with Name, Price & Time */}
                                      <div className="bg-white rounded-2xl p-4 border border-[#DCE9E3] space-y-3">
                                        <label className="block text-xs font-black text-[#283B3D]">
                                          Add Custom Service
                                        </label>
                                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                          <input
                                            type="text"
                                            placeholder="Service name (e.g. Hair Color)"
                                            value={walkinCustomServiceInput}
                                            onChange={(e) => setWalkinCustomServiceInput(e.target.value)}
                                            className="sm:col-span-6 bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl px-3 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                          <div className="sm:col-span-3 relative">
                                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₹</span>
                                            <input
                                              type="number"
                                              min={0}
                                              max={500000}
                                              placeholder="Price"
                                              value={walkinCustomServicePrice}
                                              onChange={(e) => setWalkinCustomServicePrice(e.target.value)}
                                              className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl pl-7 pr-2.5 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                            />
                                          </div>
                                          <div className="sm:col-span-3 relative">
                                            <input
                                              type="number"
                                              min={1}
                                              max={480}
                                              placeholder="Time (min)"
                                              value={walkinCustomServiceDuration}
                                              onChange={(e) => setWalkinCustomServiceDuration(e.target.value)}
                                              className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl px-3 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                            />
                                          </div>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={handleAddCustomWalkinService}
                                          disabled={!walkinCustomServiceInput.trim()}
                                          className="w-full py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black disabled:opacity-40 cursor-pointer"
                                        >
                                          + Add Custom Service
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                </motion.div>
                              );
                            })()}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 2: PRINTABLE COUNTER QR CODE STANDEE (BRD FR-605)   */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {qrModalOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 12 }}
                                className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                              >
                                {/* Sticky Full-Page Header */}
                                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                  <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div className="w-9 h-9 rounded-xl bg-[#176B65] text-white flex items-center justify-center shadow-xs shrink-0">
                                        <QrCode className="w-4 h-4" />
                                      </div>
                                      <h3 className="text-sm sm:text-lg font-black text-[#283B3D] truncate">Shop QR Code Generator</h3>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setQrModalOpen(false)}
                                      className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-500 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8">
                                  <div className="bg-white rounded-3xl shadow-xs border border-[#DCE9E3] overflow-hidden">
                                    {/* Body: 2 Columns */}
                                    <div className="grid grid-cols-1 md:grid-cols-12 p-5 sm:p-6 gap-6">

                                      {/* Left Column: Standee Controls & Options */}
                                      <div className="md:col-span-5 space-y-4">

                                        {/* Theme Selector */}
                                        <div className="space-y-1.5">
                                          <label className="text-xs font-bold text-[#283B3D] block">1. Color Theme:</label>
                                          <div className="grid grid-cols-3 gap-1.5">
                                            {[
                                              { id: 'EMERALD', label: 'Emerald Luxe', dot: 'bg-[#176B65]' },
                                              { id: 'MIDNIGHT', label: 'Midnight', dot: 'bg-[#283B3D]' },
                                              { id: 'MINIMAL', label: 'Ink-Saver (B&W)', dot: 'bg-slate-900' }
                                            ].map((thm) => (
                                              <button
                                                key={thm.id}
                                                type="button"
                                                onClick={() => setStandeeTheme(thm.id)}
                                                className={`p-2 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 cursor-pointer ${standeeTheme === thm.id
                                                  ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                                  : 'bg-white hover:bg-slate-50 text-[#283B3D] border-[#DCE9E3]'
                                                  }`}
                                              >
                                                <span className={`w-2.5 h-2.5 rounded-full ${thm.dot} border border-white`} />
                                                <span>{thm.label}</span>
                                              </button>
                                            ))}
                                          </div>
                                        </div>

                                        {/* Custom English Tagline */}
                                        <div className="space-y-1">
                                          <label className="text-xs font-bold text-[#283B3D] block">2. Customer Notice Headline:</label>
                                          <input
                                            type="text"
                                            value={standeeTagline}
                                            onChange={(e) => setStandeeTagline(e.target.value)}
                                            placeholder="Skip the waiting line. Scan QR & relax..."
                                            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>

                                        {/* Toggle Options */}
                                        <div className="space-y-2.5 p-3.5 rounded-2xl bg-[#F3F1E9]/60 border border-[#DCE9E3]">
                                          <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-[#283B3D]">Show Timings & Weekly Off</span>
                                            <input
                                              type="checkbox"
                                              checked={showStandeeHours}
                                              onChange={(e) => setShowStandeeHours(e.target.checked)}
                                              className="w-4 h-4 accent-[#176B65] cursor-pointer"
                                            />
                                          </div>

                                          <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-[#283B3D]">Show Free Wi-Fi Details</span>
                                            <input
                                              type="checkbox"
                                              checked={showStandeeWifi}
                                              onChange={(e) => setShowStandeeWifi(e.target.checked)}
                                              className="w-4 h-4 accent-[#176B65] cursor-pointer"
                                            />
                                          </div>

                                          {showStandeeWifi && (
                                            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#DCE9E3]">
                                              <div>
                                                <label className="text-[10px] font-bold text-slate-500">Wi-Fi Name (SSID):</label>
                                                <input
                                                  type="text"
                                                  value={standeeWifiName}
                                                  onChange={(e) => setStandeeWifiName(e.target.value)}
                                                  placeholder="e.g. RoyalGuest"
                                                  className="w-full bg-white border border-[#DCE9E3] rounded-lg px-2 py-1 text-xs font-semibold text-[#283B3D] focus:outline-none"
                                                />
                                              </div>
                                              <div>
                                                <label className="text-[10px] font-bold text-slate-500">Password:</label>
                                                <input
                                                  type="text"
                                                  value={standeeWifiPass}
                                                  onChange={(e) => setStandeeWifiPass(e.target.value)}
                                                  placeholder="e.g. royal1234"
                                                  className="w-full bg-white border border-[#DCE9E3] rounded-lg px-2 py-1 text-xs font-semibold text-[#283B3D] focus:outline-none"
                                                />
                                              </div>
                                            </div>
                                          )}
                                        </div>

                                        {/* Action Buttons */}
                                        <div className="pt-2 space-y-2">
                                          <button
                                            type="button"
                                            onClick={handlePrintStandee}
                                            className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                                          >
                                            <Printer className="w-4 h-4 text-[#F2A15A]" />
                                            <span>Print Standee Now</span>
                                          </button>

                                          <div className="grid grid-cols-2 gap-2">
                                            <button
                                              type="button"
                                              onClick={handleDownloadQrPng}
                                              disabled={isDownloadingStandee}
                                              className="py-2.5 rounded-xl bg-white border border-[#DCE9E3] hover:bg-[#DCE9E3]/30 text-xs font-bold text-[#283B3D] transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
                                            >
                                              <Download className={`w-3.5 h-3.5 text-[#176B65] ${isDownloadingStandee ? 'animate-bounce' : ''}`} />
                                              <span>{isDownloadingStandee ? 'Generating...' : 'Download Poster'}</span>
                                            </button>

                                            <button
                                              type="button"
                                              onClick={handleCopyBookingLink}
                                              className="py-2.5 rounded-xl bg-white border border-[#DCE9E3] hover:bg-[#DCE9E3]/30 text-xs font-bold text-[#283B3D] transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                                            >
                                              {standeeCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-[#176B65]" />}
                                              <span>{standeeCopied ? 'Copied!' : 'Copy Link'}</span>
                                            </button>
                                          </div>

                                          <p className="text-[10px] text-slate-400 font-semibold text-center pt-1">
                                            💡 Tip: Select &ldquo;Save as PDF&rdquo; in the print dialog to download a high-res PDF poster for laminating!
                                          </p>
                                        </div>
                                      </div>

                                      {/* Right Column: Live Printable Standee Card */}
                                      <div className="md:col-span-7 flex flex-col items-center justify-center bg-slate-100/70 p-4 sm:p-6 rounded-3xl border border-[#DCE9E3]">

                                        {/* Standee Container (Targeted by @media print) */}
                                        <div
                                          id="printable-standee-card"
                                          className={`w-full max-w-sm rounded-3xl p-6 sm:p-7 shadow-xl border-2 transition-all flex flex-col justify-between text-center relative overflow-hidden bg-white ${standeeTheme === 'MIDNIGHT'
                                            ? 'border-[#283B3D]'
                                            : standeeTheme === 'MINIMAL'
                                              ? 'border-slate-800'
                                              : 'border-[#176B65]'
                                            }`}
                                        >
                                          {/* Top Standee Header Strip */}
                                          <div className="space-y-2">
                                            <div className="flex items-center justify-center gap-2">
                                              <OfficialBrandLogo height={32} animate={false} />
                                            </div>

                                            <div className="space-y-0.5">
                                              <span className={`text-[9px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full inline-block ${standeeTheme === 'MIDNIGHT'
                                                ? 'bg-[#283B3D] text-white'
                                                : standeeTheme === 'MINIMAL'
                                                  ? 'bg-slate-900 text-white'
                                                  : 'bg-[#176B65] text-white'
                                                }`}>
                                                Official Digital Queue Partner
                                              </span>
                                              <h2 className="text-xl font-black text-[#283B3D] tracking-tight line-clamp-1 pt-1">
                                                {activeShop?.name || 'Partner Store'}
                                              </h2>
                                              <p className="text-[11px] text-[#283B3D]/70 font-bold line-clamp-1">
                                                {activeShop?.categoryName || 'Service Counter'} • {activeShop?.address || 'Address not set'}
                                              </p>
                                            </div>
                                          </div>

                                          {/* QR Code Center Frame */}
                                          <div className="my-4 py-2">
                                            <div className={`p-4 rounded-3xl mx-auto shadow-md border-2 inline-block bg-white ${standeeTheme === 'MIDNIGHT'
                                              ? 'border-[#283B3D]'
                                              : standeeTheme === 'MINIMAL'
                                                ? 'border-slate-800'
                                                : 'border-[#176B65]'
                                              }`}>
                                              {standeeQrUrl ? (
                                                <img
                                                  src={standeeQrUrl}
                                                  alt="Scan to join queue"
                                                  className="w-48 h-48 mx-auto object-contain block"
                                                />
                                              ) : (
                                                <div className="w-48 h-48 flex items-center justify-center text-slate-400">
                                                  <QrCode className="w-32 h-32 animate-pulse" />
                                                </div>
                                              )}
                                              <div className="text-[10px] font-black uppercase tracking-wider text-[#176B65] mt-1 pt-1 border-t border-[#DCE9E3]">
                                                ⚡ SCAN TO TAKE PASS
                                              </div>
                                            </div>

                                            {/* Compatible Scanner Apps */}
                                            <p className="text-[10px] font-bold text-slate-500 mt-2">
                                              Scan with Phone Camera, Paytm, PhonePe, GPay or WhatsApp
                                            </p>
                                          </div>

                                          {/* Catchy English Headline & Notice */}
                                          <div className="space-y-1 bg-[#F3F1E9]/80 p-3 rounded-2xl border border-[#DCE9E3]">
                                            <h4 className="text-xs font-black text-[#176B65] uppercase tracking-wide">
                                              Don&apos;t Wait in Line, Take Your Digital Token!
                                            </h4>
                                            <p className="text-[11px] text-[#283B3D] font-semibold leading-snug">
                                              {standeeTagline || 'Skip the waiting line. Scan QR & relax until your turn is called!'}
                                            </p>
                                          </div>

                                          {/* 3 Simple Visual Steps */}
                                          <div className="grid grid-cols-3 gap-1.5 text-center text-[10px] font-bold pt-3">
                                            <div className="p-2 rounded-xl bg-white border border-[#DCE9E3] shadow-2xs">
                                              <div className="text-sm mb-0.5">📸</div>
                                              <div className="font-black text-[#283B3D]">1. Scan QR</div>
                                              <div className="text-[9px] text-slate-500">Camera / UPI</div>
                                            </div>
                                            <div className="p-2 rounded-xl bg-white border border-[#DCE9E3] shadow-2xs">
                                              <div className="text-sm mb-0.5">🎫</div>
                                              <div className="font-black text-[#283B3D]">2. Get Token</div>
                                              <div className="text-[9px] text-slate-500">On your phone</div>
                                            </div>
                                            <div className="p-2 rounded-xl bg-white border border-[#DCE9E3] shadow-2xs">
                                              <div className="text-sm mb-0.5">🔔</div>
                                              <div className="font-black text-[#283B3D]">3. Relax</div>
                                              <div className="text-[9px] text-slate-500">Walk up on turn</div>
                                            </div>
                                          </div>

                                          {/* Footer Info Strip */}
                                          <div className="mt-4 pt-3 border-t border-[#DCE9E3] space-y-1 text-[10px] text-slate-600">
                                            {showStandeeHours && (
                                              <div className="flex items-center justify-between font-bold text-[#283B3D]">
                                                <span>⏰ Open: {activeShop?.openTime || '09:30 AM'} - {activeShop?.closeTime || '08:30 PM'}</span>
                                                <span>Off: {activeShop?.weeklyOff || 'None'}</span>
                                              </div>
                                            )}

                                            {showStandeeWifi && (standeeWifiName || standeeWifiPass) && (
                                              <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 font-bold text-[9px] flex items-center justify-between">
                                                <span>📶 Free Wi-Fi: {standeeWifiName || 'ShopGuest'}</span>
                                                <span>Password: {standeeWifiPass || '12345678'}</span>
                                              </div>
                                            )}

                                            <div className="text-[9px] text-slate-400 font-semibold pt-1">
                                              Powered by <strong>SkipQ</strong> • Hyperlocal Queue Network
                                            </div>
                                          </div>

                                        </div>
                                      </div>

                                    </div>
                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* Global Print Media Style for Crisp Vector Standee Output */}
                          <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          html, body {
            height: 100vh !important;
            max-height: 100vh !important;
            overflow: hidden !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          body * {
            visibility: hidden !important;
          }
          #printable-standee-card, #printable-standee-card * {
            visibility: visible !important;
          }
          #printable-standee-card {
            position: fixed !important;
            left: 50% !important;
            top: 50% !important;
            transform: translate(-50%, -50%) !important;
            width: 160mm !important;
            max-width: 90% !important;
            max-height: 94vh !important;
            box-shadow: none !important;
            border: 3px solid #176B65 !important;
            margin: 0 auto !important;
            padding: 24px !important;
            background: white !important;
            z-index: 9999999 !important;
            page-break-inside: avoid !important;
            page-break-after: avoid !important;
            page-break-before: avoid !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

                          {/* ========================================================= */}
                          {/* FULL-PAGE CASHIER BILLING DESK (5 PER PAGE PAGINATED)     */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {billingDeskModalOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 12 }}
                                className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                              >
                                {/* Sticky Full-Page Header */}
                                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                  <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setBillingDeskModalOpen(false)}
                                      className="px-3 py-1.5 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3]/70 text-[#283B3D] font-bold text-xs flex items-center gap-1 transition-colors cursor-pointer shrink-0 border border-[#DCE9E3]"
                                    >
                                      <ArrowLeft className="w-3.5 h-3.5" />
                                      <span>Back</span>
                                    </button>

                                    <h3 className="text-sm sm:text-base font-black text-[#283B3D] truncate">
                                      Cashier Billing
                                    </h3>

                                    {readyForBillingList.length > 0 ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (selectedBillingTokens.length === readyForBillingList.length) {
                                            setSelectedBillingTokens([]);
                                          } else {
                                            setSelectedBillingTokens([...readyForBillingList]);
                                          }
                                        }}
                                        className="px-3 py-1.5 rounded-xl bg-[#DCE9E3]/70 hover:bg-[#DCE9E3] text-xs font-black text-[#176B65] transition-colors cursor-pointer shrink-0"
                                      >
                                        {selectedBillingTokens.length === readyForBillingList.length ? 'Clear' : `Select All (${readyForBillingList.length})`}
                                      </button>
                                    ) : (
                                      <div className="w-16" />
                                    )}
                                  </div>
                                </div>

                                <div className="max-w-4xl mx-auto p-4 sm:p-6 lg:p-8 space-y-4">

                                  {/* Multi-Customer Batch Billing Bar */}
                                  {selectedBillingTokens.length > 0 && (() => {
                                    const autoSum = selectedBillingTokens.reduce((sum, t) => {
                                      const parsed = parseCustomerAndServices(t.customerName, t.service);
                                      const cost = parsed.totalCost ? Number(parsed.totalCost.replace(/[^0-9]/g, '')) : 0;
                                      return sum + (cost || 0);
                                    }, 0);

                                    return (
                                      <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 flex items-center justify-between gap-3 shadow-xs flex-wrap animate-fadeIn">
                                        <div className="flex items-center gap-2.5">
                                          <div className="w-8 h-8 rounded-xl bg-[#176B65] text-white flex items-center justify-center font-black shrink-0">
                                            ✓
                                          </div>
                                          <div>
                                            <p className="text-xs font-black text-[#283B3D]">
                                              {selectedBillingTokens.length} Customers Selected for Joint / Group Billing
                                            </p>
                                            <p className="text-[11px] text-slate-600 font-medium truncate max-w-xs sm:max-w-md">
                                              {selectedBillingTokens.map(t => formatTokenNum(t.tokenNumber)).join(', ')}
                                              {autoSum > 0 ? ` • Est. Total: ₹${autoSum}` : ''}
                                            </p>
                                          </div>
                                        </div>

                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() => setSelectedBillingTokens([])}
                                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-[#DCE9E3] text-[11px] font-bold text-slate-600 cursor-pointer"
                                          >
                                            Clear
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setBatchCustomAmount(autoSum > 0 ? String(autoSum) : '');
                                              setBatchPaymentMode('CASH');
                                              setBatchBillingModalOpen(true);
                                            }}
                                            className="px-4 py-2 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white font-black text-xs flex items-center gap-1.5 shadow-sm cursor-pointer transition-all active:scale-95"
                                          >
                                            <Receipt className="w-4 h-4" />
                                            <span>Bill {selectedBillingTokens.length} Customers Together {autoSum > 0 ? `(₹${autoSum})` : ''} ➔</span>
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {/* Customers / Groups List */}
                                  <div className="space-y-3">
                                    {readyForBillingList.length === 0 ? (
                                      <div className="bg-white rounded-3xl border border-[#DCE9E3] text-center py-14 px-6 space-y-2 shadow-xs">
                                        <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                                        <p className="font-black text-base text-[#283B3D]">All Bills Cleared!</p>
                                        <p className="text-xs text-slate-500 font-medium">No pending billing for completed customers.</p>
                                      </div>
                                    ) : (
                                      (() => {
                                        const groupedList = groupReadyForBillingList(readyForBillingList);
                                        const pageSize = 5;
                                        const totalPages = Math.ceil(groupedList.length / pageSize) || 1;
                                        const safePage = Math.min(Math.max(1, billingPage), totalPages);
                                        const pagedGroups = groupedList.slice((safePage - 1) * pageSize, safePage * pageSize);

                                        return pagedGroups.map((g, idx) => {
                                          const rb = g.primaryToken;
                                          const parsed = parseCustomerAndServices(rb.customerName, rb.service);
                                          const tNum = formatTokenNum(rb.tokenNumber);
                                          const chairName = rb.stationCompletedFrom || rb.assignedStation?.name || rb.assignedStation || 'Chair';
                                          const isSelected = g.members.every(m => selectedBillingTokens.some(t => isTokenMatch(t, m)));

                                          return (
                                            <div
                                              key={g.key || idx}
                                              className={`p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 transition-all shadow-xs ${isSelected
                                                ? 'bg-[#DCE9E3]/40 border-[#176B65] ring-1 ring-[#176B65]/30'
                                                : 'bg-white hover:border-[#176B65]/50 border-[#DCE9E3]'
                                                }`}
                                            >
                                              <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
                                                {/* Checkbox for Multi-Select Batch Billing */}
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setSelectedBillingTokens(prev => {
                                                      if (isSelected) {
                                                        return prev.filter(t => !g.members.some(m => isTokenMatch(m, t)));
                                                      }
                                                      const next = [...prev];
                                                      g.members.forEach(m => {
                                                        if (!next.some(t => isTokenMatch(t, m))) next.push(m);
                                                      });
                                                      return next;
                                                    });
                                                  }}
                                                  className={`w-6 h-6 mt-0.5 sm:mt-0 rounded-lg flex items-center justify-center font-bold text-xs transition-all cursor-pointer shrink-0 ${isSelected
                                                    ? 'bg-[#176B65] text-white'
                                                    : 'bg-[#F8FAF9] border border-[#DCE9E3] text-transparent hover:border-[#176B65]'
                                                    }`}
                                                  title={isSelected ? 'Unselect' : 'Select for joint/batch billing'}
                                                >
                                                  ✓
                                                </button>

                                                <div className="w-12 h-12 rounded-2xl bg-[#176B65]/10 border border-[#176B65]/20 flex flex-col items-center justify-center shrink-0 text-center">
                                                  <span className="text-sm font-black text-[#176B65] whitespace-nowrap">
                                                    {tNum}
                                                  </span>
                                                  {g.members.length > 1 && (
                                                    <span className="text-[9px] font-black text-[#176B65]/80 leading-none">
                                                      +{g.members.length - 1}
                                                    </span>
                                                  )}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                  <div className="flex items-center gap-2 flex-wrap">
                                                    <p className="font-black text-sm text-[#283B3D] truncate max-w-full">{g.baseName}</p>
                                                    {g.status.isGroup && (
                                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 shrink-0 border border-amber-200">
                                                        Group {g.status.readyMembers.length}/{g.status.totalGroupCount}
                                                      </span>
                                                    )}
                                                  </div>
                                                  <p className="text-xs text-slate-500 font-medium truncate mt-0.5">
                                                    {g.status.isGroup
                                                      ? `Tokens: ${g.tokenLabels}${g.totalEstAmount > 0 ? ` • ₹${g.totalEstAmount}` : ''}`
                                                      : `${parsed.servicesString || 'General Service'}${g.totalEstAmount > 0 ? ` • ₹${g.totalEstAmount}` : ''}`}
                                                  </p>
                                                </div>
                                              </div>

                                              <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setBillingDeskModalOpen(false);
                                                    setServingToken(rb);
                                                    handleOpenBillingModal(rb);
                                                  }}
                                                  className="w-full sm:w-auto justify-center px-5 py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white font-black text-xs flex items-center gap-1.5 shadow-sm cursor-pointer transition-all active:scale-95"
                                                >
                                                  <Receipt className="w-3.5 h-3.5 text-[#DCE9E3]" />
                                                  <span>
                                                    {g.status.canFullGroupBill
                                                      ? `Collect Bill${g.totalEstAmount > 0 ? ` ₹${g.totalEstAmount}` : ''}`
                                                      : `Collect Bill${g.totalEstAmount > 0 ? ` ₹${g.totalEstAmount}` : ''}`}
                                                  </span>
                                                </button>
                                              </div>
                                            </div>
                                          );
                                        });
                                      })()
                                    )}
                                  </div>

                                  {/* Pagination Controls (5 per page) */}
                                  {readyForBillingList.length > 0 && (() => {
                                    const groupedCount = groupReadyForBillingList(readyForBillingList).length;
                                    const pageSize = 5;
                                    const totalPages = Math.ceil(groupedCount / pageSize) || 1;
                                    const safePage = Math.min(Math.max(1, billingPage), totalPages);

                                    return totalPages > 1 ? (
                                      <div className="pt-4 border-t border-[#DCE9E3] flex items-center justify-end gap-2 shrink-0 flex-wrap">

                                        <div className="flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            disabled={safePage <= 1}
                                            onClick={() => setBillingPage(p => Math.max(1, p - 1))}
                                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#283B3D] transition-all cursor-pointer"
                                          >
                                            ◀ Prev
                                          </button>

                                          {Array.from({ length: totalPages }).map((_, i) => (
                                            <button
                                              key={i}
                                              type="button"
                                              onClick={() => setBillingPage(i + 1)}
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
                                            onClick={() => setBillingPage(p => Math.min(totalPages, p + 1))}
                                            className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#283B3D] transition-all cursor-pointer"
                                          >
                                            Next ▶
                                          </button>
                                        </div>
                                      </div>
                                    ) : null;
                                  })()}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 2.9: MULTI-CUSTOMER BATCH BILLING MODAL (COMBINED SETTLE) */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {batchBillingModalOpen && selectedBillingTokens.length > 0 && (() => {
                              const autoSum = selectedBillingTokens.reduce((sum, t) => {
                                const parsed = parseCustomerAndServices(t.customerName, t.service);
                                const cost = parsed.totalCost ? Number(parsed.totalCost.replace(/[^0-9]/g, '')) : 0;
                                return sum + (cost || 0);
                              }, 0);
                              const currentTotal = batchCustomAmount !== '' && !isNaN(Number(batchCustomAmount))
                                ? Number(batchCustomAmount)
                                : autoSum;

                              return (
                                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
                                  <motion.div
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    onClick={() => setBatchBillingModalOpen(false)}
                                    className="fixed inset-0"
                                  />

                                  <motion.div
                                    initial={{ scale: 0.95, opacity: 0, y: 15 }}
                                    animate={{ scale: 1, opacity: 1, y: 0 }}
                                    exit={{ scale: 0.95, opacity: 0, y: 15 }}
                                    className="relative w-full max-w-lg bg-white rounded-3xl p-6 sm:p-7 shadow-2xl border border-emerald-500/30 space-y-5 z-10 max-h-[92vh] overflow-y-auto"
                                  >
                                    {/* Header */}
                                    <div className="flex items-center justify-between border-b border-[#DCE9E3] pb-3">
                                      <div className="flex items-center gap-2.5">
                                        <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center font-black shadow-xs">
                                          <Receipt className="w-5 h-5 text-amber-600" />
                                        </div>
                                        <div>
                                          <span className="inline-block text-[10px] font-black uppercase tracking-wider text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full border border-amber-300">
                                            Multi-Customer Batch Settlement
                                          </span>
                                          <h3 className="font-black text-base text-[#283B3D] mt-0.5">
                                            Bill {selectedBillingTokens.length} Customers Together
                                          </h3>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setBatchBillingModalOpen(false)}
                                        className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer transition-colors"
                                      >
                                        <X className="w-4 h-4" />
                                      </button>
                                    </div>

                                    {/* Selected Customers Chips List */}
                                    <div className="space-y-2">
                                      <label className="text-xs font-black text-[#283B3D] block">
                                        Selected Customers ({selectedBillingTokens.length}):
                                      </label>
                                      <div className="max-h-36 overflow-y-auto space-y-1.5 p-2 rounded-2xl bg-[#F3F1E9]/60 border border-[#DCE9E3]">
                                        {selectedBillingTokens.map((t, idx) => {
                                          const parsed = parseCustomerAndServices(t.customerName, t.service);
                                          return (
                                            <div key={t.id || t.tokenNumber || idx} className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-white shadow-2xs">
                                              <div className="flex items-center gap-2 min-w-0">
                                                <span className="font-token font-bold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded text-[11px]">
                                                  {formatTokenNum(t.tokenNumber)}
                                                </span>
                                                <span className="font-bold text-[#283B3D] truncate">{parsed.cleanName}</span>
                                                <span className="text-[10px] text-slate-400 truncate">({parsed.servicesString})</span>
                                              </div>
                                              {parsed.totalCost && (
                                                <span className="font-bold text-emerald-700 text-xs shrink-0">{parsed.totalCost}</span>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>

                                    {/* Total Combined Amount */}
                                    <div className="space-y-1.5">
                                      <div className="flex items-center justify-between">
                                        <label className="text-xs font-black text-[#283B3D]">
                                          Total Combined Bill Amount (₹)
                                        </label>
                                        {autoSum > 0 && (
                                          <span className="text-[11px] font-bold text-emerald-700">
                                            Calculated Sum: ₹{autoSum}
                                          </span>
                                        )}
                                      </div>
                                      <div className="relative">
                                        <span className="absolute inset-y-0 left-0 pl-4 flex items-center text-slate-400 font-bold text-sm">
                                          ₹
                                        </span>
                                        <input
                                          type="number"
                                          min="0"
                                          value={batchCustomAmount !== '' ? batchCustomAmount : (autoSum > 0 ? String(autoSum) : '')}
                                          onChange={(e) => setBatchCustomAmount(e.target.value)}
                                          placeholder={autoSum > 0 ? String(autoSum) : "Enter total amount for all customers"}
                                          className="w-full pl-8 pr-4 py-3 rounded-2xl border-2 border-[#DCE9E3] focus:border-[#176B65] focus:outline-none font-black text-lg text-[#283B3D] bg-white transition-all shadow-xs"
                                        />
                                      </div>
                                    </div>

                                    {/* Payment Mode Selector */}
                                    <div className="space-y-1.5">
                                      <label className="text-xs font-black text-[#283B3D] block">Payment Mode</label>
                                      <div className="grid grid-cols-3 gap-2">
                                        {[
                                          { mode: 'CASH', label: '💵 Cash', activeClass: 'bg-emerald-600 text-white' },
                                          { mode: 'UPI', label: '📱 Online / UPI', activeClass: 'bg-sky-600 text-white' },
                                          { mode: 'PENDING', label: '📒 Khata / Due', activeClass: 'bg-amber-600 text-white' }
                                        ].map(p => (
                                          <button
                                            key={p.mode}
                                            type="button"
                                            onClick={() => setBatchPaymentMode(p.mode)}
                                            className={`py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${batchPaymentMode === p.mode
                                              ? `${p.activeClass} shadow-md`
                                              : 'bg-[#F3F1E9] text-[#283B3D] hover:bg-slate-200'
                                              }`}
                                          >
                                            {p.label}
                                          </button>
                                        ))}
                                      </div>
                                    </div>

                                    {/* Action Buttons */}
                                    <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
                                      <button
                                        type="button"
                                        onClick={() => setBatchBillingModalOpen(false)}
                                        className="sm:w-1/3 py-3 rounded-2xl border border-[#DCE9E3] hover:bg-slate-50 text-[#283B3D] font-bold text-xs cursor-pointer transition-colors text-center"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={handleFinalizeBatchService}
                                        className="sm:w-2/3 py-3 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-black text-sm shadow-lg shadow-[#176B65]/30 flex items-center justify-center gap-2 cursor-pointer active:scale-98 transition-all"
                                      >
                                        <Receipt className="w-4 h-4 text-amber-300" />
                                        <span>Confirm & Settle All {selectedBillingTokens.length} Bills (₹{currentTotal})</span>
                                      </button>
                                    </div>
                                  </motion.div>
                                </div>
                              );
                            })()}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 3: SERVICE BILLING / HISAAB (OPTIONAL ON SERVICE DONE)*/}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {billingModalOpen && (activeBillingCustomer || (billingStationId ? stationsList.find(s => s.id === billingStationId)?.currentToken : servingToken)) && (() => {
                              const activeBillingToken = activeBillingCustomer || (billingStationId ? stationsList.find(s => s.id === billingStationId)?.currentToken : servingToken);

                              const groupStatus = getGroupBillingStatus(activeBillingToken, billingStationId);
                              const isGroupBooking = groupStatus.isGroup;
                              const totalGroupCount = groupStatus.totalGroupCount;
                              const partialSelectedCount = groupStatus.readyMembers.length > 1
                                ? groupStatus.readyMembers.filter(m => selectedPartialMemberIds.includes(getTokenUid(m))).length
                                : Math.min(totalGroupCount, Math.max(1, customBillCount));

                              return (
                                <motion.div
                                  initial={{ opacity: 0, y: 12 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: 12 }}
                                  className="fixed inset-0 z-50 bg-[#F3F1E9] overflow-y-auto no-scrollbar"
                                >
                                  {/* Full-Page Sticky Top Bar */}
                                  <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3] shadow-2xs">
                                    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setBillingModalOpen(false);
                                          setActiveBillingCustomer(null);
                                        }}
                                        className="px-3.5 py-2 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                                      >
                                        <span>← Back</span>
                                      </button>
                                    </div>
                                  </div>

                                  {/* Full-Page 2-Column Billing Workspace */}
                                  <form
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      handleFinalizeService({ skipBilling: false });
                                    }}
                                    className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8"
                                  >
                                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                                      {/* LEFT COLUMN: Customer, Group Mode & Services */}
                                      <div className="lg:col-span-7 space-y-4 bg-white rounded-3xl p-5 sm:p-6 border border-[#DCE9E3] shadow-sm">

                                        {/* Customer Pass Summary Banner */}
                                        {(() => {
                                          const cleanCustName = getCleanGroupBaseName(activeBillingToken.customerName);
                                          const tokenDisplay = formatTokenNum(activeBillingToken.tokenNumber);
                                          const billingCountNow = billingScope === 'GROUP'
                                            ? totalGroupCount
                                            : billingScope === 'PARTIAL'
                                              ? partialSelectedCount
                                              : 1;
                                          const countBadge = isGroupBooking ? `${billingCountNow}/${totalGroupCount}` : '1/1';
                                          return (
                                            <div className="p-3.5 sm:p-4 rounded-2xl bg-[#F3F1E9]/80 border border-[#DCE9E3] flex items-center justify-between gap-3 flex-wrap">
                                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                                <div className="min-w-[3rem] px-2 h-11 sm:h-12 rounded-xl bg-[#283B3D] text-[#F3F1E9] flex flex-col items-center justify-center font-token font-bold text-xs shadow-xs shrink-0">
                                                  <span className="text-[8px] text-[#F2A15A] uppercase tracking-wider leading-none">Pass</span>
                                                  <span className="whitespace-nowrap mt-0.5">{tokenDisplay}</span>
                                                </div>
                                                <div className="min-w-0">
                                                  <span className="font-black text-sm text-[#283B3D] block truncate">
                                                    {cleanCustName} {isGroupBooking ? `(${countBadge})` : ''}
                                                  </span>
                                                  <span className="text-xs text-slate-500 font-medium block truncate">
                                                    {activeBillingToken.customerPhone && activeBillingToken.customerPhone !== 'Offline'
                                                      ? `+91 ${activeBillingToken.customerPhone}`
                                                      : 'Walk-in Guest'} • {isGroupBooking ? `Party of ${totalGroupCount}` : 'Single'}
                                                  </span>
                                                </div>
                                              </div>

                                              <span className="text-[11px] font-bold text-[#176B65] bg-[#DCE9E3] px-2.5 py-1 rounded-xl shrink-0">
                                                Billing {countBadge}
                                              </span>
                                            </div>
                                          );
                                        })()}

                                        {/* Group Billing & Checkout Mode Selector (When >1 Person) */}
                                        {isGroupBooking && (
                                          <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-200/90 space-y-2.5">
                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                              <span className="text-xs font-black text-amber-900 flex items-center gap-1.5">
                                                <Users className="w-4 h-4 text-amber-700" />
                                                <span>Group Booking ({totalGroupCount} Persons)</span>
                                              </span>
                                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${groupStatus.hasPendingMembers
                                                ? 'text-orange-900 bg-orange-200/70'
                                                : 'text-emerald-900 bg-emerald-200/70'
                                                }`}>
                                                {groupStatus.hasPendingMembers
                                                  ? `⏳ ${groupStatus.readyMembers.length}/${totalGroupCount} Ready • ${groupStatus.inProgressCount} In Service`
                                                  : `✓ All ${totalGroupCount} Ready`}
                                              </span>
                                            </div>

                                            {/* Mobile: Custom Responsive Dropdown for Billing Scope (Never overflows) */}
                                            <div className="sm:hidden relative w-full">
                                              <button
                                                type="button"
                                                onClick={() => setBillingScopeDropdownOpen(prev => !prev)}
                                                className="w-full bg-white border border-amber-300 rounded-xl px-3.5 py-2.5 text-xs font-black text-[#176B65] focus:outline-none focus:border-[#176B65] cursor-pointer shadow-2xs flex items-center justify-between gap-2 text-left"
                                              >
                                                <span className="truncate">
                                                  {billingScope === 'SINGLE'
                                                    ? `👤 Single Member (1/${totalGroupCount})`
                                                    : billingScope === 'PARTIAL'
                                                      ? `🧩 Partial Group (${groupStatus.readyMembers.length > 1 ? `${partialSelectedCount}/${groupStatus.readyMembers.length} ready` : `${customBillCount}/${totalGroupCount}`})`
                                                      : `👥 Full Group (${totalGroupCount})`}
                                                </span>
                                                <ChevronDown className={`w-4 h-4 text-[#176B65] shrink-0 transition-transform ${billingScopeDropdownOpen ? 'rotate-180' : ''}`} />
                                              </button>

                                              {billingScopeDropdownOpen && (
                                                <div className="mt-1.5 w-full bg-white rounded-xl border border-amber-300 shadow-lg overflow-hidden divide-y divide-amber-100">
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setBillingScope('SINGLE');
                                                      setBillingScopeDropdownOpen(false);
                                                      applyScopeToBillFields('SINGLE', activeBillingToken, groupStatus.readyMembers, selectedPartialMemberIds);
                                                    }}
                                                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 text-xs font-bold cursor-pointer transition-colors ${billingScope === 'SINGLE' ? 'bg-emerald-50 text-[#176B65]' : 'text-[#283B3D] hover:bg-amber-50/50'
                                                      }`}
                                                  >
                                                    <span className="truncate">👤 Single Member (1/{totalGroupCount})</span>
                                                    {billingScope === 'SINGLE' && <span className="text-[10px] font-black text-[#176B65] shrink-0">✓</span>}
                                                  </button>

                                                  {(groupStatus.readyMembers.length > 1 || groupStatus.isMergedGroupToken) && (
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        setBillingScope('PARTIAL');
                                                        setBillingScopeDropdownOpen(false);
                                                        applyScopeToBillFields('PARTIAL', activeBillingToken, groupStatus.readyMembers, selectedPartialMemberIds);
                                                      }}
                                                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 text-xs font-bold cursor-pointer transition-colors ${billingScope === 'PARTIAL' ? 'bg-emerald-50 text-[#176B65]' : 'text-[#283B3D] hover:bg-amber-50/50'
                                                        }`}
                                                    >
                                                      <span className="truncate">
                                                        🧩 Partial Group ({groupStatus.readyMembers.length > 1 ? `${partialSelectedCount}/${groupStatus.readyMembers.length} ready` : `${customBillCount}/${totalGroupCount}`})
                                                      </span>
                                                      {billingScope === 'PARTIAL' && <span className="text-[10px] font-black text-[#176B65] shrink-0">✓</span>}
                                                    </button>
                                                  )}

                                                  <button
                                                    type="button"
                                                    disabled={!groupStatus.canFullGroupBill}
                                                    onClick={() => {
                                                      if (!groupStatus.canFullGroupBill) return;
                                                      setBillingScope('GROUP');
                                                      setBillingScopeDropdownOpen(false);
                                                      applyScopeToBillFields('GROUP', activeBillingToken, groupStatus.readyMembers, selectedPartialMemberIds);
                                                    }}
                                                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 text-xs font-bold transition-colors ${!groupStatus.canFullGroupBill
                                                      ? 'bg-slate-50 text-slate-400 cursor-not-allowed'
                                                      : billingScope === 'GROUP'
                                                        ? 'bg-emerald-50 text-[#176B65] cursor-pointer'
                                                        : 'text-[#283B3D] hover:bg-amber-50/50 cursor-pointer'
                                                      }`}
                                                  >
                                                    <span className="truncate">
                                                      {groupStatus.canFullGroupBill
                                                        ? `👥 Full Group (${totalGroupCount}) — All Ready`
                                                        : `🔒 Full Group (${totalGroupCount}) — ${groupStatus.inProgressCount} In Service`}
                                                    </span>
                                                    {billingScope === 'GROUP' && groupStatus.canFullGroupBill && (
                                                      <span className="text-[10px] font-black text-[#176B65] shrink-0">✓</span>
                                                    )}
                                                  </button>
                                                </div>
                                              )}
                                            </div>

                                            {/* Desktop / Laptop: Card Grid */}
                                            <div className={`hidden sm:grid ${(groupStatus.readyMembers.length > 1 || groupStatus.isMergedGroupToken) ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2`}>
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setBillingScope('SINGLE');
                                                  applyScopeToBillFields('SINGLE', activeBillingToken, groupStatus.readyMembers, selectedPartialMemberIds);
                                                }}
                                                className={`p-3 rounded-xl text-left border transition-all cursor-pointer ${billingScope === 'SINGLE'
                                                  ? 'bg-white border-[#176B65] ring-2 ring-[#176B65]/20 shadow-xs'
                                                  : 'bg-white/60 border-amber-200 hover:bg-white text-slate-600'
                                                  }`}
                                              >
                                                <div className="flex items-center justify-between">
                                                  <span className="font-black text-xs text-[#176B65]">👤 Single Member</span>
                                                  {billingScope === 'SINGLE' && <span className="text-[10px] font-black text-[#176B65]">✓ Selected</span>}
                                                </div>
                                                <p className="text-[10px] text-slate-500 font-medium leading-tight mt-1">
                                                  Bill only this 1 member. Remaining {Math.max(0, totalGroupCount - 1)} will stay separate.
                                                </p>
                                              </button>

                                              {(groupStatus.readyMembers.length > 1 || groupStatus.isMergedGroupToken) && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setBillingScope('PARTIAL');
                                                    applyScopeToBillFields('PARTIAL', activeBillingToken, groupStatus.readyMembers, selectedPartialMemberIds);
                                                  }}
                                                  className={`p-3 rounded-xl text-left border transition-all cursor-pointer ${billingScope === 'PARTIAL'
                                                    ? 'bg-white border-[#176B65] ring-2 ring-[#176B65]/20 shadow-xs'
                                                    : 'bg-white/60 border-amber-200 hover:bg-white text-slate-600'
                                                    }`}
                                                >
                                                  <div className="flex items-center justify-between">
                                                    <span className="font-black text-xs text-[#176B65]">🧩 Partial Group</span>
                                                    {billingScope === 'PARTIAL' && <span className="text-[10px] font-black text-[#176B65]">✓ Selected</span>}
                                                  </div>
                                                  <p className="text-[10px] text-slate-500 font-medium leading-tight mt-1">
                                                    Bill only completed members ({groupStatus.readyMembers.length > 1 ? `${partialSelectedCount}/${groupStatus.readyMembers.length} ready` : `${customBillCount} of ${totalGroupCount}`}).
                                                  </p>
                                                </button>
                                              )}

                                              <button
                                                type="button"
                                                disabled={!groupStatus.canFullGroupBill}
                                                onClick={() => {
                                                  if (!groupStatus.canFullGroupBill) return;
                                                  setBillingScope('GROUP');
                                                  applyScopeToBillFields('GROUP', activeBillingToken, groupStatus.readyMembers, selectedPartialMemberIds);
                                                }}
                                                className={`p-3 rounded-xl text-left border transition-all ${!groupStatus.canFullGroupBill
                                                  ? 'bg-slate-100/80 border-slate-200 text-slate-400 cursor-not-allowed opacity-75'
                                                  : billingScope === 'GROUP'
                                                    ? 'bg-white border-[#176B65] ring-2 ring-[#176B65]/20 shadow-xs cursor-pointer'
                                                    : 'bg-white/60 border-amber-200 hover:bg-white text-slate-600 cursor-pointer'
                                                  }`}
                                              >
                                                <div className="flex items-center justify-between">
                                                  <span className={`font-black text-xs ${groupStatus.canFullGroupBill ? 'text-[#176B65]' : 'text-slate-500'}`}>
                                                    {groupStatus.canFullGroupBill ? `👥 Full Group (${totalGroupCount})` : `🔒 Full Group (${totalGroupCount})`}
                                                  </span>
                                                  {billingScope === 'GROUP' && groupStatus.canFullGroupBill && (
                                                    <span className="text-[10px] font-black text-[#176B65]">✓ Selected</span>
                                                  )}
                                                </div>
                                                <p className="text-[10px] text-slate-500 font-medium leading-tight mt-1">
                                                  {groupStatus.canFullGroupBill
                                                    ? `Finalize combined payment for all ${totalGroupCount} members together.`
                                                    : `${groupStatus.inProgressCount} member(s) still in service. Unlocks once all finish.`}
                                                </p>
                                              </button>
                                            </div>

                                            {/* Partial Selection: Responsive Collapsible Dropdown (Only Completed Members) */}
                                            {billingScope === 'PARTIAL' && groupStatus.readyMembers.length > 1 && (
                                              <details className="group/partial bg-white rounded-xl border border-amber-300 shadow-2xs overflow-hidden">
                                                <summary className="px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer list-none hover:bg-amber-50/50 transition-colors">
                                                  <div className="flex items-center gap-2 min-w-0">
                                                    <span className="text-xs font-black text-[#176B65] truncate">
                                                      Select Completed Members ({partialSelectedCount}/{groupStatus.readyMembers.length} Selected)
                                                    </span>
                                                  </div>
                                                  <div className="flex items-center gap-2 shrink-0">
                                                    <span className="text-[10px] font-bold text-[#176B65] bg-[#DCE9E3]/70 px-2 py-0.5 rounded-md">
                                                      {groupStatus.readyMembers.length} Ready
                                                    </span>
                                                    <span className="text-xs font-black text-[#176B65] group-open/partial:rotate-180 transition-transform">▾</span>
                                                  </div>
                                                </summary>

                                                <div className="px-3 pb-3 pt-2 border-t border-amber-200/70 space-y-2">
                                                  <div className="flex items-center justify-between">
                                                    <span className="text-[10px] font-bold text-slate-500">
                                                      Tap to include or exclude completed members:
                                                    </span>
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        const allIds = groupStatus.readyMembers.map(getTokenUid);
                                                        const nextIds = selectedPartialMemberIds.length === allIds.length ? [getTokenUid(activeBillingToken)] : allIds;
                                                        setSelectedPartialMemberIds(nextIds);
                                                        applyScopeToBillFields('PARTIAL', activeBillingToken, groupStatus.readyMembers, nextIds);
                                                      }}
                                                      className="text-[10px] font-bold text-[#176B65] hover:underline cursor-pointer shrink-0"
                                                    >
                                                      {selectedPartialMemberIds.length === groupStatus.readyMembers.length ? 'Keep Only 1' : 'Select All Ready'}
                                                    </button>
                                                  </div>

                                                  <div className="space-y-1.5">
                                                    {groupStatus.readyMembers.map((rm) => {
                                                      const uid = getTokenUid(rm);
                                                      const isChecked = selectedPartialMemberIds.includes(uid);
                                                      const sum = getTokenServiceSummary(rm);
                                                      return (
                                                        <label
                                                          key={uid}
                                                          className={`block p-2.5 rounded-xl border text-xs cursor-pointer transition-all ${isChecked
                                                            ? 'bg-emerald-50/70 border-emerald-300 text-[#283B3D]'
                                                            : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-white'
                                                            }`}
                                                        >
                                                          <div className="flex items-center justify-between gap-2">
                                                            <div className="flex items-center gap-2 min-w-0">
                                                              <input
                                                                type="checkbox"
                                                                checked={isChecked}
                                                                onChange={() => {
                                                                  const nextIds = isChecked
                                                                    ? selectedPartialMemberIds.filter(id => id !== uid)
                                                                    : [...selectedPartialMemberIds, uid];
                                                                  setSelectedPartialMemberIds(nextIds);
                                                                  applyScopeToBillFields('PARTIAL', activeBillingToken, groupStatus.readyMembers, nextIds);
                                                                }}
                                                                className="w-4 h-4 accent-[#176B65] rounded cursor-pointer shrink-0"
                                                              />
                                                              <span className="font-black text-[#176B65] shrink-0">{formatTokenNum(rm.tokenNumber)}</span>
                                                              <span className="font-bold truncate">{sum.cleanName}</span>
                                                            </div>
                                                            {sum.estAmount > 0 && (
                                                              <span className="font-black text-emerald-700 shrink-0">₹{sum.estAmount}</span>
                                                            )}
                                                          </div>
                                                          {sum.servicesText && (
                                                            <p className="text-[10px] text-slate-500 font-medium mt-1 pl-6 break-words">
                                                              {sum.servicesText}
                                                            </p>
                                                          )}
                                                        </label>
                                                      );
                                                    })}
                                                  </div>

                                                  {groupStatus.hasPendingMembers && (
                                                    <div className="pt-1.5 border-t border-amber-100 text-[10px] text-amber-800 font-medium">
                                                      ⏳ Currently in service (cannot be selected for billing yet):{' '}
                                                      {[
                                                        ...groupStatus.chairMembers.map(cm => `${formatTokenNum(cm.token.tokenNumber)} (${cm.stationName})`),
                                                        ...groupStatus.waitingMembers.map(wm => `${formatTokenNum(wm.tokenNumber)} (Queue)`)
                                                      ].join(', ')}
                                                    </div>
                                                  )}
                                                </div>
                                              </details>
                                            )}

                                            {/* Fallback counter only when group is a single merged token (groupSize > 1) */}
                                            {billingScope === 'PARTIAL' && groupStatus.readyMembers.length <= 1 && groupStatus.isMergedGroupToken && (
                                              <div className="p-3 bg-white rounded-xl border border-amber-300 flex items-center justify-between gap-3 shadow-2xs">
                                                <div>
                                                  <span className="text-xs font-black text-[#176B65] block">How many members to bill now?</span>
                                                  <span className="text-[10px] text-slate-500 font-medium">
                                                    {customBillCount} member(s) will be billed now, remaining {Math.max(0, totalGroupCount - customBillCount)} will stay in queue.
                                                  </span>
                                                </div>
                                                <div className="flex items-center gap-2 bg-[#F3F1E9] p-1 rounded-xl border border-[#DCE9E3]">
                                                  <button
                                                    type="button"
                                                    onClick={() => setCustomBillCount(prev => Math.max(1, prev - 1))}
                                                    className="w-7 h-7 rounded-lg bg-white hover:bg-slate-100 text-[#176B65] font-black flex items-center justify-center text-sm shadow-2xs cursor-pointer active:scale-95"
                                                  >
                                                    -
                                                  </button>
                                                  <span className="w-8 text-center font-black text-sm text-[#283B3D]">
                                                    {customBillCount}
                                                  </span>
                                                  <button
                                                    type="button"
                                                    onClick={() => setCustomBillCount(prev => Math.min(totalGroupCount, prev + 1))}
                                                    className="w-7 h-7 rounded-lg bg-white hover:bg-slate-100 text-[#176B65] font-black flex items-center justify-center text-sm shadow-2xs cursor-pointer active:scale-95"
                                                  >
                                                    +
                                                  </button>
                                                </div>
                                              </div>
                                            )}
                                          </div>
                                        )}

                                        {/* 1. Services Availed Dropdown (Pre-booked services locked; extra services toggleable) */}
                                        {(() => {
                                          const selectedScopeMembers = billingScope === 'GROUP'
                                            ? (groupStatus.readyMembers.length > 0 ? groupStatus.readyMembers : [activeBillingToken])
                                            : (billingScope === 'PARTIAL' && groupStatus.readyMembers.length > 1)
                                              ? groupStatus.readyMembers.filter(m => selectedPartialMemberIds.includes(getTokenUid(m)))
                                              : [activeBillingToken];

                                          const initialBookedText = buildCombinedBillingFields(selectedScopeMembers).servicesText || '';
                                          const hasExtraAdded = extraSelectedServiceIds.length > 0 || (billServices.trim() !== initialBookedText.trim());

                                          const breakdownGroups = (billServices || '')
                                            .split('|')
                                            .map(s => s.trim())
                                            .filter(Boolean);
                                          const breakdownItems = breakdownGroups.flatMap(grp =>
                                            grp.split('+').map(p => p.trim()).filter(Boolean)
                                          );

                                          return (
                                            <div className="space-y-2">
                                              <div className="flex items-center justify-between">
                                                <label className="block text-xs font-bold text-[#283B3D]">
                                                  Services Breakdown
                                                </label>
                                                {hasExtraAdded && (
                                                  <button
                                                    type="button"
                                                    onClick={() => applyScopeToBillFields(billingScope, activeBillingToken, groupStatus.readyMembers, selectedPartialMemberIds)}
                                                    className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                                                  >
                                                    Reset Extras
                                                  </button>
                                                )}
                                              </div>

                                              <details className="group rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] overflow-hidden" open={selectedScopeMembers.length > 1 || (breakdownItems.length > 0 && breakdownItems.length <= 3)}>
                                                <summary className="px-4 py-2.5 flex items-center justify-between gap-2 cursor-pointer list-none hover:bg-[#DCE9E3]/40 transition-colors">
                                                  <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-md bg-[#176B65] text-white shrink-0">
                                                    {selectedScopeMembers.length > 1
                                                      ? `${selectedScopeMembers.length} Members • ${breakdownItems.length} Services`
                                                      : `${breakdownItems.length} ${breakdownItems.length === 1 ? 'Service' : 'Services'}`}
                                                  </span>
                                                  <span className="text-xs font-black text-[#176B65] group-open:rotate-180 transition-transform shrink-0">▾</span>
                                                </summary>

                                                <div className="px-3.5 pb-3 pt-2.5 border-t border-[#DCE9E3] bg-white space-y-2">
                                                  {/* Per-member itemized breakdown + member subtotal */}
                                                  {selectedScopeMembers.length > 0 && (
                                                    <div className="space-y-1.5">
                                                      {selectedScopeMembers.map((mem, mIdx) => {
                                                        const uid = getTokenUid(mem);
                                                        const sum = getTokenServiceSummary(mem);
                                                        const baseItems = sum.items.filter(it => it && it.toLowerCase() !== 'general service');
                                                        const memberExtras = Array.isArray(memberExtrasMap[uid]) ? memberExtrasMap[uid] : [];
                                                        const displayItems = [
                                                          ...baseItems.map((it, idx) => ({ key: `base-${idx}`, label: it, isExtra: false })),
                                                          ...memberExtras.map((ex) => ({
                                                            key: ex.id,
                                                            label: `${ex.name}${Number(ex.price) > 0 ? ` (₹${ex.price})` : ''}`,
                                                            isExtra: true,
                                                            extraId: ex.id
                                                          }))
                                                        ];
                                                        const finalItems = displayItems.length > 0
                                                          ? displayItems
                                                          : [{ key: 'gen-0', label: 'General Service', isExtra: false }];
                                                        const memberTotal = (sum.estAmount || 0) + memberExtras.reduce((acc, ex) => acc + (Number(ex.price) || 0), 0);
                                                        const isTargetMember = (activeBillingMemberUid || (selectedScopeMembers[0] ? getTokenUid(selectedScopeMembers[0]) : '')) === uid;
                                                        const chairInfo = mem.stationCompletedFrom || mem.assignedStation?.name || mem.assignedStation;
                                                        return (
                                                          <details key={uid || mIdx} open className={`group/member rounded-xl border overflow-hidden ${isTargetMember ? 'bg-[#DCE9E3]/30 border-[#176B65]/50' : 'bg-[#F3F1E9]/60 border-[#DCE9E3]/80'}`}>
                                                            <summary className="p-2.5 flex items-center justify-between gap-2 cursor-pointer list-none hover:bg-[#DCE9E3]/40 transition-colors">
                                                              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                                                <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-[#283B3D] text-[#F2A15A] shrink-0">
                                                                  {formatTokenNum(mem.tokenNumber)}
                                                                </span>
                                                                <span className="text-xs font-black text-[#283B3D] truncate">
                                                                  {sum.cleanName}
                                                                </span>
                                                                <span className="text-[10px] font-bold text-[#176B65] bg-[#DCE9E3]/70 px-1.5 py-0.5 rounded shrink-0">
                                                                  {finalItems.length} {finalItems.length === 1 ? 'item' : 'items'}
                                                                </span>
                                                              </div>
                                                              <div className="flex items-center gap-1.5 shrink-0">
                                                                <span className="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg">
                                                                  ₹{memberTotal}
                                                                </span>
                                                                <span className="text-xs font-black text-[#176B65] group-open/member:rotate-180 transition-transform">▾</span>
                                                              </div>
                                                            </summary>
                                                            <div className="px-3 pb-2.5 pt-2 border-t border-[#DCE9E3]/70 bg-white/80 space-y-1.5">
                                                              {chairInfo && (
                                                                <p className="text-[10px] font-bold text-slate-400">
                                                                  Chair: {typeof chairInfo === 'string' ? chairInfo : chairInfo?.name || 'Completed'}
                                                                </p>
                                                              )}
                                                              {finalItems.map((it, itIdx) => {
                                                                const needsBillPrice = !it.isExtra && it.label !== 'General Service' && !/₹\s*\d+/.test(it.label);
                                                                const billEditKey = `bill-${uid}-${itIdx}`;
                                                                const billEditVal = customSvcEdits[billEditKey] || { price: '', duration: String(activeShop?.avgWaitMin || 15) };
                                                                return (
                                                                  <div key={it.key} className="space-y-1">
                                                                    <div className="text-[11px] font-bold text-[#283B3D] flex items-center justify-between gap-2">
                                                                      <div className="flex items-center gap-1.5 min-w-0">
                                                                        <span className="w-1.5 h-1.5 rounded-full bg-[#176B65] shrink-0" />
                                                                        <span className="truncate">{it.label}</span>
                                                                        {needsBillPrice && (
                                                                          <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                                                                            Set Price
                                                                          </span>
                                                                        )}
                                                                      </div>
                                                                      {it.isExtra && (
                                                                        <button
                                                                          type="button"
                                                                          onClick={() => handleRemoveMemberExtra(uid, it.extraId, selectedScopeMembers)}
                                                                          className="text-[10px] font-black text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
                                                                          title="Remove service"
                                                                        >
                                                                          ✕
                                                                        </button>
                                                                      )}
                                                                    </div>
                                                                    {needsBillPrice && (
                                                                      <div className="flex flex-wrap items-center gap-1.5 pl-3">
                                                                        <div className="flex items-center bg-[#F3F1E9] border border-[#DCE9E3] rounded-lg px-2 py-1">
                                                                          <span className="text-[11px] font-bold text-slate-500 mr-1">₹</span>
                                                                          <input
                                                                            type="number"
                                                                            min="0"
                                                                            placeholder="Price"
                                                                            value={billEditVal.price}
                                                                            onChange={(e) => setCustomSvcEdits(prev => ({ ...prev, [billEditKey]: { ...billEditVal, price: e.target.value } }))}
                                                                            className="w-16 bg-transparent text-xs font-black text-[#283B3D] focus:outline-none"
                                                                          />
                                                                        </div>
                                                                        <button
                                                                          type="button"
                                                                          onClick={() => applyCustomServicePriceAndTime(mem, itIdx, it.label, billEditVal.price, billEditVal.duration, false, selectedScopeMembers)}
                                                                          className="px-2.5 py-1 rounded-lg bg-[#176B65] hover:bg-[#125550] text-white text-[10px] font-black cursor-pointer"
                                                                        >
                                                                          Set
                                                                        </button>
                                                                        <button
                                                                          type="button"
                                                                          onClick={() => applyCustomServicePriceAndTime(mem, itIdx, it.label, billEditVal.price, billEditVal.duration, true, selectedScopeMembers)}
                                                                          className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#176B65] border border-emerald-200 text-[10px] font-black cursor-pointer"
                                                                        >
                                                                          + Rate Card
                                                                        </button>
                                                                      </div>
                                                                    )}
                                                                  </div>
                                                                );
                                                              })}
                                                            </div>
                                                          </details>
                                                        );
                                                      })}
                                                    </div>
                                                  )}
                                                </div>
                                              </details>

                                              {/* Member Target Selector when billing multiple members */}
                                              {selectedScopeMembers.length > 1 && (
                                                <div className="space-y-1 pt-1">
                                                  <span className="block text-[10px] font-bold text-slate-500">
                                                    Add Service / Custom Item For:
                                                  </span>
                                                  <div className="flex flex-wrap gap-1.5">
                                                    <button
                                                      type="button"
                                                      onClick={() => setActiveBillingMemberUid('ALL')}
                                                      className={`px-2.5 py-1 rounded-xl text-[11px] font-black border cursor-pointer transition-all ${activeBillingMemberUid === 'ALL'
                                                          ? 'bg-[#176B65] text-white border-[#176B65]'
                                                          : 'bg-white text-[#283B3D] border-[#DCE9E3] hover:border-[#176B65]'
                                                        }`}
                                                    >
                                                      All ({selectedScopeMembers.length})
                                                    </button>
                                                    {selectedScopeMembers.map((mem) => {
                                                      const uid = getTokenUid(mem);
                                                      const sum = getTokenServiceSummary(mem);
                                                      const memberExtras = Array.isArray(memberExtrasMap[uid]) ? memberExtrasMap[uid] : [];
                                                      const memberTotal = (sum.estAmount || 0) + memberExtras.reduce((acc, ex) => acc + (Number(ex.price) || 0), 0);
                                                      const isSelectedTarget = (activeBillingMemberUid || getTokenUid(selectedScopeMembers[0])) === uid;
                                                      return (
                                                        <button
                                                          key={uid}
                                                          type="button"
                                                          onClick={() => {
                                                            setActiveBillingMemberUid(uid);
                                                            setExtraSelectedServiceIds(memberExtras.map(ex => ex.id));
                                                          }}
                                                          className={`px-2.5 py-1 rounded-xl text-[11px] font-black border cursor-pointer transition-all ${isSelectedTarget
                                                              ? 'bg-[#176B65] text-white border-[#176B65]'
                                                              : 'bg-white text-[#283B3D] border-[#DCE9E3] hover:border-[#176B65]'
                                                            }`}
                                                        >
                                                          {formatTokenNum(mem.tokenNumber)} {sum.cleanName} (₹{memberTotal})
                                                        </button>
                                                      );
                                                    })}
                                                  </div>
                                                </div>
                                              )}

                                              {/* Dynamic Rate Card Service Chips (Booked = Locked, Extra = Single Add / Unadd Toggle) */}
                                              <div className="space-y-1.5 pt-1">
                                                <div className="flex items-center justify-between">
                                                  <span className="text-[10px] text-slate-500 font-bold">Services</span>
                                                  <button
                                                    type="button"
                                                    onClick={() => setServicesModalOpen(true)}
                                                    className="text-[10px] text-[#176B65] hover:underline font-bold cursor-pointer"
                                                  >
                                                    Edit Rate Card
                                                  </button>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  {(() => {
                                                    const targetUid = activeBillingMemberUid || (selectedScopeMembers[0] ? getTokenUid(selectedScopeMembers[0]) : '');
                                                    const targetMem = selectedScopeMembers.find(m => getTokenUid(m) === targetUid) || selectedScopeMembers[0];
                                                    const targetBaseText = targetMem ? getTokenServiceSummary(targetMem).servicesText : initialBookedText;
                                                    const targetExtras = Array.isArray(memberExtrasMap[targetUid]) ? memberExtrasMap[targetUid] : [];
                                                    return shopServicesList.filter(s => s.active).map((srv) => {
                                                      const isPrebooked = (targetBaseText || '').toLowerCase().includes(srv.name.toLowerCase());
                                                      const isExtraAdded = !isPrebooked && targetExtras.some(ex => ex.id === srv.id || ex.name.toLowerCase() === srv.name.toLowerCase());
                                                      return (
                                                        <button
                                                          key={srv.id}
                                                          type="button"
                                                          disabled={isPrebooked}
                                                          onClick={() => handleAddRateCardService(srv, isPrebooked, selectedScopeMembers)}
                                                          title={isPrebooked ? 'Pre-booked by customer (Fixed)' : isExtraAdded ? 'Click to remove extra service' : 'Click to add once'}
                                                          className={`px-2.5 py-1 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs ${isPrebooked
                                                            ? 'bg-emerald-50/80 border-emerald-300 text-emerald-800 cursor-not-allowed opacity-90'
                                                            : isExtraAdded
                                                              ? 'bg-[#176B65]/10 border-[#176B65] text-[#176B65] cursor-pointer active:scale-95'
                                                              : 'bg-white border-[#DCE9E3] hover:border-[#176B65] hover:bg-[#DCE9E3]/40 text-[#283B3D] cursor-pointer active:scale-95'
                                                            }`}
                                                        >
                                                          <span>{isPrebooked ? '🔒' : isExtraAdded ? '✓' : '+'} {srv.name}</span>
                                                          {srv.price > 0 && (
                                                            <span className="text-[10px] font-black text-[#176B65] bg-[#DCE9E3]/70 px-1.5 py-0.2 rounded-md">
                                                              ₹{srv.price}
                                                            </span>
                                                          )}
                                                        </button>
                                                      );
                                                    });
                                                  })()}
                                                </div>
                                              </div>

                                              {/* Optional Custom / Extra Service Input */}
                                              <div className="p-2.5 rounded-2xl bg-[#F3F1E9]/60 border border-dashed border-[#176B65]/35 space-y-1.5 mt-2">
                                                <span className="block text-[10px] font-bold text-[#176B65]">
                                                  Custom
                                                </span>
                                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                                  <input
                                                    type="text"
                                                    placeholder="Service name (e.g. Face Pack / Serum)"
                                                    value={customExtraService}
                                                    onChange={(e) => setCustomExtraService(e.target.value)}
                                                    className="flex-1 bg-white border border-[#DCE9E3] rounded-xl px-3 py-1.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                                  />
                                                  <div className="flex items-center gap-1.5">
                                                    <div className="relative w-24">
                                                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₹</span>
                                                      <input
                                                        type="number"
                                                        min={0}
                                                        max={500000}
                                                        placeholder="Amount"
                                                        value={customExtraAmount}
                                                        onChange={(e) => setCustomExtraAmount(e.target.value)}
                                                        className="w-full bg-white border border-[#DCE9E3] rounded-xl pl-6 pr-2 py-1.5 text-xs font-token font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                                      />
                                                    </div>
                                                    <button
                                                      type="button"
                                                      onClick={() => handleAddCustomExtraService(selectedScopeMembers)}
                                                      disabled={!customExtraService.trim() && !(Number(customExtraAmount) > 0)}
                                                      className="px-3 py-1.5 rounded-xl bg-[#176B65] hover:bg-[#12544f] disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs cursor-pointer transition-all shrink-0"
                                                    >
                                                      + Add
                                                    </button>
                                                  </div>
                                                </div>
                                              </div>
                                            </div>
                                          );
                                        })()}

                                      </div>
                                      {/* END LEFT COLUMN */}

                                      {/* RIGHT COLUMN: Amount, Payment Mode & Finalize */}
                                      <div className="lg:col-span-5 space-y-4 bg-white rounded-3xl p-5 sm:p-6 border border-[#DCE9E3] shadow-sm lg:sticky lg:top-20">
                                        {/* 2. Total Amount (Auto-Calculated & Fixed) */}
                                        <div className="space-y-1.5">
                                          <label className="block text-xs font-bold text-[#283B3D]">
                                            Total Bill Amount
                                          </label>

                                          <div className="w-full bg-[#F3F1E9]/80 border border-[#DCE9E3] rounded-2xl px-4 py-3 flex items-center">
                                            <span className="text-xl font-token font-black text-[#283B3D]">
                                              ₹{Number(billAmount || 0).toLocaleString('en-IN')}
                                            </span>
                                          </div>
                                        </div>

                                        {/* 3. Payment Mode Selector with Udhaar / Khata Support (BRD FR-712) */}
                                        <div className="space-y-1.5">
                                          <label className="block text-xs font-bold text-[#283B3D]">
                                            Payment Mode
                                          </label>

                                          {/* Mobile: Compact Dropdown */}
                                          <div className="sm:hidden relative">
                                            <select
                                              value={billPaymentMode}
                                              onChange={(e) => {
                                                const val = e.target.value;
                                                setBillPaymentMode(val);
                                                if (val === 'PENDING') setBillPaidAmount('0');
                                              }}
                                              className="w-full appearance-none bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-4 py-3 pr-9 text-xs font-black text-[#283B3D] focus:outline-none focus:border-[#176B65] cursor-pointer"
                                            >
                                              <option value="CASH">💵 Cash — Direct cash handed</option>
                                              <option value="UPI">📱 UPI / QR — GPay / PhonePe / Paytm</option>
                                              <option value="PENDING">⏳ Credit / Pay Later — 100% Ledger Due</option>
                                              <option value="PARTIAL">⚖️ Partial + Credit — Paid part, rest due</option>
                                            </select>
                                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-[#176B65]">
                                              <ChevronDown className="w-4 h-4" />
                                            </div>
                                          </div>

                                          {/* Laptop / Desktop: Card Grid */}
                                          <div className="hidden sm:grid sm:grid-cols-2 gap-2">
                                            {[
                                              { id: 'CASH', label: 'Cash', icon: '💵', desc: 'Direct cash handed' },
                                              { id: 'UPI', label: 'UPI / QR', icon: '📱', desc: 'GPay / PhonePe / Paytm' },
                                              { id: 'PENDING', label: 'Credit (Pay Later)', icon: '⏳', desc: '100% Ledger Due' },
                                              { id: 'PARTIAL', label: 'Partial + Credit', icon: '⚖️', desc: 'Paid part, rest due' }
                                            ].map((mode) => (
                                              <button
                                                key={mode.id}
                                                type="button"
                                                onClick={() => {
                                                  setBillPaymentMode(mode.id);
                                                  if (mode.id === 'PENDING') setBillPaidAmount('0');
                                                }}
                                                className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer ${billPaymentMode === mode.id
                                                  ? 'bg-emerald-50/70 border-emerald-600 ring-1 ring-emerald-500 shadow-xs'
                                                  : 'bg-white border-[#DCE9E3] hover:bg-slate-50'
                                                  }`}
                                              >
                                                <span className="text-base block mb-0.5">{mode.icon}</span>
                                                <span className={`text-xs font-black block ${billPaymentMode === mode.id ? 'text-emerald-800' : 'text-[#283B3D]'}`}>
                                                  {mode.label}
                                                </span>
                                                <span className="text-[10px] text-slate-400 block leading-tight mt-0.5">
                                                  {mode.desc}
                                                </span>
                                              </button>
                                            ))}
                                          </div>

                                          {/* Partial Payment Calculation Breakdown */}
                                          {billPaymentMode === 'PARTIAL' && (
                                            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5">
                                              <div className="flex items-center justify-between">
                                                <span className="text-xs font-black text-amber-900">Partial Payment Breakdown:</span>
                                                <span className="text-[10px] font-bold text-amber-700 bg-white px-2 py-0.5 rounded-full border border-amber-200">
                                                  Auto-adds to Khata Ledger
                                                </span>
                                              </div>
                                              <div className="grid grid-cols-2 gap-3">
                                                <div>
                                                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                                                    Amount Paid Now (₹) *
                                                  </label>
                                                  <input
                                                    type="number"
                                                    min={0}
                                                    max={Number(billAmount) || 0}
                                                    placeholder="0"
                                                    value={billPaidAmount}
                                                    onChange={(e) => setBillPaidAmount(e.target.value)}
                                                    className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                                    required
                                                  />
                                                </div>
                                                <div>
                                                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                                                    Pending Balance (Khata Due)
                                                  </label>
                                                  <div className="w-full bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 text-xs font-black text-rose-700 flex items-center justify-between">
                                                    <span>₹{Math.max(0, (Number(billAmount) || 0) - (Number(billPaidAmount) || 0)).toLocaleString('en-IN')}</span>
                                                    <span className="text-[9px] uppercase font-bold text-rose-500">Khata Due</span>
                                                  </div>
                                                </div>
                                              </div>
                                            </div>
                                          )}

                                          {/* Full Udhaar Alert */}
                                          {billPaymentMode === 'PENDING' && (
                                            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                                              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                              <span>
                                                Full bill amount of <strong>₹{Number(billAmount || 0).toLocaleString('en-IN')}</strong> will be added to <strong>{activeBillingToken.customerName}</strong>&apos;s Khata ledger.
                                              </span>
                                            </div>
                                          )}
                                        </div>

                                        {/* 4. Optional Remark / Bill Note */}
                                        <div className="space-y-1">
                                          <label className="block text-xs font-bold text-[#283B3D]">
                                            Customer / Billing Note (Optional)
                                          </label>
                                          <input
                                            type="text"
                                            placeholder="e.g. Paid online, ₹50 balance remaining next time"
                                            value={billNotes}
                                            onChange={(e) => setBillNotes(e.target.value)}
                                            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-4 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>

                                        {/* Actions: Save & Complete vs Skip (₹0) */}
                                        <div className="pt-2 space-y-2">
                                          <button
                                            type="submit"
                                            className="w-full py-3.5 px-4 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98 text-center"
                                          >
                                            <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
                                            <span className="leading-snug">
                                              {(() => {
                                                if (!isGroupBooking) return 'Save Billing & Mark Complete';
                                                if (billingScope === 'SINGLE') return 'Save Billing for 1 Member & Complete';
                                                if (billingScope === 'PARTIAL') return `Save Billing for ${partialSelectedCount} Member${partialSelectedCount === 1 ? '' : 's'} & Complete`;
                                                return `Save Billing for Full Group (${totalGroupCount}) & Complete`;
                                              })()}
                                            </span>
                                          </button>

                                          <button
                                            type="button"
                                            onClick={() => handleFinalizeService({ skipBilling: true })}
                                            className="w-full py-2.5 rounded-2xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] font-bold text-xs transition-colors cursor-pointer text-center"
                                          >
                                            {(() => {
                                              if (!isGroupBooking) return "Skip Billing (Complete without Bill / ₹0)";
                                              if (billingScope === 'SINGLE') return `Skip Billing for 1 Member (${Math.max(0, totalGroupCount - 1)} Remaining)`;
                                              if (billingScope === 'PARTIAL') return `Skip Billing for ${partialSelectedCount} Member${partialSelectedCount === 1 ? '' : 's'} (${Math.max(0, totalGroupCount - partialSelectedCount)} Remaining)`;
                                              return `Skip Billing for Full Group (${totalGroupCount} Persons)`;
                                            })()}
                                          </button>
                                        </div>
                                      </div>
                                      {/* END RIGHT COLUMN */}
                                    </div>
                                  </form>
                                </motion.div>
                              );
                            })()}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* FULL-PAGE: SMART BREAK / PAUSE TIMER (BRD FR-707)         */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {breakModalOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 12 }}
                                className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                              >
                                {/* Sticky Full-Page Header */}
                                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                  <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center text-amber-800 shrink-0">
                                        <Coffee className="w-4 h-4" />
                                      </div>
                                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                        <h3 className="text-sm sm:text-lg font-black text-[#283B3D] truncate">Counter Break &amp; Pause</h3>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 shrink-0">
                                          Live Pause
                                        </span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setBreakModalOpen(false)}
                                      className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-500 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                      title="Close"
                                      aria-label="Close"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                <div className="max-w-3xl mx-auto p-4 sm:p-6 lg:p-8">
                                  <div className="bg-white rounded-3xl p-4 sm:p-6 space-y-5 shadow-xs border border-[#DCE9E3]">

                                    {/* If currently on break */}
                                    {shopStatus === 'PAUSED' && (
                                      <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
                                        <div className="flex items-center justify-between">
                                          <span className="text-xs font-black text-amber-900">Current Break Status</span>
                                          {breakRemainingSeconds > 0 && (
                                            <span className="text-xs font-mono font-black text-amber-800 bg-amber-200/60 px-2 py-0.5 rounded-md">
                                              {formatTimer(breakRemainingSeconds)} remaining
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-xs text-amber-800">
                                          Reason: <strong>{breakReason || 'Counter on break'}</strong>
                                          {breakResumeTimeDisplay ? ` • Auto-resumes ~${breakResumeTimeDisplay}` : ''}
                                        </p>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            handleEndBreak();
                                            setBreakModalOpen(false);
                                          }}
                                          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-98"
                                        >
                                          <PlayCircle className="w-4 h-4" />
                                          <span>End Break & Resume Counter Now</span>
                                        </button>
                                      </div>
                                    )}

                                    {/* Quick Preset Buttons (3-Column Responsive Grid) */}
                                    <div className="space-y-1.5">
                                      <label className="block text-[11px] font-bold text-[#283B3D] uppercase tracking-wider">
                                        Quick Break Presets
                                      </label>
                                      <div className="grid grid-cols-3 gap-2">
                                        <button
                                          type="button"
                                          onClick={() => handleStartBreak('TEA', 15, 'Tea / Refreshment Break')}
                                          className="p-2.5 sm:p-3 rounded-2xl border-2 border-amber-200 bg-amber-50/50 hover:bg-amber-100/70 hover:border-amber-400 text-left transition-all cursor-pointer group active:scale-98"
                                        >
                                          <div className="flex items-center gap-1 text-amber-800 font-black text-xs sm:text-sm">
                                            <Coffee className="w-3.5 h-3.5 group-hover:scale-110 transition-transform shrink-0" />
                                            <span>15 Min</span>
                                          </div>
                                          <span className="text-[11px] font-bold text-[#283B3D] block mt-0.5 truncate">Tea Break</span>
                                          <span className="text-[9px] text-[#283B3D]/60 block truncate">Refreshment</span>
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() => handleStartBreak('LUNCH', 30, 'Lunch / Meal Break')}
                                          className="p-2.5 sm:p-3 rounded-2xl border-2 border-orange-200 bg-orange-50/50 hover:bg-orange-100/70 hover:border-orange-400 text-left transition-all cursor-pointer group active:scale-98"
                                        >
                                          <div className="flex items-center gap-1 text-orange-800 font-black text-xs sm:text-sm">
                                            <Utensils className="w-3.5 h-3.5 group-hover:scale-110 transition-transform shrink-0" />
                                            <span>30 Min</span>
                                          </div>
                                          <span className="text-[11px] font-bold text-[#283B3D] block mt-0.5 truncate">Lunch</span>
                                          <span className="text-[9px] text-[#283B3D]/60 block truncate">Meal time</span>
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() => handleStartBreak('EXTENDED', 45, 'Extended Rest / Errand')}
                                          className="p-2.5 sm:p-3 rounded-2xl border-2 border-teal-200 bg-teal-50/50 hover:bg-teal-100/70 hover:border-teal-400 text-left transition-all cursor-pointer group active:scale-98"
                                        >
                                          <div className="flex items-center gap-1 text-[#176B65] font-black text-xs sm:text-sm">
                                            <Timer className="w-3.5 h-3.5 group-hover:scale-110 transition-transform shrink-0" />
                                            <span>45 Min</span>
                                          </div>
                                          <span className="text-[11px] font-bold text-[#283B3D] block mt-0.5 truncate">Rest</span>
                                          <span className="text-[9px] text-[#283B3D]/60 block truncate">Stock run</span>
                                        </button>
                                      </div>
                                    </div>

                                    {/* Custom Minutes & Reason Section (Responsive Stacked Inputs) */}
                                    <div className="p-3.5 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] space-y-2.5">
                                      <label className="block text-[11px] font-bold text-[#283B3D] uppercase tracking-wider">
                                        Custom Break Duration & Note
                                      </label>

                                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                        <div className="flex items-center justify-between sm:justify-start bg-white rounded-xl border border-[#DCE9E3] p-1 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => setCustomBreakMinutes(Math.max(5, customBreakMinutes - 5))}
                                            className="w-8 h-8 rounded-lg hover:bg-[#F3F1E9] text-base font-black text-[#283B3D] flex items-center justify-center cursor-pointer"
                                          >
                                            -
                                          </button>
                                          <span className="w-14 text-center text-sm font-black text-[#176B65]">
                                            {customBreakMinutes}m
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => setCustomBreakMinutes(Math.min(180, customBreakMinutes + 5))}
                                            className="w-8 h-8 rounded-lg hover:bg-[#F3F1E9] text-base font-black text-[#283B3D] flex items-center justify-center cursor-pointer"
                                          >
                                            +
                                          </button>
                                        </div>

                                        <input
                                          type="text"
                                          placeholder="Break reason (e.g. Lunch, Prayers, Restock)"
                                          value={breakReason}
                                          onChange={(e) => setBreakReason(e.target.value)}
                                          className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        />
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => handleStartBreak('CUSTOM', customBreakMinutes, breakReason || `Quick break (${customBreakMinutes}m)`)}
                                        className="w-full py-2.5 rounded-xl bg-[#176B65] hover:bg-[#135853] text-white font-black text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm active:scale-98"
                                      >
                                        <Timer className="w-4 h-4" />
                                        <span>Start Custom {customBreakMinutes}-Minute Break</span>
                                      </button>
                                    </div>

                                    {/* Indefinite Pause */}
                                    <div className="pt-2 border-t border-[#DCE9E3]">
                                      <button
                                        type="button"
                                        onClick={() => handleStartBreak('INDEFINITE', 0, breakReason || 'Counter paused indefinitely')}
                                        className="w-full px-4 py-2.5 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                      >
                                        <PauseCircle className="w-4 h-4 text-amber-700 shrink-0" />
                                        <span>Pause Indefinitely (No Timer)</span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* FULL-PAGE VIEW: DAILY TOKEN LIMIT SETTINGS                */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {capModalOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 12 }}
                                className="fixed inset-0 z-50 bg-[#FDFBF7] overflow-y-auto"
                              >
                                {/* Sticky Top Header */}
                                <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs border-b border-[#DCE9E3]">
                                  <div className="max-w-xl mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
                                    <button
                                      type="button"
                                      onClick={() => setCapModalOpen(false)}
                                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white hover:bg-[#DCE9E3]/60 border border-[#176B65]/25 text-[#176B65] text-xs font-black shadow-xs cursor-pointer transition-all active:scale-95 shrink-0"
                                      aria-label="Back"
                                      title="Back"
                                    >
                                      <ArrowLeft className="w-4 h-4" />
                                      <span>Back</span>
                                    </button>
                                    <div className="flex items-center gap-2">
                                      <Gauge className="w-4 h-4 text-[#176B65]" />
                                      <h3 className="text-sm sm:text-base font-black text-[#283B3D]">Daily Token Limit</h3>
                                    </div>
                                    <div className="w-14" />
                                  </div>
                                </div>

                                {/* Full-Page Content */}
                                <div className="max-w-xl mx-auto px-4 py-6 sm:py-10">
                                  <div className="bg-white rounded-3xl p-5 sm:p-7 space-y-5 shadow-xs border border-[#DCE9E3]">
                                    {/* Toggle Switch */}
                                    <div className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3]">
                                      <div>
                                        <span className="text-xs sm:text-sm font-black text-[#283B3D] block">Daily Limit</span>
                                        <span className="text-[11px] text-[#283B3D]/60 font-semibold">
                                          {isCapEnabled ? 'Active' : 'Unlimited'}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setIsCapEnabled(!isCapEnabled)}
                                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${isCapEnabled ? 'bg-[#176B65]' : 'bg-slate-300'
                                          }`}
                                      >
                                        <span
                                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${isCapEnabled ? 'translate-x-5' : 'translate-x-0'
                                            }`}
                                        />
                                      </button>
                                    </div>

                                    {/* Stepper + Custom Number Input */}
                                    {isCapEnabled && (
                                      <div className="space-y-4">
                                        <label className="block text-xs font-bold text-[#283B3D]">
                                          Tokens per day
                                        </label>
                                        <div className="flex items-center justify-between sm:justify-center gap-4 sm:gap-8 bg-[#F3F1E9]/50 p-4 rounded-2xl border border-[#DCE9E3]">
                                          <button
                                            type="button"
                                            onClick={() => setTempCapInput(Math.max(5, (Number(tempCapInput) || 5) - 5))}
                                            className="w-12 h-12 rounded-2xl bg-white hover:bg-slate-100 text-base font-black text-[#283B3D] shadow-xs flex items-center justify-center cursor-pointer active:scale-95 border border-[#DCE9E3] shrink-0"
                                          >
                                            -5
                                          </button>
                                          <div className="text-center">
                                            <input
                                              type="number"
                                              min={5}
                                              max={500}
                                              value={tempCapInput}
                                              onChange={(e) => {
                                                const raw = e.target.value.replace(/\D/g, '');
                                                if (raw === '') {
                                                  setTempCapInput('');
                                                  return;
                                                }
                                                setTempCapInput(Math.min(500, Number(raw)));
                                              }}
                                              onBlur={() => {
                                                if (!tempCapInput || Number(tempCapInput) < 5) {
                                                  setTempCapInput(5);
                                                }
                                              }}
                                              className="w-24 text-center text-3xl sm:text-4xl font-token font-bold text-[#176B65] bg-white border border-[#DCE9E3] rounded-2xl py-1.5 focus:outline-none focus:border-[#176B65]"
                                            />
                                            <span className="text-[11px] font-bold text-[#283B3D]/60 block mt-1">tokens</span>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => setTempCapInput(Math.min(500, (Number(tempCapInput) || 0) + 5))}
                                            className="w-12 h-12 rounded-2xl bg-white hover:bg-slate-100 text-base font-black text-[#283B3D] shadow-xs flex items-center justify-center cursor-pointer active:scale-95 border border-[#DCE9E3] shrink-0"
                                          >
                                            +5
                                          </button>
                                        </div>

                                        {/* Issued vs Left */}
                                        <div className="grid grid-cols-2 gap-3">
                                          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-center">
                                            <span className="text-[10px] uppercase font-bold text-slate-500 block">Issued</span>
                                            <strong className="text-sm font-black text-[#283B3D]">{todayIssuedCount}</strong>
                                          </div>
                                          <div className="p-3 rounded-2xl bg-emerald-50/60 border border-emerald-200 text-center">
                                            <span className="text-[10px] uppercase font-bold text-emerald-700 block">Left</span>
                                            <strong className="text-sm font-black text-emerald-700">{Math.max(0, (Number(tempCapInput) || 0) - todayIssuedCount)}</strong>
                                          </div>
                                        </div>
                                      </div>
                                    )}

                                    {/* Save & Cancel */}
                                    <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                                      <button
                                        type="button"
                                        onClick={() => handleSaveCap(tempCapInput, isCapEnabled)}
                                        className="flex-1 py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#135853] text-white font-black text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                                      >
                                        <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                                        <span>Save</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => setCapModalOpen(false)}
                                        className="sm:w-32 py-3.5 rounded-2xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] font-bold text-xs sm:text-sm transition-colors cursor-pointer text-center"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 6: SHOP PROFILE & TIMINGS POPUP MODAL (BRD FR-602)  */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {profileModalOpen && (
                              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
                                <motion.div
                                  initial={{ opacity: 0, scale: 0.95, y: 10 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                                  className="bg-white rounded-3xl max-w-xl w-full p-5 sm:p-7 space-y-5 shadow-2xl border border-[#DCE9E3] relative max-h-[90vh] overflow-y-auto no-scrollbar"
                                >
                                  {/* Header */}
                                  <div className="flex items-start justify-between border-b border-[#DCE9E3] pb-3 gap-3">
                                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                                      <div className="w-10 h-10 rounded-2xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center shrink-0">
                                        <Settings className="w-5 h-5" />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <h3 className="text-sm sm:text-base font-black text-[#283B3D] truncate">
                                          Edit Shop Profile & Timings
                                        </h3>
                                        <p className="text-[11px] sm:text-xs text-[#283B3D]/70 font-semibold line-clamp-1 mt-0.5">
                                          Update operating schedule, weekly off, and customer wait pace.
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setProfileModalOpen(false)}
                                      className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-[#283B3D] flex items-center justify-center transition-all cursor-pointer shrink-0 shadow-2xs active:scale-95"
                                      title="Close"
                                      aria-label="Close"
                                    >
                                      <X className="w-4 h-4 stroke-[2.5]" />
                                    </button>
                                  </div>

                                  <form onSubmit={handleSaveShopProfile} className="space-y-4">
                                    {/* 1. Shop Name & Owner */}
                                    <div className="space-y-1">
                                      <label className="block text-xs font-bold text-[#283B3D]">
                                        Shop Name <span className="text-rose-500">*</span>
                                      </label>
                                      <input
                                        type="text"
                                        required
                                        value={editShopName}
                                        onChange={(e) => setEditShopName(e.target.value)}
                                        className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-4 py-2.5 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                      />
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                      <div className="space-y-1">
                                        <label className="block text-xs font-bold text-[#283B3D]">
                                          Category
                                        </label>
                                        <select
                                          value={editCategory}
                                          onChange={(e) => setEditCategory(e.target.value)}
                                          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        >
                                          <option value="Barber & Men's Salon">✂️ Barber & Men's Salon</option>
                                          <option value="Beauty Parlour & Women's Spa">💇‍♀️ Beauty Parlour & Spa</option>
                                          <option value="Doctor Clinic & Healthcare">🩺 Doctor Clinic & Healthcare</option>
                                          <option value="Food Stall & Chaat Corner">🍲 Food Stall & Chaat Corner</option>
                                          <option value="Mobile & Electronics Repair">📱 Mobile & Electronics Repair</option>
                                          <option value="Kirana & Daily Grocery">🛒 Kirana & Daily Grocery</option>
                                          <option value="Boutique & Custom Tailoring">🧵 Boutique & Custom Tailoring</option>
                                          <option value="CSC & Jan Seva Kendra">🏛️ CSC & Jan Seva Kendra</option>
                                          <option value="General Store">🏪 General Retail Store</option>
                                        </select>
                                      </div>

                                      <div className="space-y-1">
                                        <label className="block text-xs font-bold text-[#283B3D]">
                                          WhatsApp / Phone
                                        </label>
                                        <input
                                          type="tel"
                                          maxLength={10}
                                          value={editPhone}
                                          onChange={(e) => setEditPhone(e.target.value.replace(/\D/g, ''))}
                                          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        />
                                      </div>
                                    </div>

                                    {/* 2. Opening & Closing Hours */}
                                    <div className="grid grid-cols-2 gap-3">
                                      <div className="space-y-1">
                                        <label className="block text-xs font-bold text-[#283B3D]">
                                          Daily Opening Time
                                        </label>
                                        <select
                                          value={editOpenTime}
                                          onChange={(e) => setEditOpenTime(e.target.value)}
                                          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        >
                                          <option value="08:00 AM">08:00 AM</option>
                                          <option value="08:30 AM">08:30 AM</option>
                                          <option value="09:00 AM">09:00 AM</option>
                                          <option value="09:30 AM">09:30 AM</option>
                                          <option value="10:00 AM">10:00 AM</option>
                                          <option value="10:30 AM">10:30 AM</option>
                                          <option value="11:00 AM">11:00 AM</option>
                                        </select>
                                      </div>

                                      <div className="space-y-1">
                                        <label className="block text-xs font-bold text-[#283B3D]">
                                          Daily Closing Time
                                        </label>
                                        <select
                                          value={editCloseTime}
                                          onChange={(e) => setEditCloseTime(e.target.value)}
                                          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        >
                                          <option value="06:00 PM">06:00 PM</option>
                                          <option value="07:00 PM">07:00 PM</option>
                                          <option value="08:00 PM">08:00 PM</option>
                                          <option value="08:30 PM">08:30 PM</option>
                                          <option value="09:00 PM">09:00 PM</option>
                                          <option value="09:30 PM">09:30 PM</option>
                                          <option value="10:00 PM">10:00 PM</option>
                                          <option value="11:00 PM">11:00 PM</option>
                                        </select>
                                      </div>
                                    </div>

                                    {/* 3. Weekly Off Day */}
                                    <div className="space-y-1.5">
                                      <label className="block text-xs font-bold text-[#283B3D]">
                                        Weekly Off Day
                                      </label>
                                      <div className="grid grid-cols-4 gap-1.5">
                                        {['None', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day) => (
                                          <button
                                            key={day}
                                            type="button"
                                            onClick={() => setEditWeeklyOff(day)}
                                            className={`py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border text-center ${editWeeklyOff === day
                                              ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                              : 'bg-[#F3F1E9]/70 hover:bg-[#DCE9E3] text-[#283B3D] border-[#DCE9E3]'
                                              }`}
                                          >
                                            {day === 'None' ? '7 Days' : day.slice(0, 3)}
                                          </button>
                                        ))}
                                      </div>
                                    </div>

                                    {/* 4. Service Pace per client with Custom Input & Stepper */}
                                    <div className="p-3.5 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] space-y-2.5">
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-[#283B3D]">Service Pace Per Customer</span>
                                        <div className="flex items-center gap-1.5 bg-white px-2 py-1 rounded-xl border border-[#DCE9E3]">
                                          <span className="text-[11px] font-bold text-slate-500">Custom:</span>
                                          <input
                                            type="number"
                                            min={1}
                                            max={300}
                                            value={editAvgWaitMin}
                                            onChange={(e) => {
                                              const val = parseInt(e.target.value, 10);
                                              setEditAvgWaitMin(isNaN(val) || val < 1 ? 1 : Math.min(300, val));
                                            }}
                                            className="w-12 text-xs font-black text-[#176B65] text-center bg-transparent focus:outline-none"
                                          />
                                          <span className="text-xs font-bold text-[#176B65]">min</span>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-2">
                                        <div className="flex items-center bg-white rounded-xl border border-[#DCE9E3] p-0.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => setEditAvgWaitMin(Math.max(1, editAvgWaitMin - 1))}
                                            className="w-8 h-8 rounded-lg hover:bg-slate-100 text-sm font-black text-[#283B3D] flex items-center justify-center cursor-pointer active:scale-95"
                                          >
                                            -
                                          </button>
                                          <span className="w-12 text-center font-bold text-xs text-[#176B65]">{editAvgWaitMin}m</span>
                                          <button
                                            type="button"
                                            onClick={() => setEditAvgWaitMin(Math.min(300, editAvgWaitMin + 1))}
                                            className="w-8 h-8 rounded-lg hover:bg-slate-100 text-sm font-black text-[#283B3D] flex items-center justify-center cursor-pointer active:scale-95"
                                          >
                                            +
                                          </button>
                                        </div>

                                        <div className="grid grid-cols-3 gap-2 flex-1">
                                          {[10, 15, 30].map((num) => (
                                            <button
                                              key={num}
                                              type="button"
                                              onClick={() => setEditAvgWaitMin(num)}
                                              className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${editAvgWaitMin === num
                                                ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                                : 'bg-white hover:bg-slate-50 text-[#283B3D] border-[#DCE9E3]'
                                                }`}
                                            >
                                              {num}m
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    </div>

                                    {/* Submit button */}
                                    <div className="space-y-2 pt-1">
                                      <button
                                        type="submit"
                                        className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#135853] text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                                      >
                                        <Save className="w-4 h-4 text-emerald-300" />
                                        <span>Save Shop Profile & Timings</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => setProfileModalOpen(false)}
                                        className="w-full py-2.5 rounded-2xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] font-bold text-xs transition-colors cursor-pointer text-center"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </form>
                                </motion.div>
                              </div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 7: DAY-END QUEUE CLOSE & RESET MODAL (BRD FR-708)   */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {resetModalOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 12 }}
                                className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                              >
                                {/* Sticky Full-Page Header */}
                                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                  <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div className="w-9 h-9 rounded-xl bg-[#283B3D] text-[#F2A15A] flex items-center justify-center shadow-xs shrink-0">
                                        <Moon className="w-4 h-4" />
                                      </div>
                                      <h3 className="text-sm sm:text-lg font-black text-[#283B3D] truncate">
                                        Day-End Close &amp; Queue Reset
                                      </h3>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setResetModalOpen(false)}
                                      className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-500 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                      title="Close"
                                      aria-label="Close"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                <div className="max-w-3xl mx-auto p-4 sm:p-6 lg:p-8">
                                  <div className="bg-white rounded-3xl p-5 sm:p-7 space-y-5 shadow-xs border border-[#DCE9E3]">

                                    {/* Today's Closing Numbers Summary */}
                                    <div className="p-4 rounded-2xl bg-gradient-to-br from-[#F3F1E9] to-[#DCE9E3]/50 border border-[#DCE9E3] space-y-3">
                                      <div className="flex items-center justify-between text-xs font-black text-[#283B3D]">
                                        <span>Today&apos;s Final Performance</span>
                                        <span className="text-[10px] text-slate-500 font-bold">{new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                                      </div>

                                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                        <div className="p-3 bg-white rounded-xl border border-[#DCE9E3]">
                                          <span className="text-[10px] uppercase font-bold text-slate-500 block">Served</span>
                                          <span className="text-xl font-token font-bold text-emerald-700">
                                            {todayCompletedCount}
                                          </span>
                                          <span className="text-[9px] text-slate-400 block font-medium">completed visits</span>
                                        </div>

                                        <div className="p-3 bg-white rounded-xl border border-[#DCE9E3]">
                                          <span className="text-[10px] uppercase font-bold text-slate-500 block">Collection</span>
                                          <span className="text-xl font-token font-bold text-[#176B65]">
                                            ₹{(
                                              completedList.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) +
                                              shopRecords.filter(r => (r.date === new Date().toISOString().slice(0, 10)) && r.status === 'COMPLETED').reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
                                            ).toLocaleString('en-IN')}
                                          </span>
                                          <span className="text-[9px] text-slate-400 block font-medium">today&apos;s ledger</span>
                                        </div>

                                        <div className="p-3 bg-white rounded-xl border border-[#DCE9E3]">
                                          <span className="text-[10px] uppercase font-bold text-slate-500 block">In Line</span>
                                          <span className={`text-xl font-token font-bold ${waitingQueue.length > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                                            {waitingQueue.length}
                                          </span>
                                          <span className="text-[9px] text-slate-400 block font-medium">unserved queue</span>
                                        </div>

                                        <div className="p-3 bg-white rounded-xl border border-[#DCE9E3]">
                                          <span className="text-[10px] uppercase font-bold text-slate-500 block">At Counter</span>
                                          <span className="text-sm font-token font-bold text-[#283B3D] truncate block mt-1">
                                            {servingToken ? servingToken.tokenNumber : 'None'}
                                          </span>
                                          <span className="text-[9px] text-slate-400 block font-medium">serving desk</span>
                                        </div>
                                      </div>
                                    </div>

                                    {/* Unserved Queue Handling Resolution */}
                                    {waitingQueue.length > 0 ? (
                                      <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-3">
                                        <div className="flex items-start gap-2.5">
                                          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                                          <div>
                                            <h4 className="text-xs font-black text-amber-900">
                                              {waitingQueue.length} Customer(s) Still In Waiting Queue
                                            </h4>
                                            <p className="text-[11px] text-amber-800 font-medium mt-0.5">
                                              Closing now will automatically expire active waiting passes so customers aren&apos;t left hanging.
                                            </p>
                                          </div>
                                        </div>

                                        <div className="space-y-2 pt-1">
                                          <label className="text-[11px] font-bold text-[#283B3D] block">
                                            Choose How Unserved Passes are Marked:
                                          </label>

                                          <button
                                            type="button"
                                            onClick={() => setUnservedResolution('EXPIRE')}
                                            className={`w-full p-2.5 rounded-xl border text-left transition-all flex items-start gap-2.5 cursor-pointer ${unservedResolution === 'EXPIRE'
                                              ? 'bg-white border-[#176B65] shadow-2xs'
                                              : 'bg-white/60 border-amber-200 hover:bg-white'
                                              }`}
                                          >
                                            <input
                                              type="radio"
                                              checked={unservedResolution === 'EXPIRE'}
                                              onChange={() => setUnservedResolution('EXPIRE')}
                                              className="mt-1"
                                            />
                                            <div>
                                              <span className="text-xs font-bold text-[#283B3D] block">
                                                Gracefully Expire With Day-End Notice (Recommended)
                                              </span>
                                              <span className="text-[10px] text-slate-500 block">
                                                Pass screen will display: &ldquo;Counter closed for the day. Opens tomorrow at {activeShop?.openingHours?.split('-')[0] || '10:00 AM'}&rdquo;.
                                              </span>
                                            </div>
                                          </button>

                                          <button
                                            type="button"
                                            onClick={() => setUnservedResolution('NO_SHOW')}
                                            className={`w-full p-2.5 rounded-xl border text-left transition-all flex items-start gap-2.5 cursor-pointer ${unservedResolution === 'NO_SHOW'
                                              ? 'bg-white border-[#176B65] shadow-2xs'
                                              : 'bg-white/60 border-amber-200 hover:bg-white'
                                              }`}
                                          >
                                            <input
                                              type="radio"
                                              checked={unservedResolution === 'NO_SHOW'}
                                              onChange={() => setUnservedResolution('NO_SHOW')}
                                              className="mt-1"
                                            />
                                            <div>
                                              <span className="text-xs font-bold text-[#283B3D] block">
                                                Mark as No-Show / Absent
                                              </span>
                                              <span className="text-[10px] text-slate-500 block">
                                                Recorded as unserved no-show in your daily footfall analytics report.
                                              </span>
                                            </div>
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-2.5">
                                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                                        <span className="text-xs font-bold">
                                          Queue is completely empty! No customers waiting. Perfect time to close the counter.
                                        </span>
                                      </div>
                                    )}

                                    {/* Tomorrow Morning Reset Details */}
                                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs text-slate-700">
                                      <div className="flex items-center justify-between">
                                        <span>Tomorrow Morning Starting Token:</span>
                                        <strong className="text-[#176B65] font-token text-sm font-bold">
                                          {activeShop?.tokenPrefix || 'AK'}-001
                                        </strong>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span>Counter Status After Reset:</span>
                                        <span className="font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded text-[10px]">
                                          CLOSED
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                                        <span>Today&apos;s Ledger Saved To:</span>
                                        <span className="font-semibold text-slate-700">Historical Analytics</span>
                                      </div>
                                    </div>

                                    {/* Actions: Download CSV, Confirm Reset, Cancel */}
                                    <div className="space-y-2 pt-2 border-t border-[#DCE9E3]">
                                      <button
                                        type="button"
                                        onClick={handleDownloadCsv}
                                        className="w-full py-2.5 rounded-2xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] font-bold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
                                      >
                                        <Download className="w-4 h-4 text-[#176B65]" />
                                        <span>Download Today&apos;s Final Ledger (Excel / CSV)</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={handleConfirmDayEndReset}
                                        className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-slate-900 via-[#283B3D] to-slate-900 hover:from-black hover:to-slate-800 text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                                      >
                                        <Moon className="w-4 h-4 text-[#F2A15A]" />
                                        <span>Confirm Day Close & Reset Queue for Tomorrow</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => setResetModalOpen(false)}
                                        className="w-full py-2 rounded-2xl text-slate-500 hover:text-slate-700 text-xs font-bold transition-colors cursor-pointer text-center"
                                      >
                                        Keep Counter Open (Cancel)
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 8: MERCHANT PUBLIC REPLY TO REVIEW (BRD FR-1106)    */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {replyModalOpen && replyingToReview && (
                              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
                                <motion.div
                                  initial={{ opacity: 0, scale: 0.95, y: 10 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                                  className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 space-y-5 shadow-2xl border border-[#DCE9E3] relative"
                                >
                                  {/* Header */}
                                  <div className="flex items-start justify-between border-b border-[#DCE9E3] pb-3">
                                    <div className="flex items-center gap-3">
                                      <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center">
                                        <Reply className="w-5 h-5" />
                                      </div>
                                      <div>
                                        <h3 className="text-base font-black text-[#283B3D]">Reply to Customer Review</h3>
                                        <p className="text-xs text-[#283B3D]/70 font-semibold">
                                          Your response will be publicly displayed on the customer&apos;s review card.
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      onClick={() => {
                                        setReplyModalOpen(false);
                                        setReplyingToReview(null);
                                      }}
                                      className="w-8 h-8 rounded-full bg-[#F3F1E9] text-[#283B3D]/70 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>

                                  {/* Customer Review Snippet */}
                                  <div className="p-3.5 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] space-y-1.5">
                                    <div className="flex items-center justify-between text-xs font-bold text-[#283B3D]">
                                      <span className="flex items-center gap-1.5">
                                        <strong>{replyingToReview.customerName}</strong>
                                        <span className="text-slate-400 font-mono">({replyingToReview.tokenNumber})</span>
                                      </span>
                                      <div className="flex items-center gap-0.5">
                                        {[1, 2, 3, 4, 5].map((s) => (
                                          <Star
                                            key={s}
                                            className={`w-3 h-3 ${s <= replyingToReview.rating
                                              ? 'fill-amber-400 text-amber-500'
                                              : 'fill-slate-200 text-slate-300'
                                              }`}
                                          />
                                        ))}
                                      </div>
                                    </div>
                                    <p className="text-xs text-slate-600 italic">
                                      &ldquo;{replyingToReview.comment}&rdquo;
                                    </p>
                                  </div>

                                  {/* Reply Form */}
                                  <form onSubmit={handleSubmitMerchantReply} className="space-y-3">
                                    <div className="space-y-1">
                                      <label className="block text-xs font-bold text-[#283B3D]">
                                        Your Response (as {activeShop?.name || 'Owner'}):
                                      </label>
                                      <textarea
                                        rows={3}
                                        required
                                        value={replyText}
                                        onChange={(e) => setReplyText(e.target.value)}
                                        placeholder="Write a polite response to your customer..."
                                        className="w-full bg-[#F3F1E9]/50 border border-[#DCE9E3] rounded-2xl p-3.5 text-xs font-medium text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                      />
                                    </div>

                                    {/* Quick Templates */}
                                    <div className="space-y-1.5">
                                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                                        Quick Response Templates:
                                      </span>
                                      <div className="flex flex-wrap gap-1.5">
                                        {[
                                          'Thank you for your visit and kind feedback! We look forward to serving you again.',
                                          'Thank you for your feedback! We have noted this and improved our pace.',
                                          'Thank you! Saving your time and providing great service is our priority.'
                                        ].map((template) => (
                                          <button
                                            key={template}
                                            type="button"
                                            onClick={() => setReplyText(template)}
                                            className="text-[11px] font-semibold text-left px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-[#DCE9E3] text-[#283B3D] transition-colors border border-slate-200 cursor-pointer"
                                          >
                                            + &ldquo;{template.slice(0, 36)}...&rdquo;
                                          </button>
                                        ))}
                                      </div>
                                    </div>

                                    <div className="pt-2 space-y-2">
                                      <button
                                        type="submit"
                                        className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#135853] text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                                      >
                                        <Reply className="w-4 h-4 text-emerald-300" />
                                        <span>Post Public Response</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          setReplyModalOpen(false);
                                          setReplyingToReview(null);
                                        }}
                                        className="w-full py-2 rounded-2xl text-slate-500 hover:text-slate-700 text-xs font-bold transition-colors cursor-pointer text-center"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </form>
                                </motion.div>
                              </div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 9: REPORT / FLAG FAKE REVIEW (BRD FR-1106)          */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {flagModalOpen && flaggingReview && (
                              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
                                <motion.div
                                  initial={{ opacity: 0, scale: 0.95, y: 10 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                                  className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-[#DCE9E3] relative"
                                >
                                  <div className="flex items-start justify-between border-b border-[#DCE9E3] pb-3">
                                    <div className="flex items-center gap-2.5">
                                      <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
                                        <Flag className="w-4 h-4" />
                                      </div>
                                      <div>
                                        <h3 className="text-sm font-black text-[#283B3D]">Report Suspicious Review</h3>
                                        <p className="text-[11px] text-slate-500 font-semibold">Flag for platform admin review</p>
                                      </div>
                                    </div>
                                    <button
                                      onClick={() => {
                                        setFlagModalOpen(false);
                                        setFlaggingReview(null);
                                      }}
                                      className="w-7 h-7 rounded-full bg-[#F3F1E9] text-[#283B3D]/70 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>

                                  <div className="p-3 bg-rose-50/60 rounded-xl border border-rose-200 text-xs text-rose-900">
                                    Reporting review by <strong>{flaggingReview.customerName}</strong> ({flaggingReview.tokenNumber}).
                                  </div>

                                  <div className="space-y-1.5">
                                    <label className="text-xs font-bold text-[#283B3D]">Select Reason:</label>
                                    <select
                                      value={flagReason}
                                      onChange={(e) => setFlagReason(e.target.value)}
                                      className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                    >
                                      <option value="Not a real customer visit">Not a real customer visit / Fake token</option>
                                      <option value="Abusive or inappropriate language">Abusive or offensive language</option>
                                      <option value="Competitor defamation / Spam">Competitor defamation / Spam</option>
                                      <option value="Mistaken shop identity">Mistaken shop identity</option>
                                    </select>
                                  </div>

                                  <div className="pt-2 space-y-2">
                                    <button
                                      type="button"
                                      onClick={handleConfirmFlagReview}
                                      className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                                    >
                                      <Flag className="w-4 h-4" />
                                      <span>Confirm Report to Admin</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setFlagModalOpen(false);
                                        setFlaggingReview(null);
                                      }}
                                      className="w-full py-2 rounded-xl text-slate-500 hover:text-slate-700 text-xs font-bold transition-colors cursor-pointer text-center"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </motion.div>
                              </div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* FULL-PAGE: EMERGENCY FLASH QUEUE BROADCAST (BRD FR-708)   */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {broadcastModalOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 12 }}
                                className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                              >
                                {/* Sticky Full-Page Header */}
                                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                  <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0 shadow-xs ${broadcastSeverity === 'CRITICAL' ? 'bg-rose-600' : broadcastSeverity === 'INFO' ? 'bg-teal-600' : 'bg-amber-600'
                                        }`}>
                                        <Radio className="w-4 h-4 animate-pulse" />
                                      </div>
                                      <div className="min-w-0">
                                        <h3 className="text-sm sm:text-lg font-black text-[#283B3D] truncate">Flash Queue Broadcast</h3>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setBroadcastModalOpen(false)}
                                      className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-500 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                <div className="max-w-4xl mx-auto p-4 sm:p-6 lg:p-8">
                                  <div className="bg-white rounded-3xl border border-[#DCE9E3] shadow-xs p-5 sm:p-6 space-y-5">
                                    {/* Quick Template Presets */}
                                    <div className="space-y-2">
                                      <label className="text-xs font-bold text-[#283B3D] block">
                                        ⚡ 1-Tap Quick Templates:
                                      </label>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                        {[
                                          {
                                            label: '⚡ Power Outage',
                                            reason: 'Power Outage / Generator Delay',
                                            delay: 15,
                                            sev: 'WARNING',
                                            msg: 'Market power cut in progress. Generator running, counter queue moving with ~15 min delay.'
                                          },
                                          {
                                            label: '🚨 Doctor Emergency',
                                            reason: 'Emergency Patient Inflow',
                                            delay: 20,
                                            sev: 'CRITICAL',
                                            msg: 'Doctor attending to an urgent priority medical emergency. Waiting tokens delayed ~20 mins.'
                                          },
                                          {
                                            label: '🧼 Sanitization Break',
                                            reason: 'Equipment Sanitization',
                                            delay: 10,
                                            sev: 'INFO',
                                            msg: 'Brief 10-minute counter & tool sanitization cycle in progress for customer hygiene.'
                                          },
                                          {
                                            label: '🌧️ Heavy Rain / Weather',
                                            reason: 'Heavy Rain / Traffic Delay',
                                            delay: 15,
                                            sev: 'WARNING',
                                            msg: 'Severe weather causing slow traffic turnover. Expect ~15 min additional queue wait.'
                                          }
                                        ].map((tpl, i) => (
                                          <button
                                            key={i}
                                            type="button"
                                            onClick={() => {
                                              setBroadcastReason(tpl.reason);
                                              setBroadcastDelayMinutes(tpl.delay);
                                              setBroadcastSeverity(tpl.sev);
                                              setBroadcastMessage(tpl.msg);
                                            }}
                                            className="p-3 rounded-2xl border border-[#DCE9E3] hover:border-[#176B65] hover:bg-[#DCE9E3]/20 text-left transition-all cursor-pointer text-xs font-bold text-[#283B3D]"
                                          >
                                            <div>{tpl.label}</div>
                                            <div className="text-[10px] text-slate-500 font-semibold mt-0.5">+{tpl.delay}m • {tpl.sev}</div>
                                          </button>
                                        ))}
                                      </div>
                                    </div>

                                    <form onSubmit={handlePublishBroadcast} className="space-y-4">
                                      {/* Broadcast Reason & Severity */}
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                          <label className="text-xs font-bold text-[#283B3D]">Broadcast Reason:</label>
                                          <input
                                            type="text"
                                            value={broadcastReason}
                                            onChange={(e) => setBroadcastReason(e.target.value)}
                                            placeholder="Power Outage, Urgent Sanitization"
                                            className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                            required
                                          />
                                        </div>

                                        <div className="space-y-1">
                                          <label className="text-xs font-bold text-[#283B3D]">Alert Severity:</label>
                                          <div className="grid grid-cols-3 gap-1">
                                            {[
                                              { id: 'WARNING', label: 'Warning', bg: 'bg-amber-500 text-white', border: 'border-amber-300' },
                                              { id: 'CRITICAL', label: 'Critical', bg: 'bg-rose-600 text-white', border: 'border-rose-300' },
                                              { id: 'INFO', label: 'Info', bg: 'bg-teal-600 text-white', border: 'border-teal-300' }
                                            ].map((item) => (
                                              <button
                                                key={item.id}
                                                type="button"
                                                onClick={() => setBroadcastSeverity(item.id)}
                                                className={`py-2 rounded-xl text-xs font-bold transition-all border cursor-pointer ${broadcastSeverity === item.id ? `${item.bg} shadow-xs font-black` : 'bg-white text-slate-600 border-[#DCE9E3]'
                                                  }`}
                                              >
                                                {item.label}
                                              </button>
                                            ))}
                                          </div>
                                        </div>
                                      </div>

                                      {/* Delay Adder Stepper */}
                                      <div className="space-y-1.5 p-3.5 rounded-2xl bg-[#F3F1E9]/60 border border-[#DCE9E3]">
                                        <div className="flex items-center justify-between">
                                          <div>
                                            <span className="text-xs font-bold text-[#283B3D]">Queue Delay Offset:</span>
                                            <p className="text-[10px] text-slate-500 font-semibold">
                                              Added dynamically to customer wait times on pass screens
                                            </p>
                                          </div>
                                          <span className="text-sm font-black font-mono text-[#176B65] bg-white px-3 py-1 rounded-lg border border-[#DCE9E3]">
                                            +{broadcastDelayMinutes} min
                                          </span>
                                        </div>

                                        <div className="flex items-center gap-1.5 pt-1">
                                          {[0, 10, 15, 20, 30].map((mins) => (
                                            <button
                                              key={mins}
                                              type="button"
                                              onClick={() => setBroadcastDelayMinutes(mins)}
                                              className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${broadcastDelayMinutes === mins
                                                ? 'bg-[#176B65] text-white border-[#176B65]'
                                                : 'bg-white hover:bg-slate-100 text-[#283B3D] border-[#DCE9E3]'
                                                }`}
                                            >
                                              {mins === 0 ? '0m' : `+${mins}m`}
                                            </button>
                                          ))}
                                        </div>
                                      </div>

                                      {/* Broadcast Message Textarea */}
                                      <div className="space-y-1">
                                        <div className="flex items-center justify-between">
                                          <label className="text-xs font-bold text-[#283B3D]">Custom Notice Message:</label>
                                          <span className="text-[10px] text-slate-400 font-semibold">{broadcastMessage.length}/180 chars</span>
                                        </div>
                                        <textarea
                                          rows={3}
                                          maxLength={180}
                                          value={broadcastMessage}
                                          onChange={(e) => setBroadcastMessage(e.target.value)}
                                          placeholder="Write a clear, reassuring message for waiting customers..."
                                          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl p-3 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65] leading-relaxed"
                                          required
                                        />
                                      </div>

                                      {/* Live Customer Preview */}
                                      <div className="space-y-1.5">
                                        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                                          📱 Live Customer Pass Preview:
                                        </span>
                                        <div className={`p-3.5 rounded-2xl border text-xs shadow-xs ${broadcastSeverity === 'CRITICAL'
                                          ? 'bg-rose-50 border-rose-300 text-rose-950'
                                          : broadcastSeverity === 'INFO'
                                            ? 'bg-teal-50 border-teal-300 text-teal-950'
                                            : 'bg-amber-50 border-amber-300 text-amber-950'
                                          }`}>
                                          <div className="flex items-center gap-2 mb-1">
                                            <Radio className="w-3.5 h-3.5 animate-pulse text-amber-600" />
                                            <span className="font-black text-[10px] uppercase tracking-wider bg-black/10 px-1.5 py-0.5 rounded">
                                              Emergency Notice • {broadcastReason || 'Flash Delay'}
                                            </span>
                                            {broadcastDelayMinutes > 0 && (
                                              <span className="text-[10px] font-mono font-bold bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded ml-auto">
                                                +{broadcastDelayMinutes}m delay
                                              </span>
                                            )}
                                          </div>
                                          <p className="font-semibold text-xs leading-relaxed">
                                            {broadcastMessage || 'Emergency delay notice message...'}
                                          </p>
                                        </div>
                                      </div>

                                      {/* Action Buttons */}
                                      <div className="pt-2 space-y-2">
                                        <button
                                          type="submit"
                                          className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                                        >
                                          <Send className="w-4 h-4" />
                                          <span>Broadcast Flash Alert (Push to All Passes)</span>
                                        </button>

                                        {activeBroadcast && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              handleClearBroadcast();
                                              setBroadcastModalOpen(false);
                                            }}
                                            className="w-full py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-colors cursor-pointer border border-rose-200 text-center"
                                          >
                                            Clear Existing Broadcast Alert
                                          </button>
                                        )}
                                      </div>
                                    </form>
                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 11: UNIVERSAL SERVICE MENU & RATE CARD (BRD FR-604) */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {servicesModalOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 12 }}
                                className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                              >
                                {/* Sticky Full-Page Header */}
                                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                  <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div className="w-9 h-9 rounded-xl bg-[#176B65] text-white flex items-center justify-center shadow-xs shrink-0">
                                        <Receipt className="w-4 h-4" />
                                      </div>
                                      <div className="min-w-0">
                                        <h3 className="text-sm sm:text-lg font-black text-[#283B3D] truncate">Service Menu & Rate Card</h3>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setServicesModalOpen(false)}
                                      className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-500 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                <div className="max-w-4xl mx-auto p-4 sm:p-6 lg:p-8 space-y-5">
                                  {/* Feedback Toast Banner */}
                                  {serviceFeedbackMsg && (
                                    <div className="px-4 py-3 rounded-2xl bg-emerald-50 text-emerald-800 text-xs font-bold border border-emerald-200 flex items-center justify-between">
                                      <span>{serviceFeedbackMsg}</span>
                                      <button onClick={() => setServiceFeedbackMsg('')} className="text-emerald-600 hover:text-emerald-900 cursor-pointer">
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}

                                  <div className="bg-white rounded-3xl border border-[#DCE9E3] shadow-xs p-5 sm:p-6 space-y-5">

                                    {/* Add New Custom Service Form */}
                                    <form onSubmit={handleAddService} className="p-4 rounded-2xl bg-[#F3F1E9]/60 border border-[#DCE9E3] space-y-3">
                                      <span className="text-xs font-black text-[#283B3D] uppercase tracking-wide block">
                                        ➕ Add New Service / Item
                                      </span>

                                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                                        <div className="sm:col-span-6">
                                          <input
                                            type="text"
                                            value={newServiceName}
                                            onChange={(e) => setNewServiceName(e.target.value)}
                                            placeholder="Service / Item Name"
                                            className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                            required
                                          />
                                        </div>

                                        <div className="sm:col-span-3">
                                          <label className="text-[10px] font-bold text-slate-500 block mb-1">Price (₹):</label>
                                          <div className="relative">
                                            <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">₹</span>
                                            <input
                                              type="number"
                                              min="0"
                                              value={newServicePrice}
                                              onChange={(e) => setNewServicePrice(e.target.value)}
                                              placeholder="250"
                                              className="w-full bg-white border border-[#DCE9E3] rounded-xl pl-7 pr-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                              required
                                            />
                                          </div>
                                        </div>

                                        <div className="sm:col-span-3">
                                          <label className="text-[10px] font-bold text-slate-500 block mb-1">Duration (Min):</label>
                                          <input
                                            type="number"
                                            min="1"
                                            max="240"
                                            value={newServiceDuration}
                                            onChange={(e) => setNewServiceDuration(e.target.value)}
                                            placeholder="15"
                                            className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>
                                      </div>

                                      <button
                                        type="submit"
                                        className="w-full py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                                      >
                                        <Plus className="w-4 h-4" />
                                        <span>Save Service to Rate Card</span>
                                      </button>
                                    </form>

                                    {/* Services List Table (5 per page) */}
                                    {(() => {
                                      const pageSize = 5;
                                      const totalPages = Math.ceil(shopServicesList.length / pageSize) || 1;
                                      const safePage = Math.min(Math.max(1, servicesPage), totalPages);
                                      const startIdx = (safePage - 1) * pageSize;
                                      const pagedServices = shopServicesList.slice(startIdx, startIdx + pageSize);

                                      return (
                                        <div className="space-y-3">
                                          <div className="flex items-center justify-between text-xs font-bold text-[#283B3D] px-1">
                                            <span>Active Services & Items ({shopServicesList.length})</span>
                                          </div>

                                          <div className="space-y-2">
                                            {pagedServices.map((srv, idx) => (
                                              <div
                                                key={srv.id || idx}
                                                className={`p-3 sm:p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${srv.active
                                                  ? 'bg-white border-[#DCE9E3] hover:border-[#176B65]'
                                                  : 'bg-slate-50/70 border-slate-200 opacity-60'
                                                  }`}
                                              >
                                                <div className="flex items-center gap-3">
                                                  <span className="w-6 h-6 rounded-lg bg-[#F3F1E9] text-[10px] font-mono font-bold text-slate-500 flex items-center justify-center shrink-0">
                                                    {startIdx + idx + 1}
                                                  </span>
                                                  <div>
                                                    <span className="font-bold text-xs text-[#283B3D] block">
                                                      {srv.name}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 font-semibold">
                                                      ⏱️ ~{srv.duration || 15} mins duration
                                                    </span>
                                                  </div>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0 justify-end flex-wrap">
                                                  {/* Editable Duration Tag */}
                                                  <div className="flex items-center bg-[#F3F1E9] border border-[#DCE9E3] rounded-xl px-2.5 py-1">
                                                    <Clock className="w-3 h-3 text-[#176B65] mr-1 shrink-0" />
                                                    <input
                                                      type="number"
                                                      min="1"
                                                      max="240"
                                                      value={srv.duration || 15}
                                                      onChange={(e) => handleUpdateServiceDuration(srv.id, e.target.value)}
                                                      className="w-10 bg-transparent text-xs font-black text-[#283B3D] focus:outline-none text-center"
                                                      title="Click to edit duration (mins)"
                                                    />
                                                    <span className="text-[10px] font-bold text-slate-500">m</span>
                                                  </div>

                                                  {/* Editable Price Tag */}
                                                  <div className="flex items-center bg-[#F3F1E9] border border-[#DCE9E3] rounded-xl px-2.5 py-1">
                                                    <span className="text-xs font-black text-[#176B65] mr-1">₹</span>
                                                    <input
                                                      type="number"
                                                      min="0"
                                                      value={srv.price}
                                                      onChange={(e) => handleUpdateServicePrice(srv.id, e.target.value)}
                                                      className="w-16 bg-transparent text-xs font-black text-[#283B3D] focus:outline-none"
                                                      title="Click to edit price"
                                                    />
                                                  </div>

                                                  {/* Toggle Active Switch */}
                                                  <button
                                                    type="button"
                                                    onClick={() => handleToggleService(srv.id)}
                                                    className={`px-2.5 py-1 rounded-xl text-[10px] font-bold border transition-colors cursor-pointer ${srv.active
                                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                                      : 'bg-slate-100 text-slate-500 border-slate-200'
                                                      }`}
                                                  >
                                                    {srv.active ? 'Active' : 'Disabled'}
                                                  </button>

                                                  {/* Delete Action */}
                                                  <button
                                                    type="button"
                                                    onClick={() => handleDeleteService(srv.id)}
                                                    className="w-7 h-7 rounded-xl hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center transition-colors cursor-pointer"
                                                    title="Delete this service"
                                                  >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                  </button>
                                                </div>
                                              </div>
                                            ))}
                                          </div>

                                          {totalPages > 1 && (
                                            <div className="pt-3 border-t border-[#DCE9E3] flex items-center justify-between gap-2 flex-wrap">
                                              <span className="text-[11px] font-semibold text-slate-500">
                                                Showing {startIdx + 1}–{Math.min(startIdx + pageSize, shopServicesList.length)} of {shopServicesList.length} (Page {safePage} of {totalPages})
                                              </span>
                                              <div className="flex items-center gap-1.5">
                                                <button
                                                  type="button"
                                                  disabled={safePage <= 1}
                                                  onClick={() => setServicesPage(p => Math.max(1, p - 1))}
                                                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#283B3D] transition-all cursor-pointer"
                                                >
                                                  ◀ Prev
                                                </button>
                                                {Array.from({ length: totalPages }).map((_, i) => (
                                                  <button
                                                    key={i}
                                                    type="button"
                                                    onClick={() => setServicesPage(i + 1)}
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
                                                  onClick={() => setServicesPage(p => Math.min(totalPages, p + 1))}
                                                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#283B3D] transition-all cursor-pointer"
                                                >
                                                  Next ▶
                                                </button>
                                              </div>
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })()}

                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* FULL-PAGE CHAIR WORK TIMELINE & TODAY'S DETAILS           */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {selectedChairDetailId && (() => {
                              const chairObj = stationsList.find(s => s.id === selectedChairDetailId);
                              if (!chairObj) return null;

                              const todayStr = new Date().toISOString().slice(0, 10);
                              const chairNameLower = (chairObj.name || '').trim().toLowerCase();
                              const matchesChair = (rec) => {
                                const sName = String(rec?.stationName || rec?.assignedStation?.name || rec?.assignedStation || rec?.stationCompletedFrom || '').trim().toLowerCase();
                                return sName && sName === chairNameLower;
                              };

                              const todayCompleted = [];
                              const seenKeys = new Set();
                              const pushCompleted = (rec) => {
                                if (!rec || !matchesChair(rec)) return;
                                if (rec.date && rec.date !== todayStr) return;
                                if (rec.status && rec.status !== 'COMPLETED') return;
                                const k = String(rec.id || rec.tokenNumber || '') + '|' + String(rec.completedAt || '');
                                if (seenKeys.has(k)) return;
                                seenKeys.add(k);
                                todayCompleted.push(rec);
                              };
                              (shopRecords || []).forEach(pushCompleted);
                              (completedList || []).forEach(pushCompleted);

                              const pendingAtChair = (readyForBillingList || []).filter(matchesChair);

                              const completedMins = todayCompleted.reduce((sum, r) => {
                                const m = Number(r.durationMin) || parseInt(String(r.duration || '').replace(/\D/g, ''), 10) || 0;
                                return sum + m;
                              }, 0);
                              const pendingMins = pendingAtChair.reduce((sum, r) => sum + (Number(r.serviceDurationMins) || 0), 0);
                              const activeMins = chairObj.currentToken ? Math.floor((chairObj.timerSeconds || 0) / 60) : 0;
                              const totalWorkMins = completedMins + pendingMins + activeMins;
                              const workHours = Math.floor(totalWorkMins / 60);
                              const workRemMins = totalWorkMins % 60;
                              const totalWorkFormatted = workHours > 0 ? `${workHours}h ${workRemMins}m` : `${totalWorkMins} mins`;

                              const completedAmount = todayCompleted.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
                              const pendingEstAmount = pendingAtChair.reduce((sum, r) => sum + (getTokenServiceSummary(r).estAmount || 0), 0);
                              const totalEarnedAmount = completedAmount + pendingEstAmount;
                              const totalCustomersCount = todayCompleted.length + pendingAtChair.length;

                              const activeParsed = chairObj.currentToken
                                ? parseCustomerAndServices(chairObj.currentToken.customerName, chairObj.currentToken.service)
                                : null;
                              const activeStartStr = chairObj.currentToken
                                ? new Date(Date.now() - (chairObj.timerSeconds || 0) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                : '';

                              return (
                                <motion.div
                                  initial={{ opacity: 0, y: 12 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: 12 }}
                                  className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                                >
                                  {/* Sticky Header */}
                                  <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-2 flex-wrap">
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="min-w-0">
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <h3 className="text-sm sm:text-lg font-black text-[#283B3D] truncate">{chairObj.name}</h3>
                                            {chairObj.currentToken ? (
                                              <span className="text-[10px] font-black uppercase bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-0.5 rounded-full">
                                                Serving {formatTokenNum(chairObj.currentToken.tokenNumber)} • {formatTimer(chairObj.timerSeconds || 0)}
                                              </span>
                                            ) : (
                                              <span className="text-[10px] font-black uppercase bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                                                🟢 Free Now
                                              </span>
                                            )}
                                          </div>
                                          {chairObj.staffName && (
                                            <p className="text-[11px] text-slate-500 font-semibold truncate">
                                              Staff: {chairObj.staffName}
                                            </p>
                                          )}
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedChairDetailId(null);
                                            setStationStatsTargetId(chairObj.id);
                                            setStationStatsRange('TODAY');
                                            setStationStatsSearch('');
                                          }}
                                          className="px-3 py-1.5 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                                        >
                                          <BarChart3 className="w-3.5 h-3.5" />
                                          <span>Work &amp; Earnings</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setSelectedChairDetailId(null)}
                                          className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-500 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer"
                                        >
                                          <X className="w-4 h-4" />
                                        </button>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="max-w-4xl mx-auto p-4 sm:p-6 lg:p-8 space-y-5">
                                    {/* Summary KPI Cards */}
                                    <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                                      <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-[#DCE9E3] shadow-xs">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Today&apos;s Work Time</span>
                                        <span className="text-lg sm:text-2xl font-black text-[#176B65] block mt-1">{totalWorkFormatted}</span>
                                        <span className="text-[10px] text-slate-500 font-medium">Total active service time</span>
                                      </div>
                                      <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-[#DCE9E3] shadow-xs">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Customers Served</span>
                                        <span className="text-lg sm:text-2xl font-black text-[#283B3D] block mt-1">{totalCustomersCount}</span>
                                        <span className="text-[10px] text-slate-500 font-medium">
                                          {chairObj.currentToken ? '+ 1 serving now' : 'Completed today'}
                                        </span>
                                      </div>
                                      <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-[#DCE9E3] shadow-xs">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Total Work Amount</span>
                                        <span className="text-lg sm:text-2xl font-token font-black text-emerald-700 block mt-1">
                                          ₹{totalEarnedAmount.toLocaleString('en-IN')}
                                        </span>
                                        <span className="text-[10px] text-slate-500 font-medium">Billed + Pending Est.</span>
                                      </div>
                                    </div>

                                    {/* Currently Serving Customer Card */}
                                    {chairObj.currentToken && (
                                      <div className="bg-white rounded-3xl p-4 sm:p-5 border border-rose-200 shadow-xs space-y-2">
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                          <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                                            Live Service In Progress
                                          </span>
                                          <span className="text-xs font-token font-black text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-lg">
                                            ⏱ {formatTimer(chairObj.timerSeconds || 0)} • Started {activeStartStr}
                                          </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-3 flex-wrap">
                                          <div>
                                            <p className="text-base font-black text-[#283B3D]">
                                              {formatTokenNum(chairObj.currentToken.tokenNumber)} • {activeParsed?.cleanName || chairObj.currentToken.customerName || 'Customer'}
                                            </p>
                                            <p className="text-xs text-slate-500 font-semibold mt-0.5">
                                              {activeParsed?.servicesString || chairObj.currentToken.service || 'General Service'}
                                            </p>
                                          </div>
                                          {activeParsed?.totalCost && (
                                            <span className="text-sm font-black text-[#176B65] bg-[#DCE9E3]/60 px-3 py-1 rounded-xl">
                                              Est. {activeParsed.totalCost}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    )}

                                    {/* Today's Complete Customer & Service Timeline */}
                                    <div className="bg-white rounded-3xl p-5 sm:p-6 border border-[#DCE9E3] shadow-xs space-y-3">
                                      <div className="flex items-center justify-between">
                                        <h4 className="text-sm font-black text-[#283B3D]">
                                          Today&apos;s Served Customers & Services ({totalCustomersCount})
                                        </h4>
                                      </div>

                                      {totalCustomersCount === 0 ? (
                                        <div className="text-center py-8 text-slate-400 space-y-1">
                                          <Clock className="w-8 h-8 mx-auto text-slate-300" />
                                          <p className="text-xs font-bold text-slate-500">No completed services on {chairObj.name} yet today.</p>
                                        </div>
                                      ) : (() => {
                                        const allChairEntries = [
                                          ...pendingAtChair.map((tok, idx) => ({ kind: 'pending', tok, idx })),
                                          ...todayCompleted.map((rec, idx) => ({ kind: 'done', rec, idx }))
                                        ];
                                        const pageSize = 5;
                                        const totalPages = Math.ceil(allChairEntries.length / pageSize) || 1;
                                        const safePage = Math.min(Math.max(1, chairDetailPage), totalPages);
                                        const startIdx = (safePage - 1) * pageSize;
                                        const pagedEntries = allChairEntries.slice(startIdx, startIdx + pageSize);

                                        return (
                                          <>
                                            <div className="space-y-2.5">
                                              {pagedEntries.map((entry) => {
                                                if (entry.kind === 'pending') {
                                                  const { tok, idx } = entry;
                                                  const sum = getTokenServiceSummary(tok);
                                                  return (
                                                    <div key={`pend-${tok.id || idx}`} className="p-3.5 rounded-2xl bg-amber-50/60 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                                      <div className="space-y-0.5 min-w-0">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                          <span className="text-[10px] font-black px-2 py-0.5 rounded bg-[#283B3D] text-[#F2A15A]">
                                                            {formatTokenNum(tok.tokenNumber)}
                                                          </span>
                                                          <span className="text-xs font-black text-[#283B3D]">{sum.cleanName}</span>
                                                          <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                                                            Pending Bill
                                                          </span>
                                                        </div>
                                                        <p className="text-xs text-slate-600 font-medium">
                                                          {sum.servicesText || tok.service || 'General Service'}
                                                        </p>
                                                        <p className="text-[10px] text-slate-400 font-semibold">
                                                          Finished at {tok.completedAtTime || 'Just now'} • {tok.serviceDurationMins || 1} mins
                                                        </p>
                                                      </div>
                                                      <span className="text-sm font-token font-black text-amber-800 shrink-0">
                                                        {sum.estAmount > 0 ? `Est. ₹${sum.estAmount}` : 'Pending'}
                                                      </span>
                                                    </div>
                                                  );
                                                }
                                                const { rec, idx } = entry;
                                                const durVal = Number(rec.durationMin) || parseInt(String(rec.duration || '').replace(/\D/g, ''), 10) || 0;
                                                return (
                                                  <div key={`done-${rec.id || idx}`} className="p-3.5 rounded-2xl bg-[#F8FAF9] border border-[#DCE9E3] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                                    <div className="space-y-0.5 min-w-0">
                                                      <div className="flex items-center gap-2 flex-wrap">
                                                        <span className="text-[10px] font-black px-2 py-0.5 rounded bg-[#176B65] text-white">
                                                          {formatTokenNum(rec.tokenNumber || rec.displayToken)}
                                                        </span>
                                                        <span className="text-xs font-black text-[#283B3D]">{rec.customerName || 'Customer'}</span>
                                                        {rec.customerPhone && rec.customerPhone !== 'Offline' && (
                                                          <span className="text-[10px] text-slate-500 font-semibold">{rec.customerPhone}</span>
                                                        )}
                                                      </div>
                                                      <p className="text-xs text-[#283B3D]/80 font-semibold">
                                                        {rec.serviceBreakdown || rec.service || 'General Service'}
                                                      </p>
                                                      <p className="text-[10px] text-slate-400 font-semibold">
                                                        {rec.completedAt || 'Today'} • {durVal > 0 ? `${durVal} mins` : (rec.duration || 'Completed')} • {rec.paymentMode || 'CASH'}
                                                      </p>
                                                    </div>
                                                    <span className="text-sm font-token font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-xl shrink-0">
                                                      ₹{Number(rec.amount || 0).toLocaleString('en-IN')}
                                                    </span>
                                                  </div>
                                                );
                                              })}
                                            </div>

                                            {totalPages > 1 && (
                                              <div className="pt-3 border-t border-[#DCE9E3] flex items-center justify-between gap-2 flex-wrap">
                                                <span className="text-[11px] font-semibold text-slate-500">
                                                  Showing {startIdx + 1}–{Math.min(startIdx + pageSize, allChairEntries.length)} of {allChairEntries.length} (Page {safePage} of {totalPages})
                                                </span>
                                                <div className="flex items-center gap-1.5">
                                                  <button
                                                    type="button"
                                                    disabled={safePage <= 1}
                                                    onClick={() => setChairDetailPage(p => Math.max(1, p - 1))}
                                                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#283B3D] transition-all cursor-pointer"
                                                  >
                                                    ◀ Prev
                                                  </button>
                                                  {Array.from({ length: totalPages }).map((_, i) => (
                                                    <button
                                                      key={i}
                                                      type="button"
                                                      onClick={() => setChairDetailPage(i + 1)}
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
                                                    onClick={() => setChairDetailPage(p => Math.min(totalPages, p + 1))}
                                                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#DCE9E3]/50 border border-[#DCE9E3] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#283B3D] transition-all cursor-pointer"
                                                  >
                                                    Next ▶
                                                  </button>
                                                </div>
                                              </div>
                                            )}
                                          </>
                                        );
                                      })()}
                                    </div>
                                  </div>
                                </motion.div>
                              );
                            })()}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL: SHOP & WORK PHOTOS SHOWCASE GALLERY               */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {photosModalOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 12 }}
                                className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                              >
                                {/* Sticky Full-Page Header */}
                                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                  <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div className="w-9 h-9 rounded-xl bg-[#176B65] text-white flex items-center justify-center shadow-xs shrink-0">
                                        <ImageIcon className="w-4 h-4" />
                                      </div>
                                      <h3 className="text-sm sm:text-lg font-black text-[#283B3D] truncate">Shop &amp; Work Showcase Photos</h3>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setPhotosModalOpen(false)}
                                      className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-500 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                <div className="max-w-4xl mx-auto p-4 sm:p-6 lg:p-8">
                                  <div className="bg-white rounded-3xl shadow-xs border border-[#DCE9E3] overflow-hidden flex flex-col">

                                    {/* Feedback Alert */}
                                    {photoFeedbackMsg && (
                                      <div className={`mx-6 mt-4 p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${photoFeedbackMsg.startsWith('⚠️')
                                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                        }`}>
                                        <span>{photoFeedbackMsg}</span>
                                        <button
                                          type="button"
                                          onClick={() => setPhotoFeedbackMsg('')}
                                          className={photoFeedbackMsg.startsWith('⚠️') ? 'text-amber-700 hover:text-amber-950 text-xs shrink-0' : 'text-emerald-600 hover:text-emerald-900 text-xs shrink-0'}
                                        >
                                          ✕
                                        </button>
                                      </div>
                                    )}

                                    {/* Modal Content */}
                                    <div className="p-6 overflow-y-auto">
                                      <ShopPhotosUploader
                                        photos={shopPhotosList}
                                        onChangePhotos={handlePhotosUpdated}
                                        maxWorkPhotos={5}
                                        externalUploading={photoUploading}
                                        onFeedback={(msg) => showPhotoToast(msg)}
                                      />
                                    </div>

                                    {/* Footer */}
                                    <div className="border-t border-[#DCE9E3] px-6 py-3.5 bg-[#F3F1E9]/40 flex items-center justify-between shrink-0">
                                      <span className="text-[11px] text-slate-500 font-semibold">
                                        {shopPhotosList.length} photo(s) uploaded
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 12: WHATSAPP CUSTOMER TURN REMINDER (BRD FR-704)    */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {whatsappModalOpen && whatsappTargetCustomer && (
                              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
                                <motion.div
                                  initial={{ opacity: 0, scale: 0.95, y: 10 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                                  className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 space-y-5 shadow-2xl border border-[#DCE9E3] relative max-h-[90vh] overflow-y-auto"
                                >
                                  {/* Header */}
                                  <div className="flex items-start justify-between border-b border-[#DCE9E3] pb-3">
                                    <div className="flex items-center gap-3">
                                      <div className="w-10 h-10 rounded-2xl bg-[#25D366] text-white flex items-center justify-center shadow-xs">
                                        <MessageCircle className="w-5 h-5 fill-current" />
                                      </div>
                                      <div>
                                        <h3 className="text-base font-black text-[#283B3D]">WhatsApp Turn Alert</h3>
                                        <p className="text-xs text-slate-500 font-semibold">
                                          Notify {whatsappTargetCustomer.customerName} (+91 {whatsappTargetCustomer.customerPhone})
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setWhatsappModalOpen(false)}
                                      className="w-8 h-8 rounded-full bg-[#F3F1E9] text-[#283B3D]/70 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>

                                  {/* Customer Token Card Summary */}
                                  <div className="p-3.5 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                      <div className="w-11 h-11 rounded-xl bg-[#176B65] text-white font-token font-bold text-sm flex items-center justify-center shadow-xs">
                                        {whatsappTargetCustomer.tokenNumber}
                                      </div>
                                      <div>
                                        <span className="font-black text-sm text-[#283B3D] block">{whatsappTargetCustomer.customerName}</span>
                                        <span className="text-[11px] text-slate-500 font-semibold block">
                                          {whatsappTargetCustomer.service} • {whatsappTargetCustomer.waitAhead ?? 0} Ahead (~{whatsappTargetCustomer.estWaitMin ?? 10}m)
                                        </span>
                                      </div>
                                    </div>

                                    <a
                                      href={`tel:${whatsappTargetCustomer.customerPhone}`}
                                      className="px-3 py-1.5 rounded-xl bg-white border border-[#DCE9E3] hover:bg-slate-50 text-xs font-bold text-[#283B3D] flex items-center gap-1.5 shadow-2xs cursor-pointer"
                                    >
                                      <PhoneCall className="w-3.5 h-3.5 text-emerald-600" />
                                      <span>Call Phone</span>
                                    </a>
                                  </div>

                                  {/* Template Presets */}
                                  <div className="space-y-1.5">
                                    <label className="text-xs font-bold text-[#283B3D] block">
                                      ⚡ Choose Notification Template:
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                      {[
                                        { id: 'CALLING_SOON', label: '🔔 Calling Soon', desc: 'Next in line alert' },
                                        { id: 'SERVING_NOW', label: '🟢 Serving Now', desc: 'Step up to desk' },
                                        { id: 'ABSENT_RECALL', label: '⚠️ Grace Hold', desc: 'Turn missed notice' },
                                        { id: 'DELAY_NOTICE', label: '⏳ Delay Notice', desc: '+10m extra wait' }
                                      ].map((tpl) => (
                                        <button
                                          key={tpl.id}
                                          type="button"
                                          onClick={() => {
                                            setWhatsappMessagePreset(tpl.id);
                                            setWhatsappCustomText(getWhatsAppMessageText(whatsappTargetCustomer, tpl.id));
                                          }}
                                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${whatsappMessagePreset === tpl.id
                                            ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                            : 'bg-white hover:bg-slate-50 text-[#283B3D] border-[#DCE9E3]'
                                            }`}
                                        >
                                          <div className="text-xs font-black">{tpl.label}</div>
                                          <div className={`text-[10px] font-semibold ${whatsappMessagePreset === tpl.id ? 'text-white/80' : 'text-slate-400'}`}>
                                            {tpl.desc}
                                          </div>
                                        </button>
                                      ))}
                                    </div>
                                  </div>

                                  {/* Message Textarea */}
                                  <div className="space-y-1">
                                    <div className="flex items-center justify-between">
                                      <label className="text-xs font-bold text-[#283B3D]">Message Content (Editable):</label>
                                      <span className="text-[10px] text-slate-400 font-semibold">{whatsappCustomText.length} chars</span>
                                    </div>
                                    <textarea
                                      rows={5}
                                      value={whatsappCustomText}
                                      onChange={(e) => setWhatsappCustomText(e.target.value)}
                                      className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl p-3 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65] leading-relaxed"
                                      required
                                    />
                                  </div>

                                  {/* Action Buttons */}
                                  <div className="pt-2 space-y-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleDirectWhatsAppSend(whatsappTargetCustomer, whatsappMessagePreset, whatsappCustomText);
                                        setWhatsappModalOpen(false);
                                      }}
                                      className="w-full py-3.5 rounded-2xl bg-[#25D366] hover:bg-[#20ba59] text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                                    >
                                      <MessageCircle className="w-4 h-4 fill-current" />
                                      <span>Open WhatsApp & Send Message (1-Tap)</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setWhatsappModalOpen(false)}
                                      className="w-full py-2 rounded-2xl text-slate-500 hover:text-slate-700 text-xs font-bold transition-colors cursor-pointer text-center"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </motion.div>
                              </div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 12B: WORKER / COUNTER WORK, HOURS & EARNINGS MODAL */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {stationStatsTargetId && (() => {
                              const targetSt = stationsList.find(s => s.id === stationStatsTargetId);
                              if (!targetSt) return null;

                              const toLocalDateKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                              const getOffsetKey = (daysAgo) => {
                                const d = new Date();
                                d.setDate(d.getDate() - daysAgo);
                                return toLocalDateKey(d);
                              };
                              const todayK = toLocalDateKey();
                              const yestK = getOffsetKey(1);
                              const inRange = (dk) => {
                                if (!dk) return false;
                                if (stationStatsRange === 'TODAY') return dk === todayK;
                                if (stationStatsRange === 'YESTERDAY') return dk === yestK;
                                const cutoff = getOffsetKey(stationStatsRange === '7D' ? 6 : 29);
                                return dk >= cutoff && dk <= todayK;
                              };
                              const fmtHumanDur = (sec = 0) => {
                                const s = Math.max(0, Math.floor(Number(sec) || 0));
                                const h = Math.floor(s / 3600);
                                const m = Math.floor((s % 3600) / 60);
                                if (h > 0) return `${h}h ${m}m`;
                                if (m > 0) return `${m}m`;
                                return `${s}s`;
                              };

                              const metricsMap = targetSt.dailyMetrics || {};
                              let workSec = 0;
                              let breakSec = 0;
                              Object.entries(metricsMap).forEach(([dk, m]) => {
                                if (inRange(dk)) {
                                  workSec += Number(m?.workSeconds) || 0;
                                  breakSec += Number(m?.breakSeconds) || 0;
                                }
                              });

                              // Merge station.recentHistory + shopRecords for this station
                              const histMap = new Map();
                              (Array.isArray(targetSt.recentHistory) ? targetSt.recentHistory : []).forEach((h) => {
                                const k = `${h.id || ''}_${h.completedAt || ''}`;
                                if (!histMap.has(k)) histMap.set(k, h);
                              });
                              shopRecords
                                .filter(r => r.status === 'COMPLETED' && (r.assignedStation === targetSt.name || r.stationCompletedFrom === targetSt.name))
                                .forEach((r) => {
                                  const dk = r.date || (r.createdAt ? toLocalDateKey(new Date(r.createdAt)) : todayK);
                                  const k = `${r.id || r.tokenNumber}_${dk}`;
                                  if (!Array.from(histMap.values()).some(x => String(x.id || x.tokenNumber) === String(r.id || r.tokenNumber) && (x.dateKey || '') === dk)) {
                                    const p = parseServiceDetails(r.serviceBreakdown || r.service);
                                    histMap.set(k, {
                                      id: r.id || r.tokenNumber,
                                      tokenNumber: r.tokenNumber,
                                      customerName: r.customerName || 'Customer',
                                      services: p.items && p.items.length > 0 ? p.items : ['General Service'],
                                      serviceText: (p.items || []).join(', ') || 'General Service',
                                      amount: Number(r.amount) || 0,
                                      durationSec: (Number(r.durationMin) || 0) * 60,
                                      completedAt: r.createdAt || new Date().toISOString(),
                                      dateKey: dk
                                    });
                                  }
                                });

                              const rangeList = Array.from(histMap.values())
                                .filter((item) => {
                                  const dk = item.dateKey || (item.completedAt ? toLocalDateKey(new Date(item.completedAt)) : '');
                                  return inRange(dk);
                                })
                                .sort((a, b) => new Date(b.completedAt || 0).getTime() - new Date(a.completedAt || 0).getTime());

                              const sq = stationStatsSearch.trim().toLowerCase();
                              const filteredList = sq
                                ? rangeList.filter((i) =>
                                    String(i.customerName || '').toLowerCase().includes(sq) ||
                                    String(i.serviceText || '').toLowerCase().includes(sq) ||
                                    String(i.tokenNumber || '').toLowerCase().includes(sq)
                                  )
                                : rangeList;

                              const totalEarned = rangeList.reduce((sum, i) => sum + (Number(i.amount) || 0), 0) ||
                                Object.entries(metricsMap).reduce((sum, [dk, m]) => (inRange(dk) ? sum + (Number(m?.earned) || 0) : sum), 0);
                              const totalServed = rangeList.length ||
                                Object.entries(metricsMap).reduce((sum, [dk, m]) => (inRange(dk) ? sum + (Number(m?.served) || 0) : sum), 0);

                              return (
                                <motion.div
                                  initial={{ opacity: 0, y: 12 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: 12 }}
                                  className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                                >
                                  <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="w-9 h-9 rounded-xl bg-[#176B65]/10 text-[#176B65] flex items-center justify-center shrink-0">
                                          <BarChart3 className="w-4 h-4" />
                                        </div>
                                        <div className="min-w-0">
                                          <h3 className="text-sm sm:text-base font-black text-[#283B3D] truncate">
                                            {targetSt.name}{targetSt.staffName ? ` • ${targetSt.staffName}` : ''}
                                          </h3>
                                          <p className="text-[11px] text-slate-500 font-semibold truncate">
                                            Work Hours, Break Time &amp; Earnings
                                          </p>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => setStationStatsTargetId(null)}
                                        className="p-2 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] cursor-pointer"
                                      >
                                        <X className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </div>

                                  <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 space-y-4">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                      <div className="bg-white rounded-2xl p-1 border border-[#DCE9E3] inline-flex flex-wrap gap-1 shadow-2xs">
                                        {[
                                          { id: 'TODAY', label: 'Today' },
                                          { id: 'YESTERDAY', label: 'Yesterday' },
                                          { id: '7D', label: '1 Week' },
                                          { id: '30D', label: '1 Month' }
                                        ].map((r) => (
                                          <button
                                            key={r.id}
                                            type="button"
                                            onClick={() => setStationStatsRange(r.id)}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer transition-all ${
                                              stationStatsRange === r.id
                                                ? 'bg-[#176B65] text-white shadow-xs'
                                                : 'text-slate-600 hover:bg-[#F3F1E9]'
                                            }`}
                                          >
                                            {r.label}
                                          </button>
                                        ))}
                                      </div>

                                      <div className="relative w-full sm:w-64">
                                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                        <input
                                          type="text"
                                          placeholder="Search customer or service..."
                                          value={stationStatsSearch}
                                          onChange={(e) => setStationStatsSearch(e.target.value)}
                                          className="w-full bg-white border border-[#DCE9E3] rounded-2xl pl-8 pr-3 py-2 text-xs font-bold text-[#283B3D] placeholder:text-slate-400 focus:outline-none focus:border-[#176B65]"
                                        />
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                      <div className="bg-white rounded-2xl p-3.5 border border-[#DCE9E3] shadow-2xs">
                                        <p className="text-[11px] font-bold text-slate-500">Total Earned</p>
                                        <p className="text-lg font-black text-[#176B65] mt-0.5">₹{totalEarned.toLocaleString('en-IN')}</p>
                                      </div>
                                      <div className="bg-white rounded-2xl p-3.5 border border-[#DCE9E3] shadow-2xs">
                                        <p className="text-[11px] font-bold text-slate-500">Customers</p>
                                        <p className="text-lg font-black text-[#283B3D] mt-0.5">{totalServed}</p>
                                      </div>
                                      <div className="bg-white rounded-2xl p-3.5 border border-[#DCE9E3] shadow-2xs">
                                        <p className="text-[11px] font-bold text-slate-500">Work Hours</p>
                                        <p className="text-lg font-black text-emerald-700 mt-0.5">{fmtHumanDur(workSec)}</p>
                                      </div>
                                      <div className="bg-white rounded-2xl p-3.5 border border-[#DCE9E3] shadow-2xs">
                                        <p className="text-[11px] font-bold text-slate-500">Break Time</p>
                                        <p className="text-lg font-black text-amber-600 mt-0.5">{fmtHumanDur(breakSec)}</p>
                                      </div>
                                    </div>

                                    <div className="bg-white rounded-3xl p-4 sm:p-5 border border-[#DCE9E3] space-y-3 shadow-2xs">
                                      <div className="flex items-center justify-between">
                                        <h4 className="text-xs font-black uppercase tracking-wider text-[#283B3D]">
                                          Customer &amp; Service History
                                        </h4>
                                        <span className="text-[11px] font-bold text-[#176B65]">
                                          {filteredList.length} {filteredList.length === 1 ? 'record' : 'records'}
                                        </span>
                                      </div>

                                      {filteredList.length === 0 ? (
                                        <div className="py-8 text-center text-xs font-semibold text-slate-400">
                                          No completed services recorded in this period.
                                        </div>
                                      ) : (
                                        <div className="space-y-2">
                                          {filteredList.map((item, idx) => (
                                            <div
                                              key={item.id || idx}
                                              className="p-3 rounded-2xl bg-[#F8FAF9] border border-[#DCE9E3] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                                            >
                                              <div className="min-w-0 space-y-1">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  <span className="px-2 py-0.5 rounded-lg bg-[#176B65] text-white text-[11px] font-black">
                                                    {formatTokenNum(item.tokenNumber)}
                                                  </span>
                                                  <span className="text-xs font-black text-[#283B3D]">
                                                    {item.customerName || 'Customer'}
                                                  </span>
                                                  {item.completedAt && (
                                                    <span className="text-[10px] font-semibold text-slate-400">
                                                      {new Date(item.completedAt).toLocaleDateString([], { day: '2-digit', month: 'short' })} • {new Date(item.completedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                    </span>
                                                  )}
                                                  {item.durationSec > 0 && (
                                                    <span className="text-[10px] font-bold text-slate-500 bg-white px-2 py-0.5 rounded-md border border-[#DCE9E3]">
                                                      {fmtHumanDur(item.durationSec)}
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
                                                <span className="text-[10px] font-bold text-slate-400 sm:hidden">Earned</span>
                                                <span className="text-sm font-black text-[#176B65]">₹{Number(item.amount) || 0}</span>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </motion.div>
                              );
                            })()}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 13: MULTI-STATION & COUNTER STUDIO (BRD FR-709)       */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {stationModalOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 12 }}
                                className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                              >
                                {/* Sticky Full-Page Header */}
                                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3]">
                                  <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div className="w-9 h-9 rounded-xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center shrink-0 shadow-xs">
                                        <Users className="w-4 h-4" />
                                      </div>
                                      <h3 className="text-sm sm:text-lg font-black text-[#283B3D] truncate">Stations &amp; Counters Management</h3>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setStationModalOpen(false)}
                                      className="w-8 h-8 rounded-xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-slate-500 hover:text-[#283B3D] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                <div className="max-w-4xl mx-auto p-4 sm:p-6 lg:p-8">
                                  <div className="bg-white rounded-3xl p-5 sm:p-7 border border-[#DCE9E3] shadow-xs space-y-6">

                                    {/* Feedback Alert */}
                                    {stationFeedbackMsg && (
                                      <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                                        <span>{stationFeedbackMsg}</span>
                                      </div>
                                    )}

                                    {/* Add New Station Form */}
                                    <form onSubmit={handleAddStation} className="p-4 rounded-2xl bg-[#F3F1E9]/50 border border-[#DCE9E3] space-y-3">
                                      <span className="text-xs font-black text-[#283B3D] block">
                                        Add New Station / Chair / Chamber
                                      </span>
                                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                        <div>
                                          <label className="block text-[10px] font-bold text-[#283B3D]/70 mb-1">
                                            Station Name *
                                          </label>
                                          <input
                                            type="text"
                                            placeholder="e.g. Chair 4 / Bay 3"
                                            value={newStationName}
                                            onChange={(e) => setNewStationName(e.target.value)}
                                            className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                            required
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[10px] font-bold text-[#283B3D]/70 mb-1">
                                            Staff / Operator Name
                                          </label>
                                          <input
                                            type="text"
                                            placeholder="e.g. Wasim (Stylist)"
                                            value={newStationStaff}
                                            onChange={(e) => setNewStationStaff(e.target.value)}
                                            className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[10px] font-bold text-[#283B3D]/70 mb-1">
                                            Role / Department
                                          </label>
                                          <input
                                            type="text"
                                            placeholder="e.g. Grooming / OPD"
                                            value={newStationRole}
                                            onChange={(e) => setNewStationRole(e.target.value)}
                                            className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>
                                      </div>
                                      <button
                                        type="submit"
                                        className="w-full py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                                      >
                                        <Plus className="w-4 h-4" />
                                        <span>Add Station</span>
                                      </button>
                                    </form>

                                    {/* Existing Stations List */}
                                    <div className="space-y-2.5">
                                      <div className="flex items-center justify-between text-xs font-bold text-[#283B3D]">
                                        <span>Configured Stations ({stationsList.length})</span>
                                        <span className="text-slate-400 font-semibold text-[11px]">Toggle Active/On-leave status below</span>
                                      </div>

                                      <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                                        {stationsList.map((st) => (
                                          <div
                                            key={st.id}
                                            className={`p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${st.active ? 'bg-white border-[#DCE9E3]' : 'bg-slate-50 border-slate-200 opacity-60'
                                              }`}
                                          >
                                            <div className="flex items-center gap-3 flex-1 min-w-0">
                                              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${st.active ? 'bg-[#DCE9E3] text-[#176B65]' : 'bg-rose-100 text-rose-600'
                                                }`}>
                                                <Users className="w-4 h-4" />
                                              </div>
                                              <div className="min-w-0 flex-1 space-y-1">
                                                <div className="flex items-center gap-2">
                                                  <span className="text-xs font-black text-[#283B3D]">{st.name}</span>
                                                  <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${st.active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'
                                                    }`}>
                                                    {st.active ? 'Present' : '🔒 Absent / Locked'}
                                                  </span>
                                                </div>
                                                <input
                                                  type="text"
                                                  value={st.staffName || ''}
                                                  onChange={(e) => handleUpdateStationStaff(st.id, e.target.value)}
                                                  placeholder="Worker name (optional)..."
                                                  className="w-full max-w-[220px] bg-[#F3F1E9]/70 border border-[#DCE9E3] focus:border-[#176B65] rounded-lg px-2.5 py-1 text-[11px] font-bold text-[#283B3D] focus:outline-none"
                                                />
                                              </div>
                                            </div>

                                            <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                                              <span className="text-[10px] font-bold text-slate-400 mr-1">
                                                {st.totalServedToday || 0} served
                                              </span>
                                              <button
                                                type="button"
                                                onClick={() => handleToggleStationActive(st.id)}
                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${st.active
                                                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                                                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                  }`}
                                              >
                                                {st.active ? '🔒 Absent / Lock' : '🔓 Unlock'}
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => handleDeleteStation(st.id)}
                                                className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                                title="Delete Station"
                                              >
                                                <Trash2 className="w-4 h-4" />
                                              </button>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>

                                    {/* Close Button */}
                                    <div className="pt-2">
                                      <button
                                        type="button"
                                        onClick={() => setStationModalOpen(false)}
                                        className="w-full py-3 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-black text-xs shadow-md transition-all cursor-pointer text-center"
                                      >
                                        Done &amp; Save Stations
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 14: QUICK KHATA SETTLEMENT / CREDIT (BRD FR-712)     */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {khataModalOpen && selectedKhataCustomer && (
                              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
                                <motion.div
                                  initial={{ scale: 0.95, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  exit={{ scale: 0.95, opacity: 0 }}
                                  className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full border border-[#DCE9E3] shadow-2xl space-y-5 my-auto"
                                >
                                  {/* Modal Header */}
                                  <div className="flex items-center justify-between border-b border-[#DCE9E3] pb-3">
                                    <div className="flex items-center gap-2.5">
                                      <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${khataEntryType === 'PAYMENT' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                                        }`}>
                                        {khataEntryType === 'PAYMENT' ? <CheckCircle2 className="w-5 h-5" /> : <BookOpen className="w-5 h-5" />}
                                      </div>
                                      <div>
                                        <h3 className="font-black text-base text-[#283B3D]">
                                          {khataEntryType === 'PAYMENT' ? 'Receive Payment (Jama)' : 'Add Udhaar (Credit)'}
                                        </h3>
                                        <p className="text-[11px] text-slate-500 font-semibold">
                                          {selectedKhataCustomer.customerName} • {selectedKhataCustomer.customerPhone ? `+91 ${selectedKhataCustomer.customerPhone}` : 'Offline'}
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setKhataModalOpen(false)}
                                      className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-[#F3F1E9] transition-colors cursor-pointer"
                                    >
                                      <X className="w-5 h-5" />
                                    </button>
                                  </div>

                                  {/* Current Outstanding Banner */}
                                  <div className="p-3.5 rounded-2xl bg-[#F3F1E9]/70 border border-[#DCE9E3] flex items-center justify-between">
                                    <span className="text-xs font-bold text-[#283B3D]/70">Current Outstanding Balance:</span>
                                    <span className="font-token font-bold text-base text-rose-700">
                                      ₹{(selectedKhataCustomer.totalPending || 0).toLocaleString('en-IN')}
                                    </span>
                                  </div>

                                  {/* Type Switcher */}
                                  <div className="grid grid-cols-2 gap-2 bg-[#F3F1E9] p-1 rounded-2xl border border-[#DCE9E3]">
                                    <button
                                      type="button"
                                      onClick={() => setKhataEntryType('PAYMENT')}
                                      className={`py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${khataEntryType === 'PAYMENT'
                                        ? 'bg-emerald-600 text-white shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                    >
                                      🟢 Payment Received
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setKhataEntryType('CREDIT')}
                                      className={`py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${khataEntryType === 'CREDIT'
                                        ? 'bg-rose-600 text-white shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                    >
                                      🔴 Credit / Due Added
                                    </button>
                                  </div>

                                  {/* Form */}
                                  <form onSubmit={handleSaveKhataTransaction} className="space-y-4">
                                    {/* Amount Input */}
                                    <div className="space-y-1.5">
                                      <label className="block text-xs font-bold text-[#283B3D]">
                                        {khataEntryType === 'PAYMENT' ? 'Amount Received *' : 'Credit / Outstanding Amount *'}
                                      </label>
                                      <div className="relative">
                                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">
                                          ₹
                                        </span>
                                        <input
                                          type="number"
                                          min={1}
                                          max={500000}
                                          placeholder="0"
                                          value={khataEntryAmount}
                                          onChange={(e) => setKhataEntryAmount(e.target.value)}
                                          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl pl-8 pr-4 py-2.5 text-base font-token font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          required
                                        />
                                      </div>

                                      {/* Preset Pills */}
                                      {khataEntryType === 'PAYMENT' && (selectedKhataCustomer.totalPending || 0) > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-1">
                                          <span className="text-[10px] text-slate-400 font-bold mr-1">Quick:</span>
                                          <button
                                            type="button"
                                            onClick={() => setKhataEntryAmount(String(selectedKhataCustomer.totalPending))}
                                            className="px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-bold cursor-pointer"
                                          >
                                            Full Clearance (₹{selectedKhataCustomer.totalPending})
                                          </button>
                                          {[50, 100, 200, 500].map(amt => (
                                            amt < (selectedKhataCustomer.totalPending || 0) && (
                                              <button
                                                key={amt}
                                                type="button"
                                                onClick={() => setKhataEntryAmount(String(amt))}
                                                className="px-2 py-1 rounded-xl bg-white border border-[#DCE9E3] text-[10px] font-bold text-[#283B3D] hover:bg-slate-50 cursor-pointer"
                                              >
                                                ₹{amt}
                                              </button>
                                            )
                                          ))}
                                        </div>
                                      )}
                                    </div>

                                    {/* Mode Selector for Payment */}
                                    {khataEntryType === 'PAYMENT' && (
                                      <div className="space-y-1.5">
                                        <label className="block text-xs font-bold text-[#283B3D]">
                                          Payment Mode
                                        </label>
                                        <div className="grid grid-cols-2 gap-2">
                                          {[
                                            { id: 'CASH', label: 'Cash', icon: '💵' },
                                            { id: 'UPI', label: 'UPI (GPay/PhonePe)', icon: '📱' }
                                          ].map((m) => (
                                            <button
                                              key={m.id}
                                              type="button"
                                              onClick={() => setKhataEntryMode(m.id)}
                                              className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${khataEntryMode === m.id
                                                ? 'bg-emerald-50 border-emerald-500 text-emerald-800 ring-1 ring-emerald-500'
                                                : 'bg-white border-[#DCE9E3] text-[#283B3D]'
                                                }`}
                                            >
                                              <span>{m.icon}</span>
                                              <span>{m.label}</span>
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {/* Notes Input */}
                                    <div className="space-y-1">
                                      <label className="block text-xs font-bold text-[#283B3D]">
                                        Remark / Service Note (Optional)
                                      </label>
                                      <input
                                        type="text"
                                        placeholder={khataEntryType === 'PAYMENT' ? "e.g. Paid in cash at counter" : "e.g. Medicine purchase / Shaving bill"}
                                        value={khataEntryNotes}
                                        onChange={(e) => setKhataEntryNotes(e.target.value)}
                                        className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-2xl px-3.5 py-2 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                      />
                                    </div>

                                    {/* Submit CTA */}
                                    <div className="pt-2">
                                      <button
                                        type="submit"
                                        className={`w-full py-3.5 rounded-2xl text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98 ${khataEntryType === 'PAYMENT' ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-rose-700 hover:bg-rose-800'
                                          }`}
                                      >
                                        <span>{khataEntryType === 'PAYMENT' ? 'Confirm & Record Jama' : 'Confirm & Add Udhaar'}</span>
                                      </button>
                                    </div>
                                  </form>
                                </motion.div>
                              </div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 15: CUSTOMER KHATA STATEMENT / PASSBOOK (BRD FR-712) */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {statementModalOpen && statementCustomer && (
                              <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs overflow-y-auto">
                                <motion.div
                                  initial={{ scale: 0.95, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  exit={{ scale: 0.95, opacity: 0 }}
                                  className="bg-white rounded-3xl p-6 sm:p-7 max-w-xl w-full border border-[#DCE9E3] shadow-2xl space-y-5 my-auto max-h-[90vh] overflow-y-auto"
                                >
                                  {/* Header */}
                                  <div className="flex items-center justify-between border-b border-[#DCE9E3] pb-4">
                                    <div className="flex items-center gap-3">
                                      <div className="w-10 h-10 rounded-2xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center shrink-0">
                                        <History className="w-5 h-5" />
                                      </div>
                                      <div>
                                        <h3 className="font-black text-base text-[#283B3D]">
                                          Khata Passbook Statement
                                        </h3>
                                        <p className="text-[11px] text-slate-500 font-semibold">
                                          {statementCustomer.customerName} • {statementCustomer.customerPhone ? `+91 ${statementCustomer.customerPhone}` : 'Walk-in'}
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setStatementModalOpen(false)}
                                      className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-[#F3F1E9] transition-colors cursor-pointer"
                                    >
                                      <X className="w-5 h-5" />
                                    </button>
                                  </div>

                                  {/* Net Balance Pill */}
                                  <div className="p-4 rounded-2xl bg-gradient-to-r from-[#DCE9E3]/70 to-[#F3F1E9] border border-[#176B65]/30 flex items-center justify-between">
                                    <div>
                                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                                        Current Net Balance Due
                                      </span>
                                      <span className="font-token font-bold text-2xl text-rose-700">
                                        ₹{(statementCustomer.totalPending || 0).toLocaleString('en-IN')}
                                      </span>
                                    </div>
                                    {statementCustomer.customerPhone && statementCustomer.customerPhone !== 'Offline' && (
                                      <button
                                        type="button"
                                        onClick={() => handleSendWhatsAppKhataReminder(statementCustomer)}
                                        className="px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs active:scale-95 cursor-pointer"
                                      >
                                        <MessageCircle className="w-4 h-4 fill-current" />
                                        <span>Send Reminder</span>
                                      </button>
                                    )}
                                  </div>

                                  {/* Transaction Passbook List */}
                                  <div className="space-y-2">
                                    <span className="text-xs font-black text-[#283B3D] block">
                                      Complete Transaction History ({statementCustomer.transactions?.length || 0})
                                    </span>

                                    <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
                                      {statementCustomer.transactions && statementCustomer.transactions.length > 0 ? (
                                        statementCustomer.transactions.map((tx) => (
                                          <div
                                            key={tx.id}
                                            className={`p-3 rounded-2xl border transition-all flex items-center justify-between gap-3 ${tx.type === 'PAYMENT' ? 'bg-emerald-50/60 border-emerald-200' : 'bg-rose-50/60 border-rose-200'
                                              }`}
                                          >
                                            <div className="flex items-center gap-3">
                                              <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${tx.type === 'PAYMENT' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                                                }`}>
                                                {tx.type === 'PAYMENT' ? '↓' : '↑'}
                                              </div>
                                              <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                  <span className={`text-xs font-black ${tx.type === 'PAYMENT' ? 'text-emerald-800' : 'text-rose-800'}`}>
                                                    {tx.type === 'PAYMENT' ? '🟢 Jama (Payment)' : '🔴 Udhaar (Credit)'}
                                                  </span>
                                                  <span className="text-[10px] font-bold text-slate-400">
                                                    {tx.date ? new Date(tx.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Recent'}
                                                  </span>
                                                  {tx.paymentMode && (
                                                    <span className="text-[9px] uppercase font-bold bg-white/80 px-1.5 py-0.2 rounded border border-slate-200 text-slate-600">
                                                      {tx.paymentMode}
                                                    </span>
                                                  )}
                                                  {tx.tokenNumber && tx.tokenNumber !== '-' && (
                                                    <span className="text-[9px] font-token font-bold text-[#176B65] bg-[#DCE9E3]/70 px-1.5 py-0.2 rounded">
                                                      Pass #{tx.tokenNumber}
                                                    </span>
                                                  )}
                                                </div>
                                                <span className="text-[11px] text-slate-600 font-semibold block line-clamp-1 mt-0.5">
                                                  {tx.serviceOrReason || (tx.type === 'PAYMENT' ? 'Cash/UPI Payment' : 'Service Udhaar')}
                                                </span>
                                              </div>
                                            </div>

                                            <div className="text-right shrink-0">
                                              <span className={`font-token font-bold text-sm block ${tx.type === 'PAYMENT' ? 'text-emerald-700' : 'text-rose-700'}`}>
                                                {tx.type === 'PAYMENT' ? `-₹${tx.amount}` : `+₹${tx.amount}`}
                                              </span>
                                              <span className="text-[10px] text-slate-400 font-bold block">
                                                Bal: ₹{tx.balanceAfter !== undefined ? tx.balanceAfter : statementCustomer.totalPending}
                                              </span>
                                            </div>
                                          </div>
                                        ))
                                      ) : (
                                        <div className="py-6 text-center text-xs text-slate-400">
                                          No past transactions found for this customer.
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  {/* Action Buttons: WhatsApp Statement + Done */}
                                  <div className="pt-2 flex flex-col sm:flex-row gap-2">
                                    {statementCustomer.customerPhone && statementCustomer.customerPhone !== 'Offline' && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const cleanPhone = statementCustomer.customerPhone.replace(/\D/g, '').slice(-10);
                                          const shopName = activeShop?.name || 'Our Store';
                                          const txLines = (statementCustomer.transactions || []).slice(0, 5).map(tx =>
                                            `• ${tx.date ? new Date(tx.date).toLocaleDateString('en-IN') : 'Recent'}: ${tx.type === 'PAYMENT' ? '🟢 Paid' : '🔴 Due'} ₹${tx.amount} (${tx.serviceOrReason || ''})`
                                          ).join('\n');
                                          const msg = `Hello ${statementCustomer.customerName}! 🙏\n\n${shopName} Customer Passbook Ledger:\n\n${txLines}\n\n👉 Total Outstanding Due: ₹${(statementCustomer.totalPending || 0).toLocaleString('en-IN')}\n\nThank you! ✨\n— ${shopName}`;
                                          window.open(`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank');
                                        }}
                                        className="flex-1 py-3 rounded-2xl bg-[#25D366] hover:bg-[#20ba59] text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                                      >
                                        <MessageCircle className="w-4 h-4 fill-current" />
                                        <span>Send Statement on WhatsApp</span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => setStatementModalOpen(false)}
                                      className="flex-1 py-3 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-black text-xs shadow-md transition-all cursor-pointer text-center"
                                    >
                                      Done & Close
                                    </button>
                                  </div>
                                </motion.div>
                              </div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 16: ADD NEW CUSTOMER KHATA ACCOUNT (BRD FR-712)       */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {newCustomerKhataModalOpen && (
                              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
                                <motion.div
                                  initial={{ scale: 0.95, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  exit={{ scale: 0.95, opacity: 0 }}
                                  className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full border border-[#DCE9E3] shadow-2xl space-y-5 my-auto"
                                >
                                  {/* Header */}
                                  <div className="flex items-center justify-between border-b border-[#DCE9E3] pb-3">
                                    <div className="flex items-center gap-2.5">
                                      <div className="w-10 h-10 rounded-2xl bg-[#DCE9E3] text-[#176B65] flex items-center justify-center shrink-0">
                                        <UserPlus className="w-5 h-5" />
                                      </div>
                                      <div>
                                        <h3 className="font-black text-base text-[#283B3D]">
                                          Register Customer Khata
                                        </h3>
                                        <p className="text-[11px] text-slate-500 font-semibold">
                                          Add a customer to your digital Udhaar ledger (FR-712)
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setNewCustomerKhataModalOpen(false)}
                                      className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-[#F3F1E9] transition-colors cursor-pointer"
                                    >
                                      <X className="w-5 h-5" />
                                    </button>
                                  </div>

                                  {/* Form */}
                                  <form onSubmit={handleCreateNewKhataCustomer} className="space-y-3.5">
                                    <div>
                                      <label className="block text-xs font-bold text-[#283B3D] mb-1">
                                        Customer Name *
                                      </label>
                                      <input
                                        type="text"
                                        placeholder="e.g. Ramesh Verma, Gupta Ji"
                                        value={newKhataName}
                                        onChange={(e) => setNewKhataName(e.target.value)}
                                        className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        required
                                      />
                                    </div>

                                    <div>
                                      <label className="block text-xs font-bold text-[#283B3D] mb-1">
                                        Mobile Number (10 Digits) *
                                      </label>
                                      <div className="relative">
                                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">
                                          +91
                                        </span>
                                        <input
                                          type="tel"
                                          maxLength={10}
                                          placeholder="9876543210"
                                          value={newKhataPhone}
                                          onChange={(e) => setNewKhataPhone(e.target.value)}
                                          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl pl-12 pr-3.5 py-2.5 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        />
                                      </div>
                                      <span className="text-[10px] text-slate-400 font-medium block mt-1">
                                        Used to send WhatsApp payment reminders.
                                      </span>
                                    </div>

                                    <div>
                                      <label className="block text-xs font-bold text-[#283B3D] mb-1">
                                        Initial Udhaar / Opening Due (Optional)
                                      </label>
                                      <div className="relative">
                                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">
                                          ₹
                                        </span>
                                        <input
                                          type="number"
                                          min={0}
                                          placeholder="0"
                                          value={newKhataInitialDue}
                                          onChange={(e) => setNewKhataInitialDue(e.target.value)}
                                          className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl pl-8 pr-3.5 py-2.5 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                        />
                                      </div>
                                    </div>

                                    <div>
                                      <label className="block text-xs font-bold text-[#283B3D] mb-1">
                                        Opening Note (Optional)
                                      </label>
                                      <input
                                        type="text"
                                        placeholder="e.g. Previous balance outstanding"
                                        value={newKhataNotes}
                                        onChange={(e) => setNewKhataNotes(e.target.value)}
                                        className="w-full bg-[#F3F1E9]/70 border border-[#DCE9E3] rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                      />
                                    </div>

                                    <div className="pt-2 space-y-2">
                                      <button
                                        type="submit"
                                        className="w-full py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                                      >
                                        <Plus className="w-4 h-4" />
                                        <span>Create Khata Account</span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => setNewCustomerKhataModalOpen(false)}
                                        className="w-full py-2 rounded-2xl text-slate-500 hover:text-slate-700 text-xs font-bold transition-colors cursor-pointer text-center"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </form>
                                </motion.div>
                              </div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 17: STAFF OPERATOR PIN NUMPAD & ATTENDANCE PUNCH (BRD FR-711) */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {staffPinModalOpen && (
                              <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
                                <motion.div
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  onClick={() => setStaffPinModalOpen(false)}
                                  className="fixed inset-0"
                                />

                                <motion.div
                                  initial={{ scale: 0.95, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  exit={{ scale: 0.95, opacity: 0 }}
                                  className="relative w-full max-w-sm bg-white rounded-3xl p-4 sm:p-5 shadow-2xl border border-[#DCE9E3] space-y-2.5 sm:space-y-3.5 z-10 text-center my-auto max-h-[96dvh] overflow-y-auto no-scrollbar"
                                >
                                  <div className="flex items-center justify-between border-b border-[#DCE9E3] pb-2.5 sm:pb-3">
                                    <div className="flex items-center gap-2 text-left min-w-0">
                                      <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#176B65] flex items-center justify-center shrink-0">
                                        <KeyRound className="w-4 h-4 sm:w-5 sm:h-5 text-[#176B65]" />
                                      </div>
                                      <div className="min-w-0">
                                        <h3 className="font-black text-xs sm:text-sm text-[#283B3D] truncate">
                                          {pinTargetStaff === 'OWNER' ? 'Owner Master PIN' : (pinTargetStaff?.name || 'Staff Login')}
                                        </h3>
                                        <span className="text-[9px] sm:text-[10px] font-bold text-teal-800 bg-teal-100/70 px-2 py-0.5 rounded-md inline-block truncate max-w-[200px]">
                                          {pinAction === 'SWITCH' ? 'Switch Active Terminal' : pinAction === 'CLOCK_IN' ? 'Punch Clock In (Start Duty)' : pinAction === 'CLOCK_OUT' ? 'Punch Clock Out (End Duty)' : pinAction === 'BREAK' ? 'Punch Break / Resume' : 'Owner Master Authentication'}
                                        </span>
                                      </div>
                                    </div>
                                    <button
                                      onClick={() => setStaffPinModalOpen(false)}
                                      className="p-1 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
                                    >
                                      <X className="w-4 h-4 sm:w-5 sm:h-5" />
                                    </button>
                                  </div>

                                  {/* Staff Member Selection Pills */}
                                  <div className="space-y-1.5 text-left">
                                    <span className="text-[10px] uppercase font-black tracking-wider text-slate-400 block">
                                      Select Staff Member:
                                    </span>
                                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 w-full max-w-full">
                                      {staffList.map((st) => {
                                        const isSelected = pinTargetStaff?.id === st.id;
                                        return (
                                          <button
                                            key={st.id}
                                            type="button"
                                            onClick={() => {
                                              setPinTargetStaff(st);
                                              setPinInput('');
                                              setPinError('');
                                            }}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 border shrink-0 ${isSelected
                                              ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs'
                                              : 'bg-slate-50 text-[#283B3D] border-slate-200 hover:bg-slate-100'
                                              }`}
                                          >
                                            <span className={`w-2 h-2 rounded-full ${st.status === 'ON_DUTY' ? 'bg-emerald-400 animate-pulse' : st.status === 'ON_BREAK' ? 'bg-amber-400' : 'bg-slate-300'}`} />
                                            <span>{st.name.split(' ')[0]}</span>
                                          </button>
                                        );
                                      })}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setPinTargetStaff('OWNER');
                                          setPinAction('OWNER_SETTINGS');
                                          setPinInput('');
                                          setPinError('');
                                        }}
                                        className={`px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer border shrink-0 ${pinTargetStaff === 'OWNER'
                                          ? 'bg-[#283B3D] text-white border-[#283B3D] shadow-xs'
                                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                          }`}
                                      >
                                        👑 Owner
                                      </button>
                                    </div>
                                  </div>

                                  {/* Action Selector */}
                                  {pinTargetStaff !== 'OWNER' && (
                                    <div className="grid grid-cols-4 gap-1 bg-[#F3F1E9] p-1 rounded-xl text-[10px] sm:text-xs font-bold text-[#283B3D]">
                                      <button
                                        type="button"
                                        onClick={() => setPinAction('CLOCK_IN')}
                                        className={`py-1 rounded-lg transition-all ${pinAction === 'CLOCK_IN' ? 'bg-white text-emerald-700 shadow-2xs font-black' : 'text-slate-500'}`}
                                      >
                                        Clock In
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setPinAction('BREAK')}
                                        className={`py-1 rounded-lg transition-all ${pinAction === 'BREAK' ? 'bg-white text-amber-700 shadow-2xs font-black' : 'text-slate-500'}`}
                                      >
                                        Break
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setPinAction('CLOCK_OUT')}
                                        className={`py-1 rounded-lg transition-all ${pinAction === 'CLOCK_OUT' ? 'bg-white text-rose-700 shadow-2xs font-black' : 'text-slate-500'}`}
                                      >
                                        Clock Out
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setPinAction('SWITCH')}
                                        className={`py-1 rounded-lg transition-all ${pinAction === 'SWITCH' ? 'bg-white text-[#176B65] shadow-2xs font-black' : 'text-slate-500'}`}
                                      >
                                        Desk
                                      </button>
                                    </div>
                                  )}

                                  {/* Action Description */}
                                  <p className="text-[11px] sm:text-xs text-[#283B3D]/70 font-semibold leading-tight">
                                    {pinTargetStaff === 'OWNER'
                                      ? 'Enter 4-digit Master Owner PIN to unlock staff manager & PIN editor'
                                      : `Enter 4-digit quick PIN for ${pinTargetStaff?.name || 'operator'}`
                                    }
                                  </p>

                                  {/* 4-Digit Display Circles */}
                                  <div className="py-1">
                                    <div className="flex items-center justify-center gap-2.5 sm:gap-3">
                                      {[0, 1, 2, 3].map((idx) => {
                                        const isFilled = pinInput.length > idx;
                                        return (
                                          <div
                                            key={idx}
                                            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl flex items-center justify-center text-lg sm:text-xl font-black font-mono transition-all border-2 ${isFilled
                                              ? 'bg-[#176B65] text-white border-[#176B65] shadow-xs scale-105'
                                              : 'bg-[#F3F1E9]/70 text-slate-300 border-[#DCE9E3]'
                                              }`}
                                          >
                                            {isFilled ? '●' : '○'}
                                          </div>
                                        );
                                      })}
                                    </div>

                                    {/* Keyboard input field for desktop physical typing */}
                                    <input
                                      type="password"
                                      maxLength={4}
                                      value={pinInput}
                                      onChange={(e) => {
                                        const clean = e.target.value.replace(/\D/g, '').slice(0, 4);
                                        setPinInput(clean);
                                        setPinError('');
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && pinInput.length === 4) {
                                          handleVerifyAndExecutePin();
                                        }
                                      }}
                                      autoFocus
                                      placeholder="Enter 4-digit PIN"
                                      className="w-full mt-1.5 text-center bg-transparent text-xs font-mono font-bold text-transparent caret-[#176B65] focus:outline-none"
                                    />
                                  </div>

                                  {/* Error Message */}
                                  {pinError && (
                                    <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold animate-shake">
                                      {pinError}
                                    </div>
                                  )}

                                  {/* Touch Numpad Grid */}
                                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2 pt-0.5">
                                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                                      <button
                                        key={num}
                                        type="button"
                                        onClick={() => {
                                          if (pinInput.length < 4) {
                                            setPinInput(prev => prev + num);
                                            setPinError('');
                                          }
                                        }}
                                        className="py-2.5 sm:py-3 rounded-xl sm:rounded-2xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] text-base sm:text-lg font-black transition-colors cursor-pointer active:scale-95 shadow-2xs"
                                      >
                                        {num}
                                      </button>
                                    ))}

                                    {/* Clear */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPinInput('');
                                        setPinError('');
                                      }}
                                      className="py-2.5 sm:py-3 rounded-xl sm:rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold transition-colors cursor-pointer active:scale-95"
                                    >
                                      Clear
                                    </button>

                                    {/* 0 */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (pinInput.length < 4) {
                                          setPinInput(prev => prev + '0');
                                          setPinError('');
                                        }
                                      }}
                                      className="py-2.5 sm:py-3 rounded-xl sm:rounded-2xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] text-base sm:text-lg font-black transition-colors cursor-pointer active:scale-95 shadow-2xs"
                                    >
                                      0
                                    </button>

                                    {/* Backspace */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPinInput(prev => prev.slice(0, -1));
                                        setPinError('');
                                      }}
                                      className="py-2.5 sm:py-3 rounded-xl sm:rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-colors cursor-pointer active:scale-95"
                                    >
                                      ⌫
                                    </button>
                                  </div>

                                  {/* Hint for demo testing */}
                                  <div className="text-[10px] text-slate-400 font-semibold pt-0.5">
                                    Demo Quick PIN: <span className="font-bold text-[#176B65]">{pinTargetStaff === 'OWNER' ? ownerMasterPin : (pinTargetStaff?.pin || '1111')}</span>
                                  </div>

                                  {/* Verify CTA */}
                                  <div className="pt-1 sm:pt-2 space-y-1.5">
                                    <button
                                      type="button"
                                      disabled={pinInput.length !== 4}
                                      onClick={handleVerifyAndExecutePin}
                                      className={`w-full py-2.5 sm:py-3 rounded-xl sm:rounded-2xl font-black text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98 ${pinInput.length === 4
                                        ? 'bg-[#176B65] hover:bg-[#125550] text-white shadow-teal-900/20'
                                        : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                                        }`}
                                    >
                                      <Check className="w-4 h-4" />
                                      <span>Confirm PIN & Execute</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setStaffPinModalOpen(false)}
                                      className="w-full py-1 rounded-xl text-slate-400 hover:text-slate-600 text-xs font-bold transition-colors cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </motion.div>
                              </div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* MODAL 18: ADD / MANAGE STAFF OPERATOR STUDIO (BRD FR-711) */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {staffManageModalOpen && (
                              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
                                <motion.div
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  onClick={() => setStaffManageModalOpen(false)}
                                  className="fixed inset-0"
                                />

                                <motion.div
                                  initial={{ scale: 0.95, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  exit={{ scale: 0.95, opacity: 0 }}
                                  className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-3xl p-6 shadow-2xl border border-[#DCE9E3] space-y-5 z-10"
                                >
                                  <div className="flex items-center justify-between border-b border-[#DCE9E3] pb-3">
                                    <div className="flex items-center gap-2">
                                      <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 text-[#176B65] flex items-center justify-center">
                                        <BadgeCheck className="w-5 h-5 text-[#176B65]" />
                                      </div>
                                      <div>
                                        <h3 className="font-black text-base text-[#283B3D]">Staff Operators & PIN Credentials</h3>
                                        <p className="text-xs text-[#283B3D]/70 font-semibold">
                                          Manage operator roster, assign custom 4-digit PINs, and configure store Master PIN
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      onClick={() => setStaffManageModalOpen(false)}
                                      className="text-slate-400 hover:text-slate-600 cursor-pointer"
                                    >
                                      <X className="w-5 h-5" />
                                    </button>
                                  </div>

                                  {/* Form to Register New Staff Operator */}
                                  <div className="p-4 rounded-2xl bg-[#F3F1E9]/60 border border-[#DCE9E3] space-y-3">
                                    <h4 className="text-xs font-black uppercase text-[#176B65] tracking-wider flex items-center gap-1.5">
                                      <UserPlus className="w-4 h-4" />
                                      <span>Register New Staff Operator</span>
                                    </h4>

                                    <form onSubmit={handleAddStaffMember} className="space-y-3">
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                          <label className="block text-[11px] font-bold text-[#283B3D]">Operator Name *</label>
                                          <input
                                            type="text"
                                            placeholder="e.g. Rahul Sharma"
                                            value={newStaffName}
                                            onChange={(e) => setNewStaffName(e.target.value)}
                                            required
                                            className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>

                                        <div className="space-y-1">
                                          <label className="block text-[11px] font-bold text-[#283B3D]">Role / Station *</label>
                                          <input
                                            type="text"
                                            placeholder="e.g. Senior Stylist / Cashier / Doctor"
                                            value={newStaffRole}
                                            onChange={(e) => setNewStaffRole(e.target.value)}
                                            className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>

                                        <div className="space-y-1">
                                          <label className="block text-[11px] font-bold text-[#283B3D]">Contact Phone (Optional)</label>
                                          <input
                                            type="tel"
                                            maxLength={10}
                                            placeholder="e.g. 9876543210"
                                            value={newStaffPhone}
                                            onChange={(e) => setNewStaffPhone(e.target.value.replace(/\D/g, ''))}
                                            className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>

                                        <div className="space-y-1">
                                          <label className="block text-[11px] font-bold text-[#283B3D]">4-Digit Quick Login PIN *</label>
                                          <input
                                            type="password"
                                            maxLength={4}
                                            placeholder="e.g. 1234"
                                            value={newStaffPin}
                                            onChange={(e) => setNewStaffPin(e.target.value.replace(/\D/g, ''))}
                                            className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-mono font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                          />
                                        </div>

                                        <div className="space-y-1 sm:col-span-2">
                                          <label className="block text-[11px] font-bold text-[#283B3D]">Assign Chair / Station</label>
                                          <select
                                            value={newStaffStationId}
                                            onChange={(e) => setNewStaffStationId(e.target.value)}
                                            className="w-full bg-white border border-[#DCE9E3] rounded-xl px-3 py-2 text-xs font-bold text-[#283B3D] focus:outline-none focus:border-[#176B65] cursor-pointer"
                                          >
                                            <option value="AUTO">Auto-Assign Free Chair (or Create Chair {stationsList.length + 1})</option>
                                            {stationsList.map(st => (
                                              <option key={st.id} value={st.id}>
                                                {st.name}{st.staffName ? ` (Current: ${st.staffName})` : ' (Available)'}
                                              </option>
                                            ))}
                                            <option value="NEW">+ Create New Chair (Chair {stationsList.length + 1})</option>
                                            <option value="NONE">Do Not Assign Chair Yet</option>
                                          </select>
                                        </div>
                                      </div>

                                      <button
                                        type="submit"
                                        className="w-full py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white text-xs font-black shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                                      >
                                        <Plus className="w-4 h-4" />
                                        <span>Add Operator to Roster</span>
                                      </button>
                                    </form>
                                  </div>

                                  {/* Owner Master PIN Settings */}
                                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                                    <div>
                                      <span className="font-bold text-[#283B3D] block">Store Owner Master PIN</span>
                                      <span className="text-[11px] text-slate-500">Overrides all terminals and unlocks manager mode</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="text"
                                        maxLength={4}
                                        value={ownerMasterPin}
                                        onChange={(e) => {
                                          const clean = e.target.value.replace(/\D/g, '').slice(0, 4);
                                          saveOwnerPin(clean);
                                        }}
                                        className="w-20 bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono font-bold text-center text-[#283B3D]"
                                      />
                                      <span className="text-[11px] text-emerald-700 font-bold bg-emerald-100 px-2 py-1 rounded-md">Saved</span>
                                    </div>
                                  </div>

                                  {/* Current Staff Operators Table */}
                                  <div className="space-y-2">
                                    <h4 className="text-xs font-black uppercase text-[#283B3D] tracking-wider">
                                      Active Staff Directory ({staffList.length})
                                    </h4>

                                    <div className="border border-[#DCE9E3] rounded-2xl overflow-hidden divide-y divide-[#DCE9E3]">
                                      {staffList.map((st) => (
                                        <div key={st.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-[#F3F1E9]/40 transition-colors">
                                          <div className="flex items-center gap-3">
                                            <div className="w-9 h-9 rounded-xl bg-teal-100 text-[#176B65] font-black text-xs flex items-center justify-center">
                                              {st.name.slice(0, 2).toUpperCase()}
                                            </div>
                                            <div>
                                              <div className="flex items-center gap-2">
                                                <span className="font-black text-xs text-[#283B3D]">{st.name}</span>
                                                <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md font-semibold">
                                                  {st.role}
                                                </span>
                                              </div>
                                              <p className="text-[11px] text-slate-400 mt-0.5">
                                                Phone: {st.phone || 'Offline'} • PIN: <span className="font-mono font-bold text-[#176B65]">{st.pin}</span> • Served: {st.servedCountToday || 0}
                                              </p>
                                            </div>
                                          </div>

                                          <div className="flex items-center gap-2">
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteStaffMember(st.id)}
                                              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                              title="Remove operator"
                                            >
                                              <Trash2 className="w-4 h-4" />
                                            </button>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>

                                  <div className="pt-2">
                                    <button
                                      type="button"
                                      onClick={() => setStaffManageModalOpen(false)}
                                      className="w-full py-3 rounded-2xl bg-[#F3F1E9] hover:bg-[#DCE9E3] text-[#283B3D] text-xs font-black transition-colors cursor-pointer text-center"
                                    >
                                      Done
                                    </button>
                                  </div>
                                </motion.div>
                              </div>
                            )}
                          </AnimatePresence>

                          {/* ========================================================= */}
                          {/* FULL-PAGE CUSTOMER REVIEW & FEEDBACK DETAILS VIEW          */}
                          {/* ========================================================= */}
                          <AnimatePresence>
                            {customerReviewModalOpen && selectedCustomerForReview && (
                              <motion.div
                                initial={{ opacity: 0, y: 16 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: 16 }}
                                className="fixed inset-0 z-50 bg-[#FAF8F5] text-[#283B3D] overflow-y-auto no-scrollbar"
                              >
                                {/* Sticky Full-Page Header */}
                                <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#DCE9E3] px-4 sm:px-6 lg:px-8 py-4 shadow-2xs">
                                  <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-[#176B65] to-[#283B3D] text-white flex items-center justify-center font-bold text-base sm:text-lg shadow-sm shrink-0">
                                        {selectedCustomerForReview.customerName?.charAt(0) || 'C'}
                                      </div>
                                      <div className="min-w-0">
                                        <h3 className="font-black text-base sm:text-lg text-[#283B3D] flex items-center gap-2 flex-wrap">
                                          <span className="truncate">{selectedCustomerForReview.customerName}</span>
                                          <span className="text-xs font-mono font-bold bg-[#F3F1E9] text-[#176B65] px-2 py-0.5 rounded-md border border-[#DCE9E3]">
                                            {selectedCustomerForReview.tokenNumber || selectedCustomerForReview.displayToken}
                                          </span>
                                        </h3>
                                        <p className="text-xs text-slate-500 font-medium truncate">
                                          {selectedCustomerForReview.customerPhone && selectedCustomerForReview.customerPhone !== 'Offline'
                                            ? (selectedCustomerForReview.customerPhone.startsWith('+') ? selectedCustomerForReview.customerPhone : `+91 ${selectedCustomerForReview.customerPhone}`)
                                            : 'Walk-in / In-Store Customer'}
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setCustomerReviewModalOpen(false)}
                                      className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                      aria-label="Close"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                <div className="max-w-3xl mx-auto p-4 sm:p-6 lg:p-8">
                                  <div className="bg-white rounded-3xl p-5 sm:p-7 border border-[#DCE9E3] shadow-xs space-y-5">

                                  {/* Service & Visit Info Summary */}
                                  <div className="grid grid-cols-3 gap-2 bg-[#F3F1E9]/70 p-3.5 rounded-2xl border border-[#DCE9E3] text-center text-xs">
                                    <div>
                                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Service</span>
                                      <span className="font-bold text-[#283B3D] truncate block mt-0.5" title={selectedCustomerForReview.serviceBreakdown || selectedCustomerForReview.service}>
                                        {selectedCustomerForReview.serviceBreakdown || selectedCustomerForReview.service || 'General'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Bill Paid</span>
                                      <span className="font-bold text-emerald-700 block mt-0.5">
                                        ₹{selectedCustomerForReview.amount || 0}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Status</span>
                                      <span className="font-bold text-[#176B65] block mt-0.5">
                                        {selectedCustomerForReview.status || 'VISITED'}
                                      </span>
                                    </div>
                                  </div>

                                  {/* Review Card Section */}
                                  {(() => {
                                    const review = selectedCustomerForReview.review || findCustomerReview(selectedCustomerForReview);
                                    if (review) {
                                      return (
                                        <div className="space-y-4">
                                          {/* Rating Box */}
                                          <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-50 to-orange-50/50 border border-amber-200 space-y-3">
                                            <div className="flex items-center justify-between">
                                              <div className="flex items-center gap-1.5">
                                                {[1, 2, 3, 4, 5].map((s) => (
                                                  <Star
                                                    key={s}
                                                    className={`w-5 h-5 ${s <= review.rating
                                                      ? 'fill-amber-400 text-amber-500'
                                                      : 'fill-slate-200 text-slate-300'
                                                      }`}
                                                  />
                                                ))}
                                                <span className="text-base font-black text-amber-900 ml-1.5">
                                                  {Number(review.rating || 0).toFixed(1)} / 5
                                                </span>
                                              </div>
                                              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                Verified Review
                                              </span>
                                            </div>

                                            {/* Customer Comment */}
                                            <div className="p-3 bg-white rounded-xl border border-amber-200/60 text-xs sm:text-sm text-[#283B3D] font-medium leading-relaxed italic">
                                              &ldquo;{review.comment || review.text}&rdquo;
                                            </div>

                                            {/* Tags */}
                                            {review.tags && review.tags.length > 0 && (
                                              <div className="flex flex-wrap gap-1.5">
                                                {review.tags.map((tag, idx) => (
                                                  <span
                                                    key={idx}
                                                    className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-white text-slate-700 border border-amber-200"
                                                  >
                                                    ✓ {tag}
                                                  </span>
                                                ))}
                                              </div>
                                            )}

                                            <div className="text-[11px] text-slate-400 font-medium">
                                              Submitted: {review.date || 'Recently'}
                                            </div>
                                          </div>

                                          {/* Official Merchant Reply Section */}
                                          <div className="p-4 rounded-2xl bg-[#F3F1E9]/80 border border-[#DCE9E3] space-y-3">
                                            <div className="flex items-center justify-between">
                                              <span className="text-xs font-bold text-[#176B65] flex items-center gap-1.5">
                                                <MessageSquare className="w-3.5 h-3.5" />
                                                <span>Shopkeeper Official Reply</span>
                                              </span>
                                              {review.merchantReply && (
                                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">
                                                  Replied
                                                </span>
                                              )}
                                            </div>

                                            {/* Thread Replies List */}
                                            {Array.isArray(review.replies) && review.replies.length > 0 ? (
                                              <div className="space-y-1.5">
                                                {review.replies.map((rep, rIdx) => {
                                                  const isMerch = rep.role === 'MERCHANT';
                                                  return (
                                                    <div
                                                      key={rep.id || rIdx}
                                                      className={`p-2.5 rounded-xl text-xs space-y-0.5 border ${isMerch
                                                        ? 'bg-white border-[#DCE9E3] text-[#283B3D]'
                                                        : 'bg-amber-50/80 border-amber-200 text-amber-950'
                                                        }`}
                                                    >
                                                      <div className="flex items-center justify-between text-[10px]">
                                                        <span className="font-bold flex items-center gap-1">
                                                          {isMerch ? '🏪 ' + (rep.authorName || 'Shopkeeper') : '👤 ' + (rep.authorName || 'Customer')}
                                                          <span className="text-[9px] font-normal opacity-70">
                                                            ({isMerch ? 'Shopkeeper' : 'Customer'})
                                                          </span>
                                                        </span>
                                                        <span className="text-[9px] text-slate-400 font-medium">
                                                          {rep.date || (rep.createdAt ? new Date(rep.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '')}
                                                        </span>
                                                      </div>
                                                      <p className="font-semibold text-[11px] leading-relaxed">{rep.text}</p>
                                                    </div>
                                                  );
                                                })}
                                              </div>
                                            ) : review.merchantReply ? (
                                              <div className="p-3 bg-white rounded-xl border border-[#DCE9E3] text-xs text-[#283B3D] space-y-1">
                                                <p className="font-semibold">{review.merchantReply}</p>
                                                <span className="text-[10px] text-slate-400 block">{review.replyDate || review.merchantReplyDate || 'Posted'}</span>
                                              </div>
                                            ) : null}

                                            {/* Reply Form */}
                                            <form onSubmit={handleSubmitReplyFromModal} className="space-y-2">
                                              <textarea
                                                value={customerReviewReplyText}
                                                onChange={(e) => setCustomerReviewReplyText(e.target.value)}
                                                placeholder={review.merchantReply ? "Update your reply..." : "Write an official response to the customer's review (e.g. Thank you for visiting us!)..."}
                                                rows={2}
                                                className="w-full p-2.5 bg-white border border-[#DCE9E3] rounded-xl text-xs font-semibold text-[#283B3D] focus:outline-none focus:border-[#176B65]"
                                              />
                                              <button
                                                type="submit"
                                                disabled={customerReviewReplySubmitting || !customerReviewReplyText.trim()}
                                                className="w-full py-2.5 rounded-xl bg-[#176B65] hover:bg-[#125550] text-white font-bold text-xs transition-all shadow-xs disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                                              >
                                                <Reply className="w-3.5 h-3.5" />
                                                <span>{customerReviewReplySubmitting ? 'Posting Reply...' : (review.merchantReply ? 'Update Official Reply' : 'Post Official Reply')}</span>
                                              </button>
                                            </form>
                                          </div>
                                        </div>
                                      );
                                    } else {
                                      return (
                                        <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-4">
                                          <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto text-xl">
                                            ⭐
                                          </div>
                                          <div className="space-y-1">
                                            <h4 className="font-bold text-sm text-[#283B3D]">Customer Has Not Submitted a Review Yet</h4>
                                            <p className="text-xs text-slate-500 font-medium">
                                              This customer has not submitted a rating or feedback after completing their visit yet.
                                            </p>
                                          </div>

                                          {/* WhatsApp Feedback Reminder Option */}
                                          {selectedCustomerForReview.customerPhone && selectedCustomerForReview.customerPhone !== 'Offline' && (
                                            <a
                                              href={`https://wa.me/91${selectedCustomerForReview.customerPhone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                                                `Hello ${selectedCustomerForReview.customerName}! Thank you for visiting ${activeShop?.name || 'our store'}. Please take 1 minute to share your review and rating: ${typeof window !== 'undefined' ? window.location.origin : ''}/tokens`
                                              )}`}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-white font-bold text-xs shadow-xs transition-all cursor-pointer"
                                            >
                                              <Send className="w-3.5 h-3.5" />
                                              <span>Request Rating via WhatsApp</span>
                                            </a>
                                          )}
                                        </div>
                                      );
                                    }
                                  })()}

                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                        </div>
                        );
}
