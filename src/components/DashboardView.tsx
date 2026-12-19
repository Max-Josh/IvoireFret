import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  CreditCard,
  MapPin,
  Package,
  RefreshCw,
  ShieldCheck,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatXof, LOGISTIC_LABELS, statusTextColor } from '../lib/api.ts';
import type { AuthUser, WorkspaceTab } from '../types.ts';
import { APP_IMAGES, SafeImage } from './InfoMediaBanner.tsx';

interface DashboardViewProps {
  user: AuthUser;
  onNavigate: (tab: WorkspaceTab) => void;
}

const STATUS_PALETTE: Record<string, string> = {
  STORED: '#4F46E5',
  IN_TRANSIT: '#EA580C',
  HANDED_TO_PARTNER: '#D97706',
  OUT_FOR_DELIVERY: '#0284C7',
  DELIVERED: '#059669',
  RECEIVED_AT_AGENCY: '#0D9488',
  ARRIVED_AT_DESTINATION: '#10B981',
  DELIVERY_FAILED: '#E11D48',
  REGISTERED: '#64748B',
};

const CATEGORY_BAR_COLORS = ['bg-indigo-600', 'bg-sky-600', 'bg-emerald-600', 'bg-orange-600', 'bg-teal-600', 'bg-amber-600'];

function AnimatedCounter({ value, suffix = '' }: { value: number; suffix?: string }) {
  const safeTarget = Number.isFinite(Number(value)) ? Number(value) : 0;
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const start = 0;
    const duration = 550;
    const startTime = performance.now();
    let raf = 0;

    function tick(now: number) {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(start + (safeTarget - start) * eased));
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      }
    }
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [safeTarget]);

  return (
    <span className="font-mono tabular-nums">
      {new Intl.NumberFormat('fr-FR').format(display)}
      {suffix}
    </span>
  );
}

