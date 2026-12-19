import React, { useEffect, useState } from 'react';
import { KeyRound, MessageSquare, ShieldCheck } from 'lucide-react';
import {
  apiFetch,
  DELIVERY_RECORD_STATUS_LABELS,
  formatDateTime,
  getLookupOptions,
  LOGISTIC_LABELS,
  statusLabel,
  statusTextColor,
} from '../lib/api.ts';
import type { AuthUser, CatalogData } from '../types.ts';
import { APP_IMAGES, ModuleInfoBanner } from './InfoMediaBanner.tsx';

interface DeliveriesViewProps {
  user: AuthUser;
}

export function DeliveriesView({ user }: DeliveriesViewProps) {
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [readyPackages, setReadyPackages] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [failureOutcomes, setFailureOutcomes] = useState<Record<string, string>>({});
  const [courierInput, setCourierInput] = useState('');
  const [smsGatewayConfigured, setSmsGatewayConfigured] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [res, catRes] = await Promise.all([
        apiFetch<any>('/api/deliveries'),
        apiFetch<CatalogData>('/api/public/catalog'),
      ]);
      setDeliveries(res.deliveries);
      setReadyPackages(res.readyPackages);
      setNotifications(res.notifications);
      setSmsGatewayConfigured(Boolean(res.smsGatewayConfigured));
      setCatalog(catRes);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleAssign(packageId: string) {
    setError('');
    setSuccess('');
    setBusyId(packageId);
    try {
      await apiFetch(`/api/deliveries/${packageId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ courierName: courierInput }),
      });
      setSuccess('Livraison lancée et code OTP transmis au destinataire (visible dans le journal SMS).');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleVerifyOtp(deliveryId: string) {
    setError('');
    setSuccess('');
    const code = (otpInputs[deliveryId] || '').trim();
    if (!code) {
      setError('Veuillez saisir le code OTP à 6 chiffres fourni par le destinataire.');
      return;
    }
    setBusyId(deliveryId);
    try {
      await apiFetch(`/api/deliveries/${deliveryId}/verify-otp`, {
        method: 'POST',
        body: JSON.stringify({ otpCode: code }),
      });
      setOtpInputs(prev => {
        const next = { ...prev };
        delete next[deliveryId];
        return next;
      });
      setSuccess('Code OTP vérifié avec succès ! Colis marqué comme livré.');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRegenerateOtp(deliveryId: string) {
    setError('');
    setSuccess('');
    setBusyId(deliveryId);
    try {
      await apiFetch(`/api/deliveries/${deliveryId}/generate-otp`, { method: 'POST' });
      setSuccess('Nouveau code OTP généré et envoyé au destinataire.');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleFailedAttempt(deliveryId: string) {
    setError('');
    setSuccess('');
    const outcomeOptions = getLookupOptions(catalog, 'delivery_failure_outcome', [
      { code: 'ABSENT', label: 'Destinataire absent' },
    ]);
    const selectedOutcome = failureOutcomes[deliveryId] || outcomeOptions[0]?.code || 'ABSENT';
    const selectedLabel = outcomeOptions.find(o => o.code === selectedOutcome)?.label || selectedOutcome;
    setBusyId(deliveryId);
    try {
      await apiFetch(`/api/deliveries/${deliveryId}/attempt`, {
        method: 'POST',
        body: JSON.stringify({ outcome: selectedOutcome, notes: selectedLabel }),
      });
      setSuccess(`Tentative échouée enregistrée (${selectedLabel}).`);
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <ModuleInfoBanner
        imageSrc={APP_IMAGES.otpDelivery}
        imageAlt="Livreur remettant un colis avec vérification du code OTP sur smartphone"
        imageLabel="Preuve de remise OTP à 6 chiffres"
        fallbackKind="otp"
        kicker="À titre informatif · Dernier kilomètre & Retraits"
        title="Validation sécurisée de la remise par code OTP unique"
        description="Lors de la mise en livraison à domicile ou de la mise à disposition en agence, un code à 6 chiffres est généré pour le destinataire. La saisie valide la livraison."
        highlights={[
          'Code OTP à usage unique horodaté',
          'Journal complet des SMS transmis',
          'Traçabilité des tentatives et motifs d’échec',
        ]}
        accent="emerald"
      />
      {error && <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {success && <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>}

      {/* Packages Ready to Assign for Delivery/Pickup */}
      {user.account_type === 'INTERNAL' && readyPackages.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Colis prêts pour mise en livraison ou retrait ({readyPackages.length})</h2>
              <p className="text-xs text-slate-500">Affecter un livreur ou ouvrir le retrait agence génère automatiquement un code OTP à usage unique.</p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-600 whitespace-nowrap">Livreur / Agent :</label>
              <input
                type="text"
                value={courierInput}
                onChange={e => setCourierInput(e.target.value)}
                placeholder="Nom du livreur ou guichet"
                className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="divide-y divide-slate-100 border-t border-slate-200">
            {readyPackages.map(pk => (
              <div key={pk.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-mono font-semibold text-slate-900">
                    {pk.tracking_number} · <span className="font-sans font-normal text-slate-700">{pk.description}</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {pk.delivery_mode === 'HOME_DELIVERY' ? 'Livraison à domicile' : 'Retrait en agence'} · Destinataire : {pk.recipient_name} ({pk.recipient_phone})
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyId === pk.id}
                  onClick={() => handleAssign(pk.id)}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
                >
                  {busyId === pk.id ? 'Envoi...' : 'Lancer & envoyer OTP'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active & Historical Deliveries + Simulated SMS Outbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 bg-emerald-50/40 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <h2 className="text-sm font-bold text-slate-900">Livraisons & Validation par preuve OTP</h2>
          </div>

          {loading ? (
            <div className="p-6 text-sm text-slate-500">Chargement...</div>
          ) : deliveries.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Aucune livraison enregistrée.</div>
          ) : (
            <div className="divide-y divide-slate-200">
              {deliveries.map(d => (
                <div key={d.id} className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-sm text-slate-900">{d.tracking_number}</span>
                        <span className="text-slate-400">·</span>
                        <span className={statusTextColor(d.status)}>{statusLabel(DELIVERY_RECORD_STATUS_LABELS, d.status)}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500">{d.delivery_mode === 'HOME_DELIVERY' ? 'Domicile' : 'Retrait agence'}</span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        Destinataire : {d.recipient_name} (<span className="font-mono">{d.recipient_phone}</span>) · Livreur : {d.courier_name}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Statut colis : {LOGISTIC_LABELS[d.logistic_status] || d.logistic_status} · Tentatives : <span className="font-mono">{d.attempts_count}</span>
                      </p>
                    </div>
                  </div>

                  {d.is_active === 1 && user.account_type === 'INTERNAL' && (
                    <div className="p-3.5 rounded-lg bg-emerald-50/50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <form
                        onSubmit={e => {
                          e.preventDefault();
                          handleVerifyOtp(d.id);
                        }}
                        className="flex items-center gap-2 flex-1"
                      >
                        <KeyRound className="w-4 h-4 text-emerald-700 shrink-0" />
                        <input
                          type="text"
                          maxLength={6}
                          placeholder="Code OTP à 6 chiffres"
                          value={otpInputs[d.id] || ''}
                          onChange={e => setOtpInputs({ ...otpInputs, [d.id]: e.target.value })}
                          className="w-44 px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                        />
                        <button
                          type="submit"
                          disabled={busyId === d.id}
                          className="px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                        >
                          Valider livraison OTP
                        </button>
                      </form>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => handleRegenerateOtp(d.id)}
                          className="px-2.5 py-1.5 text-xs text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          Renvoyer OTP
                        </button>
                        <select
                          value={
                            failureOutcomes[d.id] ||
                            getLookupOptions(catalog, 'delivery_failure_outcome', [{ code: 'ABSENT', label: 'Destinataire absent' }])[0]?.code ||
                            'ABSENT'
                          }
                          onChange={e => setFailureOutcomes({ ...failureOutcomes, [d.id]: e.target.value })}
                          className="px-2 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          aria-label="Motif d'échec"
                        >
                          {getLookupOptions(catalog, 'delivery_failure_outcome', [
                            { code: 'ABSENT', label: 'Destinataire absent' },
                            { code: 'WRONG_ADDRESS', label: 'Adresse incorrecte' },
                            { code: 'REFUSED', label: 'Colis refusé' },
                            { code: 'UNREACHABLE', label: 'Téléphone injoignable' },
                          ]).map(opt => (
                            <option key={opt.code} value={opt.code}>{opt.label}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => handleFailedAttempt(d.id)}
                          className="px-2.5 py-1.5 text-xs text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          Signaler échec
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* SMS Notification Dispatch Log */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 bg-sky-50/50 space-y-0.5">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-sky-600" />
              <h2 className="text-sm font-bold text-slate-900">Journal des SMS / Notifications OTP</h2>
            </div>
            <p className="text-[11px] text-slate-500">
              {smsGatewayConfigured
                ? 'Passerelle SMS externe active (codes OTP masqués dans le journal)'
                : 'Journal local actif — configurez SMS_WEBHOOK_URL pour l’envoi vers un opérateur SMS'}
            </p>
          </div>
          <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">Aucune notification émise.</div>
            ) : (
              notifications.map(n => (
                <div key={n.id} className="p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-sky-700">{n.channel} → {n.recipient}</span>
                    <span className="font-mono text-slate-400">{formatDateTime(n.created_at)}</span>
                  </div>
                  <p className="text-xs font-medium text-slate-800">{n.subject}</p>
                  <p className="text-xs text-slate-700 bg-sky-50/40 p-2.5 rounded border border-sky-100 mt-1">
                    {n.message_body}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
