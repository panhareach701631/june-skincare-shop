import React from 'react';
import { Link } from 'react-router-dom';
import { Leaf, ShieldCheck, Sparkles, Send, ArrowRight } from 'lucide-react';
import PageTransition from '../components/common/PageTransition';

const HIGHLIGHTS = [
  {
    icon: ShieldCheck,
    title: '100% Authentic',
    description: 'Sourced directly from trusted distributors and stored with care.',
    badgeBg: 'bg-[#DCE8DC]',
  },
  {
    icon: Send,
    title: 'Telegram Updates',
    description: 'Instant product photos and live delivery status in your chat.',
    badgeBg: 'bg-[#F3E9E5]',
  },
  {
    icon: Leaf,
    title: 'Gentle Formulas',
    description: 'Everyday cleansers, lotions, serums, and sunscreens for all skin types.',
    badgeBg: 'bg-[#DCE8DC]',
  },
  {
    icon: Sparkles,
    title: 'Easy Guest Shop',
    description: 'No sign-up needed — fast checkout with COD or KHQR transfer.',
    badgeBg: 'bg-[#F3E9E5]',
  },
];

export default function AboutPage() {
  return (
    <PageTransition>
      <div className="mx-auto max-w-6xl space-y-6 px-3.5 py-5 sm:space-y-10 sm:px-6 sm:py-10">
        {/* Compact Mobile-Friendly Hero Card */}
        <section className="overflow-hidden rounded-3xl border border-[#ECE4DF] bg-[#F3E9E5] p-5 sm:p-10">
          <div className="grid items-center gap-6 lg:grid-cols-12 lg:gap-10">
            <div className="space-y-3 sm:space-y-4 lg:col-span-7">
              <span className="inline-block rounded-full bg-[#DCE8DC] px-3 py-1 text-xs font-semibold text-[#333A34]">
                About June Skincare Shop
              </span>
              <h1 className="font-display text-2xl font-bold leading-snug text-[#333A34] sm:text-4xl">
                Everyday skincare made simple, honest, and friendly.
              </h1>
              <p className="text-xs leading-relaxed text-[#77716F] sm:text-base">
                June Skincare Shop was created to make authentic, skin-loving care effortless to
                browse and order — without complicated routines or forced account sign-ups.
              </p>
              <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap">
                <Link
                  to="/shop"
                  className="tap-scale inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#D17E8A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#BF6C78]"
                >
                  Browse Products
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link to="/contact" className="btn-secondary">
                  Contact Us
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5">
              <img
                src="/images/hero-banner.jpg"
                alt="June Skincare Shop curated collection"
                className="aspect-[16/10] w-full rounded-2xl border border-[#ECE4DF] bg-white object-cover shadow-card sm:aspect-[4/3]"
              />
            </div>
          </div>
        </section>

        {/* 2-Column Highlight Cards on Mobile, 4-Column on Desktop */}
        <section>
          <div className="mb-3.5 sm:mb-5">
            <h2 className="font-display text-lg font-bold text-[#333A34] sm:text-2xl">
              Why Shop With Us
            </h2>
            <p className="text-xs text-[#77716F] sm:text-sm">
              Selected for humid tropical weather, sensitive skin, and personal customer care.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex flex-col rounded-2xl border border-[#ECE4DF] bg-white p-3.5 shadow-card sm:p-5"
                >
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-xl text-[#333A34] sm:h-10 sm:w-10 ${item.badgeBg}`}
                  >
                    <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                  </span>
                  <h3 className="mt-3 font-display text-sm font-bold text-[#333A34] sm:text-base">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#77716F]">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Clean Care Promise Card */}
        <section className="rounded-2xl border border-[#ECE4DF] bg-white p-5 shadow-card sm:p-8">
          <div className="grid gap-4 sm:grid-cols-12 sm:items-center">
            <div className="space-y-2 sm:col-span-8">
              <h2 className="font-display text-lg font-bold text-[#333A34] sm:text-xl">
                Carefully chosen for your daily routine
              </h2>
              <p className="text-xs leading-relaxed text-[#77716F] sm:text-sm">
                From gentle pH-balanced cleansers and brightening multi-vitamin body lotions to
                lightweight UV sun serums, every product in our shop is hand-picked for comfort,
                clarity, and visible glow.
              </p>
            </div>
            <div className="sm:col-span-4 sm:text-right">
              <Link to="/track" className="btn-primary w-full sm:w-auto">
                Track Existing Order
              </Link>
            </div>
          </div>
        </section>
      </div>
    </PageTransition>
  );
}
