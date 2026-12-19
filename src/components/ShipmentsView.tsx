import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  apiFetch,
  formatDateTime,
  formatXof,
  getLookupOptions,
  INVOICE_STATUS_LABELS,
  lookupLabel,
  REQUEST_STATUS_LABELS,
  statusLabel,
  statusTextColor,
} from '../lib/api.ts';
import type { AuthUser, CatalogData, QuoteResult } from '../types.ts';
import { APP_IMAGES, ModuleInfoBanner } from './InfoMediaBanner.tsx';

interface ShipmentsViewProps {
  user: AuthUser;
}

interface PackageDraft {
  categoryId: string;
  description: string;
  weightKg: string;
  isFragile: boolean;
  itemName: string;
  itemQty: string;
  itemValue: string;
}

export function ShipmentsView({ user }: ShipmentsViewProps) {
  const [subTab, setSubTab] = useState<'shipments' | 'requests' | 'create'>('shipments');
  const [shipments, setShipments] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Shipment Creation Form State
  const [requestId, setRequestId] = useState<string | null>(null);
  const [senderCustomerId, setSenderCustomerId] = useState('');
  const [originAgencyId, setOriginAgencyId] = useState(user.default_agency_id || '');
  const [destinationAgencyId, setDestinationAgencyId] = useState('');
  const [serviceTypeId, setServiceTypeId] = useState('srv-std');
  const [receptionMode, setReceptionMode] = useState('AGENCY_DROP');
  const [deliveryMode, setDeliveryMode] = useState('HOME_DELIVERY');
  const [pickupAddress, setPickupAddress] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [paymentTiming, setPaymentTiming] = useState('BEFORE_SHIPMENT');
  const [insuranceOpted, setInsuranceOpted] = useState(false);
  const [insuranceAccepted, setInsuranceAccepted] = useState(false);
  const [declaredValueXof, setDeclaredValueXof] = useState('300000');
  const [packagesDraft, setPackagesDraft] = useState<PackageDraft[]>([
    { categoryId: 'cat-petit', description: '', weightKg: '4', isFragile: false, itemName: '', itemQty: '1', itemValue: '50000' },
  ]);
  const [quote, setQuote] = useState<QuoteResult | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [shRes, catRes] = await Promise.all([
        apiFetch<{ shipments: any[] }>('/api/shipments'),
        apiFetch<CatalogData>('/api/public/catalog'),
      ]);
      setShipments(shRes.shipments);
      setCatalog(catRes);
      const validOrigin =
        catRes.agencies.find(a => a.id === originAgencyId)?.id ||
        catRes.agencies.find(a => a.id === user.default_agency_id)?.id ||
        catRes.agencies[0]?.id ||
        originAgencyId;
      if (validOrigin !== originAgencyId) {
        setOriginAgencyId(validOrigin);
      }
      if (!catRes.agencies.some(a => a.id === destinationAgencyId) || destinationAgencyId === validOrigin) {
        const altDest = catRes.agencies.find(a => a.id !== validOrigin)?.id || catRes.agencies[0]?.id;
        if (altDest) setDestinationAgencyId(altDest);
      }
      setServiceTypeId(prev => (catRes.serviceTypes.some(s => s.id === prev) ? prev : catRes.serviceTypes[0]?.id || prev));

      if (user.account_type === 'INTERNAL') {
        const [reqRes, custRes] = await Promise.all([
          apiFetch<{ requests: any[] }>('/api/requests'),
          apiFetch<{ customers: any[] }>('/api/customers'),
        ]);
        setRequests(reqRes.requests);
        setCustomers(custRes.customers);
        if (custRes.customers.length > 0 && !custRes.customers.some(c => c.id === senderCustomerId)) {
          setSenderCustomerId(custRes.customers[0].id);
        }
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  // Recompute quote live whenever routing/weight/insurance changes
  useEffect(() => {
    if (!catalog || subTab !== 'create') return;
    const orig = catalog.agencies.find(a => a.id === originAgencyId);
    const dest = catalog.agencies.find(a => a.id === destinationAgencyId);
    if (!orig || !dest) return;

    const totalWeightKg = packagesDraft.reduce((s, p) => s + (Number(p.weightKg) || 1), 0);
    apiFetch<{ quote: QuoteResult }>('/api/public/quote', {
      method: 'POST',
      body: JSON.stringify({
        originCityId: orig.city_id,
        destinationCityId: dest.city_id,
        serviceTypeId,
        categoryId: packagesDraft[0]?.categoryId || null,
        totalWeightKg,
        insuranceOpted,
        declaredValueXof: Number(declaredValueXof) || 0,
      }),
    })
      .then(res => setQuote(res.quote))
      .catch(() => {});
  }, [catalog, subTab, originAgencyId, destinationAgencyId, serviceTypeId, packagesDraft, insuranceOpted, declaredValueXof]);

  function convertRequest(reqItem: any) {
    setRequestId(reqItem.id);
    if (reqItem.customer_id) setSenderCustomerId(reqItem.customer_id);
    setOriginAgencyId(reqItem.origin_agency_id);
    const matchingDest = catalog?.agencies.find(a => a.city_id === reqItem.destination_city_id);
    if (matchingDest) setDestinationAgencyId(matchingDest.id);
    setServiceTypeId(reqItem.service_type_id);
    setReceptionMode(reqItem.reception_mode);
    setDeliveryMode(reqItem.delivery_mode);
    setPickupAddress(reqItem.pickup_address || '');
    setRecipientName(reqItem.recipient_name);
    setRecipientPhone(reqItem.recipient_phone);
    setRecipientAddress(reqItem.recipient_address || '');
    setPackagesDraft([
      {
        categoryId: reqItem.category_id,
        description: reqItem.declared_notes || 'Colis issu de demande en ligne',
        weightKg: String(reqItem.estimated_weight_kg || 2),
        isFragile: false,
        itemName: '',
        itemQty: '1',
        itemValue: '0',
      },
    ]);
    setSubTab('create');
  }

  async function handleCreateShipment(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    if (!senderCustomerId) {
      setError('Veuillez d\'abord créer ou sélectionner un client expéditeur dans Paramétrage & Admin.');
      return;
    }
    if (insuranceOpted && !insuranceAccepted) {
      setError('Le client doit accepter explicitement les conditions de couverture pour activer l\'assurance.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ trackingNumber: string; invoiceNumber: string; packages: string[]; totalAmountXof: number }>(
        '/api/shipments',
        {
          method: 'POST',
          body: JSON.stringify({
            requestId,
            senderCustomerId,
            originAgencyId,
            destinationAgencyId,
            serviceTypeId,
            receptionMode,
            deliveryMode,
            pickupAddress,
            recipientName,
            recipientPhone,
            recipientAddress,
            paymentTiming,
            insuranceOpted,
            declaredValueXof: Number(declaredValueXof) || 0,
            packages: packagesDraft.map(p => ({
              categoryId: p.categoryId,
              description: p.description || 'Colis standard',
              weightKg: Number(p.weightKg) || 1,
              isFragile: p.isFragile,
              items: p.itemName
                ? [{ name: p.itemName, quantity: Number(p.itemQty) || 1, unitValueXof: Number(p.itemValue) || 0 }]
                : [],
            })),
          }),
        }
      );
      setSuccessMsg(
        `Expédition ${res.trackingNumber} créée (${res.packages.join(', ')}) · Facture ${res.invoiceNumber} (${formatXof(res.totalAmountXof)})`
      );
      setRequestId(null);
      setPickupAddress('');
      setRecipientName('');
      setRecipientPhone('');
      setRecipientAddress('');
      setInsuranceOpted(false);
      setInsuranceAccepted(false);
      setDeclaredValueXof('300000');
      setPackagesDraft([
        {
          categoryId: catalog?.categories[0]?.id || 'cat-petit',
          description: '',
          weightKg: '4',
          isFragile: false,
          itemName: '',
          itemQty: '1',
          itemValue: '50000',
        },
      ]);
      setSubTab('shipments');
      await loadAll();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <ModuleInfoBanner
        imageSrc={APP_IMAGES.agencyPayment}
        imageAlt="Enregistrement d'expédition et capture tarifaire en agence"
        imageLabel="Guichet d'expédition · Tarif fixe XOF"
        fallbackKind="payment"
        kicker="À titre informatif · Prise en charge & Expéditions"
        title="Enregistrement multi-colis & tarification figée à la création"
        description="Chaque expédition regroupe un ou plusieurs colis individuels (COL-...). Le tarif XOF appliqué est capturé de manière immuable depuis la grille officielle au moment de l'ouverture."
        highlights={[
          'Conversion directe des demandes en ligne',
          'Option d’assurance facultative à 1,5 %',
          'Facturation avant ou après livraison',
        ]}
        accent="orange"
      />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setSubTab('shipments')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'shipments' ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Expéditions ({shipments.length})
          </button>
          {user.account_type === 'INTERNAL' && (
            <>
              <button
                type="button"
                onClick={() => setSubTab('requests')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === 'requests' ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Demandes en ligne ({requests.filter(r => r.status === 'PENDING').length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('create')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subTab === 'create' ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                + Nouvelle expédition
              </button>
            </>
          )}
        </div>
      </div>

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}
      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {subTab === 'shipments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Registre des expéditions</h2>
          </div>
          {loading ? (
            <div className="p-6 text-sm text-slate-500">Chargement...</div>
          ) : shipments.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Aucune expédition trouvée dans votre périmètre.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">Référence</th>
                    <th className="py-2.5 px-4 font-medium">Expéditeur</th>
                    <th className="py-2.5 px-4 font-medium">Trajet</th>
                    <th className="py-2.5 px-4 font-medium">Destinataire</th>
                    <th className="py-2.5 px-4 font-medium text-right">Colis</th>
                    <th className="py-2.5 px-4 font-medium text-right">Montant figé</th>
                    <th className="py-2.5 px-4 font-medium">Facture</th>
                    <th className="py-2.5 px-6 font-medium text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shipments.map(s => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6 font-mono font-semibold text-slate-900">{s.tracking_number}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{s.sender_name}</div>
                        <div className="text-xs text-slate-500 font-mono">{s.sender_ref}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {s.origin_agency_name} → {s.destination_city_name}
                        <div className="text-xs text-slate-500">{s.service_name} · {lookupLabel(catalog, 'delivery_mode', s.delivery_mode)}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-900">{s.recipient_name}</div>
                        <div className="text-xs font-mono text-slate-500">{s.recipient_phone}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{s.package_count}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                        {formatXof(s.total_amount_xof)}
                        {s.insurance_opted ? <div className="text-xs text-emerald-700">Assuré</div> : null}
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-mono text-xs text-slate-600">{s.invoice_number}</span>
                        <div className={`text-xs font-medium ${statusTextColor(s.invoice_status)}`}>
                          {statusLabel(INVOICE_STATUS_LABELS, s.invoice_status)}
                        </div>
                      </td>
                      <td className="py-3 px-6 text-right text-xs font-mono tabular-nums text-slate-500">
                        {formatDateTime(s.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'requests' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Demandes d&apos;expédition en ligne</h2>
          </div>
          {requests.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Aucune demande en ligne enregistrée pour votre agence.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 border-b border-slate-200 bg-slate-50">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">N° Demande</th>
                    <th className="py-2.5 px-4 font-medium">Demandeur</th>
                    <th className="py-2.5 px-4 font-medium">Trajet & Mode</th>
                    <th className="py-2.5 px-4 font-medium">Colis estimé</th>
                    <th className="py-2.5 px-4 font-medium">Statut</th>
                    <th className="py-2.5 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {requests.map(r => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-3 px-6 font-mono font-medium text-slate-900">{r.request_number}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{r.requester_name}</div>
                        <div className="text-xs font-mono text-slate-500">{r.requester_phone}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {r.origin_agency_name} → {r.destination_city_name}
                        <div className="text-xs text-slate-500">
                          {r.reception_mode === 'HOME_PICKUP' ? `Enlèvement: ${r.pickup_address || 'À préciser'}` : 'Dépôt agence'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {r.category_name} · <span className="font-mono tabular-nums">{r.estimated_weight_kg} kg</span>
                      </td>
                      <td className={`py-3 px-4 font-medium ${statusTextColor(r.status)}`}>
                        {statusLabel(REQUEST_STATUS_LABELS, r.status)}
                      </td>
                      <td className="py-3 px-6 text-right">
                        {r.status === 'PENDING' ? (
                          <button
                            type="button"
                            onClick={() => convertRequest(r)}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer"
                          >
                            Convertir en expédition
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Convertie</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'create' && (
        <form onSubmit={handleCreateShipment} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <h2 className="text-base font-bold text-slate-900">
              {requestId ? 'Conversion de demande en expédition officielle' : 'Enregistrer une nouvelle expédition multi-colis'}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Client expéditeur</label>
                {customers.length === 0 ? (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Aucun client enregistré. Créez d&apos;abord un client dans Paramétrage &amp; Admin → Clients.
                  </p>
                ) : (
                  <select
                    required
                    value={senderCustomerId}
                    onChange={e => setSenderCustomerId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="">Sélectionner un client...</option>
                    {customers.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.full_name} ({c.reference} · {c.payment_terms})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Type de service</label>
                <select
                  value={serviceTypeId}
                  onChange={e => setServiceTypeId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {catalog?.serviceTypes.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Agence d&apos;origine</label>
                <select
                  value={originAgencyId}
                  onChange={e => {
                    const nextOrigin = e.target.value;
                    setOriginAgencyId(nextOrigin);
                    if (nextOrigin === destinationAgencyId && catalog) {
                      const altDest = catalog.agencies.find(a => a.id !== nextOrigin)?.id;
                      if (altDest) setDestinationAgencyId(altDest);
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
                <label className="block text-xs font-medium text-slate-700 mb-1">Agence de destination</label>
                <select
                  value={destinationAgencyId}
                  onChange={e => setDestinationAgencyId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {catalog?.agencies.map(a => (
                    <option key={a.id} value={a.id}>{a.name} ({a.city_name})</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Réception</label>
                <select
                  value={receptionMode}
                  onChange={e => setReceptionMode(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {getLookupOptions(catalog, 'reception_mode', [
                    { code: 'AGENCY_DROP', label: 'Dépôt en agence' },
                    { code: 'HOME_PICKUP', label: 'Enlèvement à domicile' },
                  ]).map(opt => (
                    <option key={opt.code} value={opt.code}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mode de remise</label>
                <select
                  value={deliveryMode}
                  onChange={e => setDeliveryMode(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {getLookupOptions(catalog, 'delivery_mode', [
                    { code: 'HOME_DELIVERY', label: 'Livraison domicile (OTP)' },
                    { code: 'AGENCY_PICKUP', label: 'Retrait agence (OTP)' },
                  ]).map(opt => (
                    <option key={opt.code} value={opt.code}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Moment du paiement</label>
                <select
                  value={paymentTiming}
                  onChange={e => setPaymentTiming(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {getLookupOptions(catalog, 'payment_timing', [
                    { code: 'BEFORE_SHIPMENT', label: 'Avant expédition' },
                    { code: 'AFTER_DELIVERY', label: 'Après livraison (contrat)' },
                  ]).map(opt => (
                    <option key={opt.code} value={opt.code}>{opt.label}</option>
                  ))}
                </select>
              </div>
            </div>

            {receptionMode === 'HOME_PICKUP' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Adresse d&apos;enlèvement à domicile</label>
                <input
                  required
                  type="text"
                  value={pickupAddress}
                  onChange={e => setPickupAddress(e.target.value)}
                  placeholder="Quartier, rue, repère pour le chauffeur de collecte"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Destinataire</label>
                <input
                  required
                  type="text"
                  value={recipientName}
                  onChange={e => setRecipientName(e.target.value)}
                  placeholder="Nom complet"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone OTP destinataire</label>
                <input
                  required
                  type="text"
                  value={recipientPhone}
                  onChange={e => setRecipientPhone(e.target.value)}
                  placeholder="+225 07..."
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Adresse de livraison</label>
                <input
                  type="text"
                  value={recipientAddress}
                  onChange={e => setRecipientAddress(e.target.value)}
                  placeholder="Commune / Quartier"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {/* Packages List */}
            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Colis de l&apos;expédition (suivi individuel généré pour chacun)</h3>
                <button
                  type="button"
                  onClick={() =>
                    setPackagesDraft([
                      ...packagesDraft,
                      { categoryId: catalog?.categories[0]?.id || 'cat-petit', description: '', weightKg: '2', isFragile: false, itemName: '', itemQty: '1', itemValue: '0' },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter un colis</span>
                </button>
              </div>

              <div className="space-y-3">
                {packagesDraft.map((p, idx) => (
                  <div key={idx} className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-800">Colis #{idx + 1}</span>
                      {packagesDraft.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setPackagesDraft(packagesDraft.filter((_, i) => i !== idx))}
                          className="text-xs text-red-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Retirer</span>
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Catégorie configurable</label>
                        <select
                          value={p.categoryId}
                          onChange={e =>
                            setPackagesDraft(prev => prev.map((item, i) => (i === idx ? { ...item, categoryId: e.target.value } : item)))
                          }
                          className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                        >
                          {catalog?.categories.map(cat => (
                            <option key={cat.id} value={cat.id}>{cat.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-slate-600 mb-1">Description du colis</label>
                        <input
                          required
                          type="text"
                          value={p.description}
                          onChange={e =>
                            setPackagesDraft(prev => prev.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item)))
                          }
                          placeholder="Ex: Carton matériel informatique"
                          className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Poids (kg)</label>
                        <input
                          required
                          type="number"
                          step="0.5"
                          min="0.5"
                          value={p.weightKg}
                          onChange={e =>
                            setPackagesDraft(prev => prev.map((item, i) => (i === idx ? { ...item, weightKg: e.target.value } : item)))
                          }
                          className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Article déclaré (optionnel)</label>
                        <input
                          type="text"
                          value={p.itemName}
                          onChange={e =>
                            setPackagesDraft(prev => prev.map((item, i) => (i === idx ? { ...item, itemName: e.target.value } : item)))
                          }
                          placeholder="Ex: Imprimante thermique"
                          className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Quantité</label>
                        <input
                          type="number"
                          min="1"
                          value={p.itemQty}
                          onChange={e =>
                            setPackagesDraft(prev => prev.map((item, i) => (i === idx ? { ...item, itemQty: e.target.value } : item)))
                          }
                          className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Valeur unitaire (XOF)</label>
                        <input
                          type="number"
                          min="0"
                          step="500"
                          value={p.itemValue}
                          onChange={e =>
                            setPackagesDraft(prev => prev.map((item, i) => (i === idx ? { ...item, itemValue: e.target.value } : item)))
                          }
                          className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="flex items-end pb-1">
                        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={p.isFragile}
                            onChange={e =>
                              setPackagesDraft(prev => prev.map((item, i) => (i === idx ? { ...item, isFragile: e.target.checked } : item)))
                            }
                          />
                          Manipulation fragile
                        </label>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Optional Insurance & Pricing Snapshot */}
          <div className="lg:col-span-4 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">Assurance facultative & instantané tarifaire</h3>

              <label className="flex items-start gap-2.5 text-sm text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={insuranceOpted}
                  onChange={e => setInsuranceOpted(e.target.checked)}
                  className="mt-1"
                />
                <span>Souscrire à l&apos;assurance transport facultative</span>
              </label>

              {insuranceOpted && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Valeur déclarée (XOF)</label>
                    <input
                      type="number"
                      min="1000"
                      step="5000"
                      value={declaredValueXof}
                      onChange={e => setDeclaredValueXof(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={insuranceAccepted}
                      onChange={e => setInsuranceAccepted(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>Preuve d&apos;acceptation : le client confirme les conditions de garantie et exclusions (plafond 5 000 000 XOF).</span>
                  </label>
                </div>
              )}

              {quote && (
                <div className="p-4 rounded-lg bg-emerald-50/60 border border-emerald-200 space-y-2 text-sm">
                  {quote.found ? (
                    <>
                      <div className="text-xs text-emerald-800 font-medium">{quote.ruleName}</div>
                      <div className="flex justify-between text-slate-700">
                        <span>Tarif transport</span>
                        <span className="font-mono tabular-nums">{formatXof(quote.baseTariffXof)}</span>
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>Prime assurance</span>
                        <span className="font-mono tabular-nums">{formatXof(quote.insuranceFeeXof)}</span>
                      </div>
                      <div className="pt-2 border-t border-emerald-200 flex justify-between font-bold text-slate-900">
                        <span>Total figé sur facture</span>
                        <span className="font-mono tabular-nums text-emerald-700">{formatXof(quote.totalAmountXof)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="text-xs text-red-700">{quote.ruleName}</div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !quote?.found}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Enregistrement...' : 'Valider l\'expédition & générer la facture'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
