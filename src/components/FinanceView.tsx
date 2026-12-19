import React, { useEffect, useState } from 'react';
import { CreditCard, Plus } from 'lucide-react';
import {
  apiFetch,
  formatDateTime,
  formatXof,
  getLookupOptions,
  INVOICE_STATUS_LABELS,
  lookupLabel,
  statusLabel,
  statusTextColor,
} from '../lib/api.ts';
import type { AuthUser, CatalogData } from '../types.ts';
import { APP_IMAGES, ModuleInfoBanner } from './InfoMediaBanner.tsx';

interface FinanceViewProps {
  user: AuthUser;
}

export function FinanceView({ user }: FinanceViewProps) {
  const canManagePricing = user.roles.includes('ADMIN') || user.permissions.includes('admin.manage');
  const [tab, setTab] = useState<'invoices' | 'pricing'>('invoices');
  const [invoices, setInvoices] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Collect payment state
  const [payingInvoice, setPayingInvoice] = useState<any>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('MOBILE_MONEY_AGENCY');
  const [payProvider, setPayProvider] = useState('WAVE');

  // New pricing rule state
  const [newRule, setNewRule] = useState({
    name: '',
    originCityId: 'city-abj',
    destinationCityId: 'city-khg',
    serviceTypeId: 'srv-std',
    basePriceXof: '4500',
    pricePerKgXof: '550',
    insuranceRatePercent: '1.5',
  });

  async function loadAll() {
    setLoading(true);
    try {
      const [invRes, prRes, catRes] = await Promise.all([
        apiFetch<{ invoices: any[]; payments: any[] }>('/api/invoices'),
        apiFetch<{ rules: any[] }>('/api/pricing-rules'),
        apiFetch<CatalogData>('/api/public/catalog'),
      ]);
      setInvoices(invRes.invoices);
      setPayments(invRes.payments);
      setRules(prRes.rules);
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

  async function handleCollectPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payingInvoice) return;
    setError('');
    setSuccess('');
    try {
      const res = await apiFetch<{ payRef: string }>(`/api/invoices/${payingInvoice.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amountXof: Number(payAmount),
          method: payMethod,
          provider: payProvider,
        }),
      });
      setSuccess(`Paiement ${res.payRef} enregistré (${formatXof(Number(payAmount))}).`);
      setPayingInvoice(null);
      setPayAmount('');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiFetch('/api/pricing-rules', {
        method: 'POST',
        body: JSON.stringify({
          ...newRule,
          basePriceXof: Number(newRule.basePriceXof),
          pricePerKgXof: Number(newRule.pricePerKgXof),
          insuranceRatePercent: Number(newRule.insuranceRatePercent),
        }),
      });
      setSuccess(`Tarif fixe « ${newRule.name} » ajouté à la grille.`);
      setNewRule(prev => ({ ...prev, name: '' }));
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <ModuleInfoBanner
        imageSrc={APP_IMAGES.agencyPayment}
        imageAlt="Encaissement au guichet IvoireFret avec reçu et confirmation Mobile Money"
        imageLabel="Encaissements XOF · Wave, Orange, MTN, Moov"
        fallbackKind="payment"
        kicker="À titre informatif · Facturation & Tarifs fixes"
        title="Encaissements multi-canaux XOF & gestion des grilles de corridors"
        description="Suivez les factures avant ou après livraison, encaissez par Mobile Money, espèces ou virement, et ajustez les tarifs par liaison sans altérer les expéditions passées."
        highlights={[
          'Paiements partiels ou soldés en XOF',
          'Réconciliation avec la prime d’assurance',
          'Historique immuable de chaque règlement',
        ]}
        accent="emerald"
      />
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        <button
          type="button"
          onClick={() => {
            setTab('invoices');
            setPayingInvoice(null);
          }}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'invoices' ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Factures & Encaissements ({invoices.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('pricing');
            setPayingInvoice(null);
          }}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'pricing' ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Grilles de tarifs fixes ({rules.length})
        </button>
      </div>

      {error && <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {success && <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{success}</div>}

      {tab === 'invoices' && (
        <div className="space-y-6">
          {payingInvoice && (
            <form onSubmit={handleCollectPayment} className="bg-emerald-50/30 border border-emerald-600 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Encaisser sur facture <span className="font-mono text-emerald-800">{payingInvoice.invoice_number}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setPayingInvoice(null)}
                  className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Annuler
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Montant (XOF) — Reste : {formatXof(payingInvoice.total_xof - payingInvoice.paid_xof)}
                  </label>
                  <input
                    required
                    type="number"
                    min="100"
                    max={payingInvoice.total_xof - payingInvoice.paid_xof}
                    value={payAmount}
                    onChange={e => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Moyen de paiement</label>
                  <select
                    value={payMethod}
                    onChange={e => setPayMethod(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {getLookupOptions(catalog, 'payment_method', [
                      { code: 'CASH', label: 'Espèces en agence' },
                      { code: 'MOBILE_MONEY_AGENCY', label: 'Mobile Money en agence' },
                      { code: 'MOBILE_MONEY_ONLINE', label: 'Mobile Money en ligne' },
                      { code: 'CARD', label: 'Carte bancaire' },
                      { code: 'BANK_TRANSFER', label: 'Virement bancaire' },
                    ]).map(opt => (
                      <option key={opt.code} value={opt.code}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Opérateur / Canal</label>
                  <select
                    value={payProvider}
                    onChange={e => setPayProvider(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {getLookupOptions(catalog, 'payment_provider', [
                      { code: 'WAVE', label: 'Wave' },
                      { code: 'ORANGE_MONEY', label: 'Orange Money' },
                      { code: 'MTN_MOMO', label: 'MTN MoMo' },
                      { code: 'MOOV', label: 'Moov Money' },
                      { code: 'CASH', label: 'Caisse Agence' },
                      { code: 'BANK', label: 'Banque' },
                    ]).map(opt => (
                      <option key={opt.code} value={opt.code}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                Confirmer l&apos;encaissement
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 bg-emerald-50/40 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-emerald-700" />
              <h2 className="text-sm font-bold text-slate-900">Factures & Échéances</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">N° Facture</th>
                    <th className="py-2.5 px-4 font-medium">Client & Expédition</th>
                    <th className="py-2.5 px-4 font-medium">Condition</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total</th>
                    <th className="py-2.5 px-4 font-medium text-right">Payé</th>
                    <th className="py-2.5 px-4 font-medium">Statut</th>
                    <th className="py-2.5 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-6 px-6 text-center text-xs text-slate-500">
                        Chargement des factures...
                      </td>
                    </tr>
                  ) : invoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 px-6 text-center text-xs text-slate-500">
                        Aucune facture trouvée dans votre périmètre.
                      </td>
                    </tr>
                  ) : (
                    invoices.map(inv => {
                      const remaining = inv.total_xof - inv.paid_xof;
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50">
                          <td className="py-3 px-6 font-mono font-semibold text-slate-900">{inv.invoice_number}</td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{inv.customer_name}</div>
                            <div className="text-xs font-mono text-slate-500">{inv.shipment_tracking}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">
                            {inv.payment_timing === 'AFTER_DELIVERY' ? `Après livraison (éch. ${inv.due_date})` : 'Avant expédition'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">{formatXof(inv.total_xof)}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{formatXof(inv.paid_xof)}</td>
                          <td className={`py-3 px-4 font-medium text-xs ${statusTextColor(inv.status)}`}>
                            {statusLabel(INVOICE_STATUS_LABELS, inv.status)}
                          </td>
                          <td className="py-3 px-6 text-right">
                            {remaining > 0 && user.account_type === 'INTERNAL' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayingInvoice(inv);
                                  setPayAmount(String(remaining));
                                }}
                                className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
                              >
                                Encaisser
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">{remaining === 0 ? 'Soldée' : '—'}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Payments Ledger */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 bg-sky-50/40">
              <h3 className="text-sm font-bold text-slate-900">Historique des paiements confirmés</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-500 border-b border-slate-200 bg-slate-50">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">Référence</th>
                    <th className="py-2.5 px-4 font-medium">Facture</th>
                    <th className="py-2.5 px-4 font-medium">Client</th>
                    <th className="py-2.5 px-4 font-medium">Canal</th>
                    <th className="py-2.5 px-4 font-medium text-right">Montant</th>
                    <th className="py-2.5 px-6 font-medium text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 px-6 text-center text-xs text-slate-500">
                        Aucun paiement enregistré pour ce périmètre.
                      </td>
                    </tr>
                  ) : (
                    payments.map(p => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-6 font-mono font-medium text-slate-900">{p.payment_reference}</td>
                        <td className="py-2.5 px-4 font-mono text-slate-600">{p.invoice_number}</td>
                        <td className="py-2.5 px-4 text-slate-700">{p.customer_name}</td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {lookupLabel(catalog, 'payment_method', p.method)} · {lookupLabel(catalog, 'payment_provider', p.provider)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-emerald-700">{formatXof(p.amount_xof)}</td>
                        <td className="py-2.5 px-6 text-right font-mono tabular-nums text-slate-500">{formatDateTime(p.paid_at)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'pricing' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className={`${canManagePricing ? 'lg:col-span-8' : 'lg:col-span-12'} bg-white border border-slate-200 rounded-xl overflow-hidden`}>
            <div className="px-6 py-4 border-b border-slate-200 bg-indigo-50/40">
              <h2 className="text-sm font-bold text-slate-900">Grille tarifaire configurable (instantané conservé sur chaque expédition)</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">Libellé</th>
                    <th className="py-2.5 px-4 font-medium">Liaison & Service</th>
                    <th className="py-2.5 px-4 font-medium text-right">Base</th>
                    <th className="py-2.5 px-4 font-medium text-right">Prix / kg</th>
                    <th className="py-2.5 px-6 font-medium text-right">Taux Assur.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rules.map(r => (
                    <tr key={r.id} className="hover:bg-orange-50/30 transition-colors">
                      <td className="py-3 px-6 font-medium text-slate-900">{r.name}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {r.origin_city_name} → {r.destination_city_name} · {r.service_name}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatXof(r.base_price_xof)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatXof(r.price_per_kg_xof)}</td>
                      <td className="py-3 px-6 text-right font-mono tabular-nums">{r.insurance_rate_percent}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {canManagePricing && (
            <form onSubmit={handleCreateRule} className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-orange-600" />
                <h3 className="text-sm font-bold text-slate-900">Ajouter une règle tarifaire</h3>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Nom de la règle</label>
                <input
                  required
                  type="text"
                  value={newRule.name}
                  onChange={e => setNewRule({ ...newRule, name: e.target.value })}
                  placeholder="Ex: Abidjan → Korhogo (Standard)"
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Départ</label>
                  <select
                    value={newRule.originCityId}
                    onChange={e => setNewRule({ ...newRule, originCityId: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {catalog?.cities.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Destination</label>
                  <select
                    value={newRule.destinationCityId}
                    onChange={e => setNewRule({ ...newRule, destinationCityId: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {catalog?.cities.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Service</label>
                <select
                  value={newRule.serviceTypeId}
                  onChange={e => setNewRule({ ...newRule, serviceTypeId: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {catalog?.serviceTypes.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Base (XOF)</label>
                  <input
                    type="number"
                    min="0"
                    value={newRule.basePriceXof}
                    onChange={e => setNewRule({ ...newRule, basePriceXof: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Par kg (XOF)</label>
                  <input
                    type="number"
                    min="0"
                    value={newRule.pricePerKgXof}
                    onChange={e => setNewRule({ ...newRule, pricePerKgXof: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Assur. (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="15"
                    value={newRule.insuranceRatePercent}
                    onChange={e => setNewRule({ ...newRule, insuranceRatePercent: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2 px-4 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer transition-colors"
              >
                Enregistrer le tarif
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
