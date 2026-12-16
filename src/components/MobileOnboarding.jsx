"use client";

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, MapPin, Ticket, Clock, Sparkles } from 'lucide-react';
import OfficialBrandLogo from './OfficialBrandLogo';

const SLIDES = [
  {
    id: 'discover',
    badge: 'Live Local Discovery',
    title: 'Find Nearby Shops Instantly',
    subtitle: 'Detect your live location and explore verified salons, clinics & stores around you with real-time wait times.',
    image: '/images/person-phone.jpg',
    icon: MapPin,
    accent: 'from-emerald-400 to-teal-300'
  },
  {
    id: 'book',
    badge: 'Zero Paperwork',
    title: 'Book Your Digital Token',
    subtitle: 'Choose your services, book for yourself or a group in seconds, and get your live queue number on your phone.',
    image: '/images/salon.jpg',
    icon: Ticket,
    accent: 'from-amber-300 to-orange-300'
  },
  {
    id: 'track',
    badge: 'Live Queue Sync',
    title: 'Skip the Line, Arrive on Time',
    subtitle: 'Watch people ahead and chair timers count down live — walk in right when your turn is ready.',
    image: '/images/merchant-store.jpg',
    icon: Clock,
    accent: 'from-teal-300 to-cyan-300'
  }
];

export default function MobileOnboarding() {
  const [visible, setVisible] = useState(false);
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isLoggedIn = localStorage.getItem('ak_logged_in') === 'true' && Boolean(localStorage.getItem('ak_token'));
    const dismissedThisSession = sessionStorage.getItem('ak_onboarding_dismissed_session') === 'true';
    const isMobile = window.innerWidth < 768;
    if (!isLoggedIn && !dismissedThisSession && isMobile) {
      setVisible(true);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  const finishOnboarding = () => {
    try {
      sessionStorage.setItem('ak_onboarding_dismissed_session', 'true');
    } catch (e) { }
    document.body.style.overflow = '';
    setVisible(false);
  };

  const handleNext = () => {
    if (index < SLIDES.length - 1) {
      setDirection(1);
      setIndex((prev) => prev + 1);
    } else {
      finishOnboarding();
    }
  };

  const handlePrev = () => {
    if (index > 0) {
      setDirection(-1);
      setIndex((prev) => prev - 1);
    }
  };

  if (!visible) return null;

  const slide = SLIDES[index];
  const IconComp = slide.icon;

  return (
    <div className="fixed inset-0 w-full h-[100dvh] min-h-[100svh] !m-0 z-[120] md:hidden bg-[#061413] text-white flex flex-col justify-between overflow-hidden select-none">
      {/* Full-Screen Animated Background Image */}
      <AnimatePresence mode="wait" custom={direction}>
        <motion.div
          key={slide.id}
          custom={direction}
          initial={{ opacity: 0, scale: 1.08 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.55, ease: 'easeOut' }}
          className="absolute inset-0"
        >
          <img
            src={slide.image}
            alt={slide.title}
            className="w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#081917]/65 via-[#081917]/55 to-[#061413]/95" />
        </motion.div>
      </AnimatePresence>

      {/* Top Bar: Brand + Skip */}
      <div className="relative z-10 flex items-center justify-between px-5 pt-6">
        <div className="bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-2xl shadow-lg">
          <OfficialBrandLogo size="sm" />
        </div>
        <button
          type="button"
          onClick={finishOnboarding}
          className="px-3.5 py-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-xs font-bold text-white/90 hover:bg-white/25 cursor-pointer"
        >
          Skip
        </button>
      </div>

      {/* Bottom Interactive Content + Swipe Area */}
      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.2}
        onDragEnd={(_, info) => {
          if (info.offset.x < -50) handleNext();
          else if (info.offset.x > 50) handlePrev();
        }}
        className="relative z-10 px-6 pb-8 pt-6 space-y-6"
      >
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={slide.id}
            initial={{ opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="space-y-3"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/15 backdrop-blur-md border border-white/20">
              <IconComp className="w-3.5 h-3.5 text-[#F2A15A]" />
              <span className="text-[11px] font-black uppercase tracking-wider text-emerald-200">
                {slide.badge}
              </span>
            </div>

            <h1 className={`text-3xl font-black leading-tight bg-gradient-to-r ${slide.accent} bg-clip-text text-transparent`}>
              {slide.title}
            </h1>

            <p className="text-sm text-white/85 font-medium leading-relaxed">
              {slide.subtitle}
            </p>
          </motion.div>
        </AnimatePresence>

        {/* Progress Dots + Next / Get Started CTA */}
        <div className="flex items-center justify-between gap-4 pt-2">
          <div className="flex items-center gap-2">
            {SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setDirection(idx > index ? 1 : -1);
                  setIndex(idx);
                }}
                aria-label={`Slide ${idx + 1}`}
                className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                  idx === index ? 'w-7 bg-[#F2A15A]' : 'w-2 bg-white/35'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={handleNext}
            className="px-6 py-3.5 rounded-2xl bg-[#176B65] hover:bg-[#125550] text-white text-sm font-black shadow-xl border border-emerald-400/30 flex items-center gap-2 cursor-pointer active:scale-95 transition-transform"
          >
            <span>{index === SLIDES.length - 1 ? 'Get Started' : 'Next'}</span>
            {index === SLIDES.length - 1 ? (
              <Sparkles className="w-4 h-4 text-[#F2A15A]" />
            ) : (
              <ArrowRight className="w-4 h-4 text-[#F2A15A]" />
            )}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