export function DashboardView({ user, onNavigate }: DashboardViewProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeSegment, setActiveSegment] = useState<string | null>(null);

  async function loadDashboard() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/dashboard');
      setData(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="lg:col-span-6 h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
    );
  }

  const canAccess = (tab: WorkspaceTab) =>
    !Array.isArray(user.allowed_menus) || user.allowed_menus.includes(tab);

  const m = data.metrics;
  const statusList: any[] = data.statusBreakdown || [];
  const totalStatusCount = statusList.reduce((acc, s) => acc + s.count, 0) || 1;

  // Build SVG Donut arcs
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let cumulativePercent = 0;
  const donutSegments = statusList.map((item: any) => {
    const pct = item.count / totalStatusCount;
    const strokeDasharray = `${pct * circumference} ${circumference}`;
    const strokeDashoffset = -cumulativePercent * circumference;
    cumulativePercent += pct;
    return {
      ...item,
      pct: Math.round(pct * 100),
      color: STATUS_PALETTE[item.status] || '#64748b',
      strokeDasharray,
      strokeDashoffset,
    };
  });

  const maxRoutePkgs = Math.max(1, ...(data.routeBreakdown || []).map((r: any) => r.packages_count));
  const maxCatPkgs = Math.max(1, ...(data.categoryBreakdown || []).map((c: any) => c.count));

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-950 text-white rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border border-slate-800"
      >
        <div>
          <p className="text-xs font-medium text-orange-300">
            Tableau de bord analytique · {user.roles.join(', ')} ·{' '}
            {user.account_type === 'PARTNER'
              ? 'Portail Partenaire Transporteur'
              : user.account_type === 'CUSTOMER'
              ? 'Espace Client'
              : 'Supervision Opérations & Statistiques'}
          </p>
          <h1 className="text-xl font-bold text-white mt-1">
            Bonjour, {user.first_name} {user.last_name}
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-100 bg-white/10 border border-white/15 hover:bg-white/20 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualiser</span>
          </button>
          {user.account_type === 'INTERNAL' && canAccess('shipments') && (
            <button
              type="button"
              onClick={() => onNavigate('shipments')}
              className="px-4 py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Nouvelle expédition
            </button>
          )}
        </div>
      </motion.div>

      {/* Primary KPI Row (4 cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <motion.button
          type="button"
          disabled={!canAccess('packages')}
          onClick={() => canAccess('packages') && onNavigate('packages')}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.04 }}
          className={`text-left bg-white border border-slate-200 rounded-xl p-5 transition-colors ${canAccess('packages') ? 'hover:border-orange-300 cursor-pointer' : 'cursor-default'}`}
        >
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium">Volume total de colis</span>
            <span className="w-8 h-8 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
              <Package className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2">
            <AnimatedCounter value={m.totalPackages} />
          </div>
          <div className="text-xs text-orange-700 mt-1 font-mono tabular-nums">
            {m.totalShipments} expéditions · {m.totalWeightKg} kg cumulés
          </div>
        </motion.button>

        <motion.button
          type="button"
          disabled={!canAccess('transport')}
          onClick={() => canAccess('transport') && onNavigate('transport')}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.08 }}
          className={`text-left bg-white border border-slate-200 rounded-xl p-5 transition-colors ${canAccess('transport') ? 'hover:border-amber-300 cursor-pointer' : 'cursor-default'}`}
        >
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium">Acheminement & Stock</span>
            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <Truck className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold text-amber-700 mt-2">
            <AnimatedCounter value={m.inTransitCount + m.storedCount} />
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {m.inTransitCount} en transit · {m.storedCount} en entrepôt · {m.activeManifests} bordereau(x)
          </div>
        </motion.button>

        <motion.button
          type="button"
          disabled={!canAccess(user.account_type === 'INTERNAL' ? 'deliveries' : 'packages')}
          onClick={() => {
            const target = user.account_type === 'INTERNAL' ? 'deliveries' : 'packages';
            if (canAccess(target)) onNavigate(target);
          }}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.12 }}
          className={`text-left bg-white border border-slate-200 rounded-xl p-5 transition-colors ${canAccess(user.account_type === 'INTERNAL' ? 'deliveries' : 'packages') ? 'hover:border-emerald-300 cursor-pointer' : 'cursor-default'}`}
        >
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium">Livraisons & Preuves OTP</span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-2">
            <AnimatedCounter value={m.deliveredCount} />
          </div>
          <div className="text-xs text-emerald-700 mt-1 font-mono tabular-nums">
            {m.outForDeliveryCount} en cours · {m.otp_verified_count} OTP validé(s) · {m.failed_attempts_count} échec(s)
          </div>
        </motion.button>

        {user.account_type !== 'PARTNER' ? (
          <motion.button
            type="button"
            disabled={!canAccess('finance')}
            onClick={() => canAccess('finance') && onNavigate('finance')}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.16 }}
            className={`text-left bg-white border border-slate-200 rounded-xl p-5 transition-colors ${canAccess('finance') ? 'hover:border-sky-300 cursor-pointer' : 'cursor-default'}`}
          >
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-medium">Chiffre d&apos;affaires facturé</span>
              <span className="w-8 h-8 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold text-sky-900 mt-2">
              <AnimatedCounter value={m.totalBilledXof} suffix=" XOF" />
            </div>
            <div className="text-xs text-emerald-700 font-mono tabular-nums mt-1">
              Encaissé : {formatXof(m.totalPaidXof)} ({m.collectionRatePercent}%)
            </div>
          </motion.button>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.16 }}
            className="bg-white border border-slate-200 rounded-xl p-5"
          >
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-medium">Bordereaux actifs</span>
              <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </span>
            </div>
            <div className="text-2xl font-bold text-indigo-900 mt-2">
              <AnimatedCounter value={m.activeManifests} />
            </div>
            <div className="text-xs text-slate-500 mt-1">Périmètre isolé transporteur</div>
          </motion.div>
        )}
      </div>

      {/* Analytics Visuals Grid: Donut Status + Financial/Corridor Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Donut Chart: Package Logistic Status Distribution */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.15 }}
          className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Répartition des colis par étape logistique</h2>
              <p className="text-xs text-slate-500">Survolez un segment pour inspecter le détail</p>
            </div>
            {canAccess('packages') && (
              <button
                type="button"
                onClick={() => onNavigate('packages')}
                className="text-xs font-medium text-slate-700 hover:text-slate-900 underline cursor-pointer"
              >
                Explorer
              </button>
            )}
          </div>

          {donutSegments.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">Aucun colis enregistré dans ce périmètre pour le moment.</div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-8">
              <div className="relative w-40 h-40 shrink-0 flex items-center justify-center">
                <svg viewBox="0 0 150 150" className="w-full h-full -rotate-90">
                  <circle cx="75" cy="75" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="18" />
                  {donutSegments.map(seg => (
                    <motion.circle
                      key={seg.status}
                      cx="75"
                      cy="75"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={activeSegment === seg.status ? 22 : 18}
                      strokeDasharray={seg.strokeDasharray}
                      strokeDashoffset={seg.strokeDashoffset}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.45 }}
                      onMouseEnter={() => setActiveSegment(seg.status)}
                      onMouseLeave={() => setActiveSegment(null)}
                      className="cursor-pointer transition-all"
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                  <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {activeSegment
                      ? donutSegments.find(s => s.status === activeSegment)?.count || 0
                      : m.totalPackages}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {activeSegment ? 'colis ciblés' : 'colis total'}
                  </span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2.5">
                {donutSegments.map(seg => (
                  <div
                    key={seg.status}
                    onMouseEnter={() => setActiveSegment(seg.status)}
                    onMouseLeave={() => setActiveSegment(null)}
                    className={`flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg transition-colors ${
                      activeSegment === seg.status ? 'bg-slate-100' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: seg.color }} />
                      <span className="text-slate-700 font-medium truncate">
                        {LOGISTIC_LABELS[seg.status] || seg.status}
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-900 shrink-0">
                      {seg.count} <span className="text-slate-400">({seg.pct}%) · {seg.weight_kg} kg</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </motion.div>

        {/* Corridors & Categories Bar Charts */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.2 }}
          className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-6"
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-orange-600" />
                <h2 className="text-sm font-bold text-slate-900">Flux par corridor inter-urbain</h2>
              </div>
              <span className="text-xs font-mono text-orange-700">{data.routeBreakdown?.length || 0} liaisons</span>
            </div>
            <div className="space-y-3">
              {(data.routeBreakdown || []).length === 0 ? (
                <p className="text-xs text-slate-500">Aucun flux corridor enregistré.</p>
              ) : (
                (data.routeBreakdown || []).map((route: any) => {
                  const widthPct = Math.round((route.packages_count / maxRoutePkgs) * 100);
                  return (
                    <div key={route.route_name} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-800">{route.route_name}</span>
                        <span className="font-mono tabular-nums text-slate-600">
                          {route.packages_count} colis · {route.weight_kg} kg
                        </span>
                      </div>
                      <div className="h-2 bg-orange-100/70 rounded-full overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${widthPct}%` }}
                          transition={{ duration: 0.6, ease: 'easeOut' }}
                          className="h-full bg-gradient-to-r from-orange-600 to-amber-500 rounded-full"
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold text-slate-700 mb-3">Répartition par catégorie configurable</h3>
            <div className="space-y-2.5">
              {(data.categoryBreakdown || []).map((cat: any, idx: number) => {
                const widthPct = Math.round((cat.count / maxCatPkgs) * 100);
                const barColor = CATEGORY_BAR_COLORS[idx % CATEGORY_BAR_COLORS.length];
                return (
                  <div key={cat.code} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-700">
                        <span className="font-mono text-indigo-700 font-medium">{cat.code}</span> · {cat.name}
                      </span>
                      <span className="font-mono tabular-nums text-slate-900">
                        {cat.count} colis ({cat.weight_kg} kg)
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${widthPct}%` }}
                        transition={{ duration: 0.6, ease: 'easeOut' }}
                        className={`h-full ${barColor} rounded-full`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </motion.div>
      </div>

      {/* Second Analytics Row: Warehouse Capacity + Finance & Payment Channels */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {user.account_type === 'INTERNAL' && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.24 }}
            className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Boxes className="w-4 h-4 text-indigo-600" />
                <h2 className="text-sm font-bold text-slate-900">Occupation des entrepôts & emplacements</h2>
              </div>
              {canAccess('warehouse') && (
                <button
                  type="button"
                  onClick={() => onNavigate('warehouse')}
                  className="text-xs font-medium text-indigo-700 hover:text-indigo-900 underline cursor-pointer"
                >
                  Gérer le stock
                </button>
              )}
            </div>
            <div className="space-y-3.5">
              {(data.warehouseStats || []).length === 0 ? (
                <p className="text-xs text-slate-500">Aucun entrepôt rattaché à votre périmètre.</p>
              ) : (
                (data.warehouseStats || []).map((wh: any) => {
                  const cap = wh.total_capacity || 1;
                  const occPct = Math.min(100, Math.round((wh.used_capacity / cap) * 100));
                  const barTone = occPct >= 85 ? 'bg-rose-600' : occPct >= 60 ? 'bg-amber-500' : 'bg-indigo-600';
                  return (
                    <div key={wh.id} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-slate-900">{wh.name}</span>
                          <span className="text-slate-500"> · {wh.agency_name}</span>
                        </div>
                        <span className="font-mono tabular-nums font-semibold text-indigo-700">
                          {wh.packages_count} colis présents
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.max(4, occPct)}%` }}
                            transition={{ duration: 0.6 }}
                            className={`h-full ${barTone} rounded-full`}
                          />
                        </div>
                        <span className="text-xs font-mono tabular-nums text-slate-600 w-24 text-right">
                          {wh.used_capacity}/{wh.total_capacity} empl.
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        )}

        {user.account_type !== 'PARTNER' && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.28 }}
            className={`${user.account_type === 'INTERNAL' ? 'lg:col-span-6' : 'lg:col-span-12'} bg-white border border-slate-200 rounded-xl p-6 space-y-5`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-700" />
                <h2 className="text-sm font-bold text-slate-900">Performance financière & encaissements</h2>
              </div>
              {canAccess('finance') && (
                <button
                  type="button"
                  onClick={() => onNavigate('finance')}
                  className="text-xs font-medium text-emerald-700 hover:text-emerald-900 underline cursor-pointer"
                >
                  Voir factures
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200">
                <span className="text-emerald-800 font-medium">Encaissé</span>
                <div className="text-sm font-bold font-mono tabular-nums text-emerald-700 mt-1">
                  {formatXof(m.totalPaidXof)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200">
                <span className="text-amber-800 font-medium">À recouvrer</span>
                <div className="text-sm font-bold font-mono tabular-nums text-amber-700 mt-1">
                  {formatXof(m.receivablesXof)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-sky-50/70 border border-sky-200">
                <span className="text-sky-800 font-medium">Primes assurance</span>
                <div className="text-sm font-bold font-mono tabular-nums text-sky-900 mt-1">
                  {formatXof(m.insuranceTotalXof)}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-slate-600">
                <span>Taux de recouvrement global</span>
                <span className="font-mono tabular-nums font-semibold text-emerald-700">{m.collectionRatePercent}%</span>
              </div>
              <div className="h-2.5 bg-emerald-100 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${m.collectionRatePercent}%` }}
                  transition={{ duration: 0.7, ease: 'easeOut' }}
                  className="h-full bg-gradient-to-r from-emerald-600 to-teal-500 rounded-full"
                />
              </div>
            </div>

            {(data.paymentMethodBreakdown || []).length > 0 && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <p className="text-xs font-semibold text-slate-700">Ventilation par canal de paiement</p>
                {data.paymentMethodBreakdown.map((pm: any) => (
                  <div key={`${pm.provider}-${pm.method}`} className="flex items-center justify-between text-xs">
                    <span className="text-slate-700">
                      <span className="font-medium text-sky-800">{pm.provider}</span> · <span className="text-slate-500">{pm.method}</span> ({pm.tx_count} op.)
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatXof(pm.total_xof)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </div>

      {/* Operational Alerts + Customer/Service Summary */}
      {user.account_type === 'INTERNAL' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </span>
              <div>
                <p className="text-xs text-slate-500">Clients actifs</p>
                <p className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {m.totalCustomers} comptes · {m.insuredShipments} assuré(s)
                </p>
              </div>
            </div>
            {canAccess('settings') && (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="text-xs font-semibold text-sky-700 hover:text-sky-900 underline cursor-pointer shrink-0"
              >
                Annuaire
              </button>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                <Package className="w-5 h-5" />
              </span>
              <div>
                <p className="text-xs text-slate-500">Demandes en ligne en attente</p>
                <p className="text-base font-bold font-mono tabular-nums text-orange-700 mt-0.5">
                  {m.pendingRequests} demande(s)
                </p>
              </div>
            </div>
            {canAccess('shipments') && (
              <button
                type="button"
                onClick={() => onNavigate('shipments')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 hover:underline cursor-pointer shrink-0"
              >
                <span>Convertir</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <div>
                <p className="text-xs text-slate-500">Réclamations ouvertes</p>
                <p className="text-base font-bold font-mono tabular-nums text-rose-700 mt-0.5">
                  {m.openClaims} dossier(s)
                </p>
              </div>
            </div>
            {canAccess('settings') && (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer shrink-0"
              >
                <span>Traiter</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Informative Visual Guide Across Core Operations */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Repères visuels de la chaîne logistique</h2>
            <p className="text-xs text-slate-500">
              Aperçu informatif des 4 maillons opérationnels du réseau IvoireFret en Côte d&apos;Ivoire.
            </p>
          </div>
          <span className="text-xs font-medium text-orange-700">Guide opérationnel</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              tab: 'packages' as WorkspaceTab,
              title: 'Réception & Scan QR',
              desc: 'Chaque colis est pesé et muni d’un QR code individuel COL-... dès son arrivée au comptoir.',
              img: APP_IMAGES.parcelQrScan,
              alt: 'Agent scannant l’étiquette QR d’un colis au comptoir',
              kind: 'parcel' as const,
            },
            {
              tab: 'warehouse' as WorkspaceTab,
              title: 'Rangement 5 niveaux',
              desc: 'Traçabilité physique complète par Entrepôt, Zone, Rayon, Étagère et Emplacement numéroté.',
              img: APP_IMAGES.warehouseRacking,
              alt: 'Allées et rayonnages numérotés d’entrepôt',
              kind: 'warehouse' as const,
            },
            {
              tab: 'transport' as WorkspaceTab,
              title: 'Transit & Partenaires',
              desc: 'Remise sur bordereau officiel aux transporteurs interurbains ou à la flotte interne.',
              img: APP_IMAGES.highwayFleet,
              alt: 'Flotte de camions et utilitaires en chargement au hub',
              kind: 'fleet' as const,
            },
            {
              tab: 'deliveries' as WorkspaceTab,
              title: 'Preuve par code OTP',
              desc: 'Validation finale de la remise au destinataire grâce au code OTP à 6 chiffres envoyé par SMS.',
              img: APP_IMAGES.otpDelivery,
              alt: 'Remise de colis validée par code OTP sur smartphone',
              kind: 'otp' as const,
            },
          ].map(card => {
            const canOpen = !Array.isArray(user.allowed_menus) || user.allowed_menus.includes(card.tab);
            return (
              <div
                key={card.tab}
                className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50/70 flex flex-col"
              >
                <div className="h-32 w-full bg-slate-200 overflow-hidden shrink-0">
                  <SafeImage src={card.img} alt={card.alt} caption={card.title} fallbackKind={card.kind} />
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between space-y-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">{card.title}</h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{card.desc}</p>
                  </div>
                  {canOpen && (
                    <button
                      type="button"
                      onClick={() => onNavigate(card.tab)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 hover:text-orange-800 cursor-pointer self-start pt-1"
                    >
                      <span>Ouvrir le module</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Package Events */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
            <h2 className="text-sm font-bold text-slate-900">Journal récent des événements colis</h2>
          </div>
          {canAccess('packages') && (
            <button
              type="button"
              onClick={() => onNavigate('packages')}
              className="text-xs font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
            >
              Voir tous les colis
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
              <tr>
                <th className="py-2.5 px-6 font-medium">N° Colis</th>
                <th className="py-2.5 px-4 font-medium">Étape</th>
                <th className="py-2.5 px-4 font-medium">Agence</th>
                <th className="py-2.5 px-4 font-medium">Opérateur</th>
                <th className="py-2.5 px-4 font-medium">Détail</th>
                <th className="py-2.5 px-6 font-medium text-right">Horodatage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data.recentEvents || []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 px-6 text-center text-xs text-slate-500">
                    Aucun événement logistique enregistré pour ce périmètre.
                  </td>
                </tr>
              ) : (
                data.recentEvents.map((ev: any) => (
                  <tr key={ev.id} className="hover:bg-slate-50">
                    <td className="py-3 px-6 font-mono font-medium text-slate-900">{ev.tracking_number}</td>
                    <td className={`py-3 px-4 font-medium ${statusTextColor(ev.new_status)}`}>
                      {LOGISTIC_LABELS[ev.new_status] || ev.new_status}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{ev.agency_name || '—'}</td>
                    <td className="py-3 px-4 text-slate-700">{ev.actor_name}</td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs truncate">{ev.notes}</td>
                    <td className="py-3 px-6 font-mono tabular-nums text-xs text-slate-500 text-right">
                      {formatDateTime(ev.created_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
