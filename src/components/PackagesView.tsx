import React, { useEffect, useState } from 'react';
import { Printer, Search } from 'lucide-react';
import { apiFetch, DELIVERY_LABELS, FINANCIAL_LABELS, formatDateTime, formatXof, LOGISTIC_LABELS, statusTextColor } from '../lib/api.ts';
import type { AuthUser, PackageRecord } from '../types.ts';
import { APP_IMAGES, ModuleInfoBanner } from './InfoMediaBanner.tsx';

interface PackagesViewProps {
  user: AuthUser;
}

export function PackagesView({ user }: PackagesViewProps) {
  const [packages, setPackages] = useState<PackageRecord[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [transitionNotes, setTransitionNotes] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  async function loadPackages() {
    setLoading(true);
    setActionError('');
    try {
      const res = await apiFetch<{ packages: PackageRecord[] }>(
        `/api/packages?q=${encodeURIComponent(query)}&status=${encodeURIComponent(statusFilter)}`
      );
      setPackages(res.packages);
      if (res.packages.length === 0) {
        setSelectedId(null);
        setDetail(null);
      } else if (!selectedId || !res.packages.some(p => p.id === selectedId)) {
        setSelectedId(res.packages[0].id);
      }
    } catch (err: any) {
      setActionError(err.message || 'Impossible de charger les colis.');
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(id: string) {
    try {
      const res = await apiFetch<any>(`/api/packages/${id}`);
      setDetail(res);
    } catch (err: any) {
      setDetail(null);
      setActionError(err.message || 'Impossible de charger le détail du colis.');
    }
  }

  useEffect(() => {
    loadPackages();
  }, [statusFilter]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId]);

  async function handleTransition(targetStatus: string) {
    if (!detail?.package) return;
    setActionError('');
    setActionSuccess('');
    try {
      await apiFetch(`/api/packages/${detail.package.id}/transition`, {
        method: 'POST',
        body: JSON.stringify({ targetStatus, notes: transitionNotes || undefined }),
      });
      setTransitionNotes('');
      setActionSuccess(`Statut mis à jour : ${LOGISTIC_LABELS[targetStatus] || targetStatus}`);
      await loadPackages();
      await loadDetail(detail.package.id);
    } catch (err: any) {
      setActionError(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="no-print">
        <ModuleInfoBanner
          imageSrc={APP_IMAGES.parcelQrScan}
          imageAlt="Agent scannant une étiquette QR sur un colis individuel"
          imageLabel="Étiquetage QR individuel · COL-..."
          fallbackKind="parcel"
          kicker="À titre informatif · Suivi individuel par colis"
          title="Traçabilité unitaire à 4 dimensions & contrôle strict des transitions"
          description="Chaque colis évolue indépendamment selon quatre axes distincts : statut logistique, localisation physique en agence ou rayon, situation financière et livraison OTP."
          highlights={[
            'QR code imprimable par colis',
            'Machine à états anti-erreurs de scan',
            'Journal chronologique complet des événements',
          ]}
          accent="sky"
        />
      </div>
      {/* Search & Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <form
          onSubmit={e => {
            e.preventDefault();
            loadPackages();
          }}
          className="flex items-center gap-2 flex-1 max-w-lg"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Rechercher par n° colis, EXP, client, emplacement..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
          >
            Filtrer
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {[
            ['ALL', 'Tous'],
            ['RECEIVED_AT_AGENCY', 'Réceptionnés'],
            ['STORED', 'Stockés'],
            ['IN_TRANSIT', 'En transit'],
            ['OUT_FOR_DELIVERY', 'En livraison'],
            ['DELIVERED', 'Livrés'],
          ].map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === val ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split: Package List + Detailed Inspection */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Colis ({packages.length})</h2>
            <span className="text-xs text-orange-700 font-medium">Suivi individuel</span>
          </div>
          {loading ? (
            <div className="p-6 text-sm text-slate-500">Chargement...</div>
          ) : packages.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Aucun colis ne correspond à votre recherche.</div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
              {packages.map(pkg => (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(pkg.id);
                    setActionError('');
                    setActionSuccess('');
                  }}
                  className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer ${
                    selectedId === pkg.id ? 'bg-orange-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-slate-900">{pkg.tracking_number}</span>
                    <span className={`text-xs font-medium ${statusTextColor(pkg.logistic_status)}`}>
                      {LOGISTIC_LABELS[pkg.logistic_status] || pkg.logistic_status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 mt-1 truncate">
                    {pkg.category_name} · {pkg.description}
                  </div>
                  <div className="text-xs text-slate-500 mt-1 flex items-center justify-between font-mono tabular-nums">
                    <span>{pkg.current_location_code || pkg.current_agency_name || 'En transit'}</span>
                    <span>{pkg.weight_kg} kg</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-6 space-y-6">
          {detail?.package ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs text-slate-500">
                    Expédition <span className="font-mono">{detail.package.shipment_tracking}</span> · {detail.package.service_name}
                  </p>
                  <h3 className="text-xl font-bold font-mono text-slate-900 mt-1">
                    {detail.package.tracking_number}
                  </h3>
                  <p className="text-sm text-slate-700 mt-1">{detail.package.description}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Expéditeur : {detail.package.sender_name} → Destinataire : {detail.package.recipient_name} ({detail.package.recipient_phone})
                  </p>
                </div>
                {detail.qrDataUrl && (
                  <div className="text-center shrink-0">
                    <img
                      src={detail.qrDataUrl}
                      alt={`QR ${detail.package.tracking_number}`}
                      className="w-24 h-24 border border-slate-200 rounded-lg p-1 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="mt-1.5 inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer no-print"
                    >
                      <Printer className="w-3 h-3" />
                      <span>Étiquette</span>
                    </button>
                  </div>
                )}
              </div>

              {/* 4 Independent Dimensions */}
              <div>
                <h4 className="text-xs font-semibold text-slate-500 mb-2.5">Quatre dimensions indépendantes du colis</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-xs text-slate-500">Statut logistique</div>
                    <div className={`font-semibold mt-0.5 ${statusTextColor(detail.package.logistic_status)}`}>
                      {LOGISTIC_LABELS[detail.package.logistic_status] || detail.package.logistic_status}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-xs text-slate-500">Localisation physique</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {detail.package.current_location_path || detail.package.current_agency_name || 'En transit'}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-xs text-slate-500">Situation financière</div>
                    <div className={`font-semibold mt-0.5 ${statusTextColor(detail.package.financial_status)}`}>
                      {FINANCIAL_LABELS[detail.package.financial_status] || detail.package.financial_status}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-xs text-slate-500">Situation de livraison</div>
                    <div className={`font-semibold mt-0.5 ${statusTextColor(detail.package.delivery_status)}`}>
                      {DELIVERY_LABELS[detail.package.delivery_status] || detail.package.delivery_status}
                    </div>
                  </div>
                </div>
              </div>

              {/* Controlled State Transitions */}
              {user.account_type !== 'CUSTOMER' && detail.package.allowed_next_statuses?.length > 0 && (
                <div className="pt-4 border-t border-slate-200 space-y-3 no-print">
                  <h4 className="text-xs font-semibold text-slate-700">Transitions autorisées (règles métier strictes)</h4>
                  {actionError && <p className="text-xs text-red-700">{actionError}</p>}
                  {actionSuccess && <p className="text-xs text-emerald-700">{actionSuccess}</p>}
                  <input
                    type="text"
                    value={transitionNotes}
                    onChange={e => setTransitionNotes(e.target.value)}
                    placeholder="Observation optionnelle (ex: Contrôle quai OK)"
                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                  <div className="flex flex-wrap gap-2">
                    {detail.package.allowed_next_statuses
                      .filter((st: string) => st !== 'DELIVERED') // DELIVERED requires OTP verification in Deliveries view!
                      .map((st: string) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleTransition(st)}
                          className="px-3 py-1.5 text-xs font-medium text-sky-900 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg cursor-pointer"
                        >
                          Passer à : {LOGISTIC_LABELS[st] || st}
                        </button>
                      ))}
                  </div>
                </div>
              )}

              {/* Declared Items */}
              {detail.items?.length > 0 && (
                <div className="pt-4 border-t border-slate-200">
                  <h4 className="text-xs font-semibold text-slate-700 mb-2">Articles déclarés</h4>
                  <ul className="text-xs text-slate-700 space-y-1">
                    {detail.items.map((it: any) => (
                      <li key={it.id} className="flex justify-between font-mono tabular-nums">
                        <span className="font-sans">{it.quantity} × {it.name}</span>
                        <span>{formatXof(it.unit_value_xof)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Event Log */}
              <div className="pt-4 border-t border-slate-200 no-print">
                <h4 className="text-xs font-semibold text-slate-700 mb-3">Historique complet</h4>
                <div className="space-y-2.5 max-h-60 overflow-y-auto">
                  {detail.events.map((ev: any) => (
                    <div key={ev.id} className="text-xs flex justify-between gap-3 pb-2 border-b border-slate-100 last:border-0">
                      <div>
                        <span className="font-semibold text-slate-900">{LOGISTIC_LABELS[ev.new_status] || ev.new_status}</span>
                        <span className="text-slate-500"> · {ev.actor_name}</span>
                        <div className="text-slate-600 mt-0.5">{ev.notes}</div>
                      </div>
                      <span className="font-mono tabular-nums text-slate-400 shrink-0">{formatDateTime(ev.created_at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Sélectionnez un colis dans la liste pour inspecter ses 4 dimensions, son QR code et ses transitions.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
