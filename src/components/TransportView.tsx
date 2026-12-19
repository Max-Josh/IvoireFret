import React, { useEffect, useState } from 'react';
import { Truck } from 'lucide-react';
import {
  apiFetch,
  formatDateTime,
  LOGISTIC_LABELS,
  lookupLabel,
  MANIFEST_STATUS_LABELS,
  statusLabel,
  statusTextColor,
} from '../lib/api.ts';
import type { AuthUser, CatalogData } from '../types.ts';
import { APP_IMAGES, ModuleInfoBanner } from './InfoMediaBanner.tsx';

interface TransportViewProps {
  user: AuthUser;
}

export function TransportView({ user }: TransportViewProps) {
  const [manifests, setManifests] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [eligiblePackages, setEligiblePackages] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyManifestId, setBusyManifestId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Create Manifest Form
  const [partnerId, setPartnerId] = useState('');
  const [originAgencyId, setOriginAgencyId] = useState(user.default_agency_id || '');
  const [destAgencyId, setDestAgencyId] = useState('');
  const [driverName, setDriverName] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [selectedPkgIds, setSelectedPkgIds] = useState<string[]>([]);

  async function loadAll() {
    setLoading(true);
    try {
      const [mRes, pRes, pkgRes, catRes] = await Promise.all([
        apiFetch<{ manifests: any[] }>('/api/manifests'),
        apiFetch<{ partners: any[] }>('/api/partners'),
        apiFetch<{ packages: any[] }>('/api/packages'),
        apiFetch<CatalogData>('/api/public/catalog'),
      ]);
      setManifests(mRes.manifests);
      setPartners(pRes.partners);
      setCatalog(catRes);
      const activePartners = pRes.partners.filter(p => p.is_active === 1);
      if (activePartners.length > 0 && !activePartners.some(p => p.id === partnerId)) {
        setPartnerId(activePartners[0].id);
      }
      const validOrigin =
        catRes.agencies.find(a => a.id === originAgencyId)?.id ||
        catRes.agencies.find(a => a.id === user.default_agency_id)?.id ||
        catRes.agencies[0]?.id ||
        originAgencyId;
      if (validOrigin !== originAgencyId) {
        setOriginAgencyId(validOrigin);
      }
      if (!catRes.agencies.some(a => a.id === destAgencyId) || destAgencyId === validOrigin) {
        const altDest = catRes.agencies.find(a => a.id !== validOrigin)?.id;
        if (altDest) setDestAgencyId(altDest);
      }
      setEligiblePackages(
        pkgRes.packages.filter(p =>
          ['RECEIVED_AT_AGENCY', 'AWAITING_STORAGE', 'STORED', 'PREPARING_DISPATCH'].includes(p.logistic_status)
        )
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreateManifest(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!partnerId) {
      setError('Veuillez d\'abord créer et activer un partenaire transporteur dans Paramétrage & Admin.');
      return;
    }
    if (originAgencyId === destAgencyId) {
      setError("L'agence de départ et l'agence de destination doivent être différentes.");
      return;
    }
    if (selectedPkgIds.length === 0) {
      setError('Sélectionnez au moins un colis à remettre au transporteur.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ manifestNumber: string; transferNumber: string }>('/api/manifests', {
        method: 'POST',
        body: JSON.stringify({
          partnerId,
          originAgencyId,
          destinationAgencyId: destAgencyId,
          driverName,
          vehiclePlate,
          packageIds: selectedPkgIds,
        }),
      });
      setSuccess(`Bordereau ${res.manifestNumber} et transfert ${res.transferNumber} créés et remis au transporteur.`);
      setSelectedPkgIds([]);
      setDriverName('');
      setVehiclePlate('');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleManifestAction(manifestId: string, action: 'START_TRANSIT' | 'MARK_ARRIVED') {
    setError('');
    setSuccess('');
    setBusyManifestId(manifestId);
    try {
      await apiFetch(`/api/manifests/${manifestId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setSuccess(action === 'START_TRANSIT' ? 'Convoi passé en transit.' : 'Colis réceptionnés à l\'agence de destination.');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyManifestId(null);
    }
  }

  function togglePkg(id: string) {
    setSelectedPkgIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  }

  return (
    <div className="space-y-6">
      <ModuleInfoBanner
        imageSrc={APP_IMAGES.highwayFleet}
        imageAlt="Convoi de camions et utilitaires en chargement au hub IvoireFret"
        imageLabel="Liaisons inter-agences · Partenaires & Flotte"
        fallbackKind="fleet"
        kicker="À titre informatif · Acheminement interurbain"
        title="Bordereaux de remise transporteur & transferts inter-agences"
        description="Groupez les colis prêts au départ sur un bordereau officiel remis à la flotte interne ou à un partenaire (UTB, STIF). Le partenaire confirme le départ et la réception."
        highlights={[
          'Portail partenaire isolé sur ses convois',
          'Suivi chauffeur et plaque d’immatriculation',
          'Réception groupée en agence de destination',
        ]}
        accent="sky"
      />
      {error && <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {success && <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>}

      {/* Partner creation form (Internal users only) */}
      {user.account_type === 'INTERNAL' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateManifest} className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-orange-600" />
              <h2 className="text-base font-bold text-slate-900">Créer un bordereau transporteur & transfert inter-agences</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Transporteur / Flotte</label>
                {partners.filter(p => p.is_active === 1).length === 0 ? (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Aucun transporteur configuré (ajoutez-en un dans Paramétrage).
                  </p>
                ) : (
                  <select
                    required
                    value={partnerId}
                    onChange={e => setPartnerId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="">Sélectionner...</option>
                    {partners
                      .filter(p => p.is_active === 1)
                      .map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                  </select>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Agence départ</label>
                <select
                  value={originAgencyId}
                  onChange={e => {
                    const nextOrigin = e.target.value;
                    setOriginAgencyId(nextOrigin);
                    if (nextOrigin === destAgencyId && catalog) {
                      const altDest = catalog.agencies.find(a => a.id !== nextOrigin)?.id;
                      if (altDest) setDestAgencyId(altDest);
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {catalog?.agencies
                    .filter(a => user.roles.includes('ADMIN') || user.agency_ids.length === 0 || user.agency_ids.includes(a.id))
                    .map(a => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Agence destination</label>
                <select
                  value={destAgencyId}
                  onChange={e => setDestAgencyId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {catalog?.agencies.map(a => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Chauffeur / Convoyeur</label>
                <input
                  type="text"
                  value={driverName}
                  onChange={e => setDriverName(e.target.value)}
                  placeholder="Ex: Koffi Laurent"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Immatriculation véhicule</label>
                <input
                  type="text"
                  value={vehiclePlate}
                  onChange={e => setVehiclePlate(e.target.value)}
                  placeholder="Ex: CI-4892-AB"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-2">
                Colis prêts pour expédition ({eligiblePackages.length} disponibles)
              </label>
              {eligiblePackages.length === 0 ? (
                <p className="text-xs text-slate-500">Aucun colis en attente de départ dans votre agence.</p>
              ) : (
                <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {eligiblePackages.map(p => (
                    <label key={p.id} className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={selectedPkgIds.includes(p.id)}
                          onChange={() => togglePkg(p.id)}
                        />
                        <span className="font-mono font-semibold text-slate-900 shrink-0">{p.tracking_number}</span>
                        <span className="text-slate-600 truncate">
                          · {p.current_agency_name || 'Agence'} → {p.destination_city_name} · {p.description}
                        </span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 shrink-0">{p.weight_kg} kg</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || selectedPkgIds.length === 0}
              className="px-4 py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Création en cours...' : `Émettre le bordereau (${selectedPkgIds.length} colis)`}
            </button>
          </form>

          {/* Partners Directory */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Partenaires & Flotte Interne</h3>
            <p className="text-xs text-slate-500">
              Architecture hybride : transporteurs externes aujourd&apos;hui, flotte propre intégrée dans la même interface.
            </p>
            <div className="space-y-3">
              {partners.map(p => (
                <div
                  key={p.id}
                  className={`p-3.5 rounded-lg border space-y-1 ${
                    p.partner_type === 'INTERNAL_FLEET'
                      ? 'bg-emerald-50/50 border-emerald-200'
                      : 'bg-sky-50/40 border-sky-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">{p.name}</span>
                    <span className={`font-mono font-medium ${p.partner_type === 'INTERNAL_FLEET' ? 'text-emerald-700' : 'text-sky-700'}`}>
                      {lookupLabel(catalog, 'partner_type', p.partner_type)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">Axes : {p.cities_covered}</div>
                  <div className="text-xs font-mono text-slate-500">{p.contact_name} · {p.phone}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Manifests Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            {user.account_type === 'PARTNER' ? 'Vos bordereaux de transport confiés' : 'Bordereaux & Transferts inter-agences'}
          </h2>
          <span className="text-xs text-slate-500">{manifests.length} bordereau(x)</span>
        </div>

        {loading ? (
          <div className="p-6 text-sm text-slate-500">Chargement...</div>
        ) : manifests.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">Aucun bordereau enregistré pour ce périmètre.</div>
        ) : (
          <div className="divide-y divide-slate-200">
            {manifests.map(m => (
              <div key={m.id} className="p-6 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                      <span className="font-bold text-sm text-slate-900">{m.manifest_number}</span>
                      <span>·</span>
                      <span>{m.transfer_number || 'Transfert direct'}</span>
                      <span>·</span>
                      <span className={statusTextColor(m.status)}>{statusLabel(MANIFEST_STATUS_LABELS, m.status)}</span>
                    </div>
                    <p className="text-sm text-slate-700 mt-1">
                      {m.partner_name} · {m.origin_agency_name} → {m.destination_agency_name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono">
                      Chauffeur : {m.driver_name || '—'} · Véhicule : {m.vehicle_plate || '—'} · Départ : {formatDateTime(m.dispatched_at)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {m.status === 'DISPATCHED' && (
                      <button
                        type="button"
                        disabled={busyManifestId === m.id}
                        onClick={() => handleManifestAction(m.id, 'START_TRANSIT')}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        Démarrer le transit
                      </button>
                    )}
                    {['DISPATCHED', 'IN_TRANSIT'].includes(m.status) && (
                      <button
                        type="button"
                        disabled={busyManifestId === m.id}
                        onClick={() => handleManifestAction(m.id, 'MARK_ARRIVED')}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        Confirmer arrivée destination
                      </button>
                    )}
                  </div>
                </div>

                {m.packages?.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                    <div className="text-xs font-medium text-slate-600 mb-1.5">Colis inclus ({m.packages.length})</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {m.packages.map((pk: any) => (
                        <div key={pk.id} className="flex items-center justify-between bg-white px-3 py-1.5 rounded border border-slate-200">
                          <span className="font-mono font-medium text-slate-900">{pk.tracking_number}</span>
                          <span className={statusTextColor(pk.logistic_status)}>
                            {LOGISTIC_LABELS[pk.logistic_status] || pk.logistic_status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
