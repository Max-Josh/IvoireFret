import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Boxes, Calculator, CheckCircle2, KeyRound, MapPin, Package, Search, ShieldCheck, Truck } from 'lucide-react';
import { apiFetch, DELIVERY_LABELS, FINANCIAL_LABELS, formatDateTime, formatXof, getLookupOptions, LOGISTIC_LABELS, statusTextColor } from '../lib/api.ts';
import type { CatalogData, QuoteResult } from '../types.ts';
import { APP_IMAGES, SafeImage } from './InfoMediaBanner.tsx';

interface PublicPortalProps {
  onOpenLogin: () => void;
}

const HERO_IMG = APP_IMAGES.heroAbidjan;

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Dépôt en agence ou enlèvement',
    desc: 'Création de l’expédition multi-colis, capture immuable du tarif fixe XOF et option d’assurance facultative.',
    detail: 'Chaque expédition enregistre le tarif officiel du jour et génère automatiquement la facture et les numéros individuels de chaque colis.',
    image: APP_IMAGES.agencyPayment,
    imageAlt: 'Guichet de dépôt et facturation IvoireFret en agence',
    fallbackKind: 'payment' as const,
    icon: Package,
    accentText: 'text-orange-600',
    accentBg: 'bg-orange-50',
  },
  {
    step: '02',
    title: 'Scan QR & Rangement précis',
    desc: 'Chaque colis reçoit un numéro unique COL-... et est rangé dans la hiérarchie Zone → Rayon → Étagère → Emplacement.',
    detail: 'Les magasiniers scannent l’étiquette QR individuelle et assignent un emplacement exact afin d’éviter toute perte en entrepôt.',
    image: APP_IMAGES.warehouseRacking,
    imageAlt: 'Rayonnages numérotés et colis étiquetés dans un entrepôt IvoireFret',
    fallbackKind: 'warehouse' as const,
    icon: Boxes,
    accentText: 'text-sky-600',
    accentBg: 'bg-sky-50',
  },
  {
    step: '03',
    title: 'Bordereau & Transit partenaire',
    desc: 'Remise tracée sur bordereau (UTB, STIF ou flotte interne) avec suivi inter-agences et contrôle à l’arrivée.',
    detail: 'Les transporteurs partenaires disposent de leur portail isolé pour confirmer le départ du convoi et le déchargement à destination.',
    image: APP_IMAGES.highwayFleet,
    imageAlt: 'Camions et utilitaires de liaison interurbaine Abidjan vers l’intérieur',
    fallbackKind: 'fleet' as const,
    icon: Truck,
    accentText: 'text-indigo-600',
    accentBg: 'bg-indigo-50',
  },
  {
    step: '04',
    title: 'Preuve de livraison OTP',
    desc: 'Envoi automatique d’un code OTP à 6 chiffres au destinataire pour valider la remise à domicile ou le retrait en agence.',
    detail: 'La livraison n’est clôturée qu’après saisie du code secret communiqué par le destinataire, garantissant une preuve infalsifiable.',
    image: APP_IMAGES.otpDelivery,
    imageAlt: 'Livreur remettant un colis avec vérification du code OTP sur téléphone',
    fallbackKind: 'otp' as const,
    icon: KeyRound,
    accentText: 'text-emerald-700',
    accentBg: 'bg-emerald-50',
  },
];

export function PublicPortal({ onOpenLogin }: PublicPortalProps) {
  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [trackingQuery, setTrackingQuery] = useState('');
  const [trackingResult, setTrackingResult] = useState<any>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState('');
  const [activeWorkflowIdx, setActiveWorkflowIdx] = useState(0);

  // Quote simulator state
  const [originCityId, setOriginCityId] = useState('city-sp');
  const [destCityId, setDestCityId] = useState('city-abj');
  const [serviceTypeId, setServiceTypeId] = useState('srv-std');
  const [categoryId, setCategoryId] = useState('cat-petit');
  const [weightKg, setWeightKg] = useState('5');
  const [insuranceOpted, setInsuranceOpted] = useState(false);
  const [declaredValue, setDeclaredValue] = useState('250000');
  const [quote, setQuote] = useState<QuoteResult | null>(null);
  const [quoteError, setQuoteError] = useState('');

  // Online shipment request state
  const [reqForm, setReqForm] = useState({
    requesterName: '',
    requesterPhone: '',
    originAgencyId: 'ag-sp',
    destinationCityId: 'city-abj',
    receptionMode: 'AGENCY_DROP',
    deliveryMode: 'HOME_DELIVERY',
    pickupAddress: '',
    pickupDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    pickupSlot: '09h00 - 12h00',
    recipientName: '',
    recipientPhone: '',
    recipientAddress: '',
    serviceTypeId: 'srv-std',
    categoryId: 'cat-petit',
    estimatedWeightKg: '3',
    declaredNotes: '',
  });
  const [reqSuccess, setReqSuccess] = useState<string | null>(null);
  const [reqError, setReqError] = useState('');
  const [reqSubmitting, setReqSubmitting] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  useEffect(() => {
    apiFetch<CatalogData>('/api/public/catalog')
      .then(data => {
        setCatalog(data);
        setOriginCityId(prev => (data.cities.some(c => c.id === prev) ? prev : data.cities[0]?.id || prev));
        setDestCityId(prev => {
          if (data.cities.some(c => c.id === prev)) return prev;
          return data.cities[1]?.id || data.cities[0]?.id || prev;
        });
        setServiceTypeId(prev => (data.serviceTypes.some(s => s.id === prev) ? prev : data.serviceTypes[0]?.id || prev));
        setCategoryId(prev => (data.categories.some(c => c.id === prev) ? prev : data.categories[0]?.id || prev));
        const recOpts = data.lookups?.reception_mode;
        const delOpts = data.lookups?.delivery_mode;
        const slotOpts = data.lookups?.pickup_slot;
        setReqForm(prev => ({
          ...prev,
          originAgencyId: data.agencies.some(a => a.id === prev.originAgencyId) ? prev.originAgencyId : data.agencies[0]?.id || prev.originAgencyId,
          destinationCityId: data.cities.some(c => c.id === prev.destinationCityId) ? prev.destinationCityId : data.cities[0]?.id || prev.destinationCityId,
          serviceTypeId: data.serviceTypes.some(s => s.id === prev.serviceTypeId) ? prev.serviceTypeId : data.serviceTypes[0]?.id || prev.serviceTypeId,
          categoryId: data.categories.some(c => c.id === prev.categoryId) ? prev.categoryId : data.categories[0]?.id || prev.categoryId,
          receptionMode: recOpts?.[0]?.code || prev.receptionMode,
          deliveryMode: delOpts?.[0]?.code || prev.deliveryMode,
          pickupSlot: slotOpts?.[0]?.code || prev.pickupSlot,
        }));
      })
      .catch(() => {});
  }, []);

  async function handleTrack(codeOverride?: string) {
    const code = (codeOverride ?? trackingQuery).trim();
    if (!code) return;
    setTrackingLoading(true);
    setTrackingError('');
    try {
      const data = await apiFetch<any>(`/api/public/tracking/${encodeURIComponent(code)}`);
      setTrackingResult(data);
    } catch (err: any) {
      setTrackingResult(null);
      setTrackingError(err.message || 'Colis introuvable.');
    } finally {
      setTrackingLoading(false);
    }
  }

  async function handleQuote(e: React.FormEvent) {
    e.preventDefault();
    setQuoteError('');
    try {
      const res = await apiFetch<{ quote: QuoteResult }>('/api/public/quote', {
        method: 'POST',
        body: JSON.stringify({
          originCityId,
          destinationCityId: destCityId,
          serviceTypeId,
          categoryId,
          totalWeightKg: Number(weightKg) || 1,
          insuranceOpted,
          declaredValueXof: Number(declaredValue) || 0,
        }),
      });
      setQuote(res.quote);
    } catch (err: any) {
      setQuoteError(err.message);
    }
  }

  async function handleCreateRequest(e: React.FormEvent) {
    e.preventDefault();
    setReqError('');
    setReqSuccess(null);
    setReqSubmitting(true);
    try {
      const res = await apiFetch<{ requestNumber: string }>('/api/public/requests', {
        method: 'POST',
        body: JSON.stringify({
          ...reqForm,
          estimatedWeightKg: Number(reqForm.estimatedWeightKg) || 1,
        }),
      });
      setReqSuccess(`Demande enregistrée sous la référence ${res.requestNumber}. Un agent d'agence vous contactera pour la prise en charge.`);
      setReqForm(prev => ({
        ...prev,
        requesterName: '',
        requesterPhone: '',
        recipientName: '',
        recipientPhone: '',
        recipientAddress: '',
        pickupAddress: '',
        declaredNotes: '',
      }));
    } catch (err: any) {
      setReqError(err.message);
    } finally {
      setReqSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones, whitespace-nowrap, no pill sandwiches */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Ivoire<span className="text-orange-600">Fret</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#suivi" className="hover:text-orange-600 transition-colors whitespace-nowrap shrink-0">Suivi colis</a>
            <a href="#fonctionnement" className="hover:text-orange-600 transition-colors whitespace-nowrap shrink-0">Comment ça marche</a>
            <a href="#tarifs" className="hover:text-orange-600 transition-colors whitespace-nowrap shrink-0">Simulateur tarifs</a>
            <a href="#demande" className="hover:text-orange-600 transition-colors whitespace-nowrap shrink-0">Demander un envoi</a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onOpenLogin}
              className="px-4 py-2 text-sm font-medium text-white bg-orange-600 rounded-lg hover:bg-orange-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Connexion & Tableau de bord
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="max-w-7xl mx-auto px-6 py-10 space-y-12">
        {/* Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="lg:col-span-6 bg-gradient-to-br from-white via-white to-orange-50/60 border border-slate-200 rounded-xl p-8 flex flex-col justify-between gap-6"
          >
            <div className="space-y-4">
              <p className="text-xs font-semibold text-orange-700">
                Côte d&apos;Ivoire · Suivi individuel par colis · Preuve de livraison OTP
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900" style={{ textWrap: 'balance' }}>
                Expédiez et suivez chaque colis d&apos;agence à destination.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                Dépôt en agence ou enlèvement à domicile, traçabilité physique par emplacement d&apos;entrepôt, tarification fixe transparente en XOF et remise sécurisée par code OTP.
              </p>
            </div>

            <div id="suivi" className="space-y-3 pt-2">
              <label htmlFor="tracking-input" className="block text-sm font-medium text-slate-800">
                Suivre un colis ou une expédition
              </label>
              <form
                onSubmit={e => {
                  e.preventDefault();
                  handleTrack();
                }}
                className="flex flex-col sm:flex-row gap-2.5"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="tracking-input"
                    type="text"
                    value={trackingQuery}
                    onChange={e => setTrackingQuery(e.target.value)}
                    placeholder="Ex: COL-ABJ-2026-000001 ou EXP-ABJ-2026-000001"
                    className="w-full pl-10 pr-4 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  disabled={trackingLoading}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {trackingLoading ? 'Recherche...' : 'Rechercher'}
                </button>
              </form>
              <p className="text-xs text-slate-500">
                Saisissez le numéro figurant sur votre reçu d&apos;expédition ou votre étiquette QR individuelle.
              </p>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4, delay: 0.08 }}
            className="lg:col-span-6 rounded-xl overflow-hidden border border-slate-200 bg-slate-900 min-h-[280px] relative"
          >
            {!heroImgFailed ? (
              <img
                src={HERO_IMG}
                alt="Plateforme logistique IvoireFret à Abidjan"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-slate-200 bg-slate-900">
                <Truck className="w-10 h-10 mb-3 text-emerald-400" />
                <p className="text-sm font-medium">Hub Logistique IvoireFret — Abidjan & San-Pédro</p>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs text-orange-300 font-medium">Accès multi-profils RBAC</p>
                <p className="text-sm font-semibold">Ouvrez le tableau de bord complet & les statistiques temps réel</p>
              </div>
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-orange-600 text-white hover:bg-orange-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Accéder au Dashboard</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        </section>

        {/* Interactive How It Works Strip */}
        <section id="fonctionnement" className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Comment fonctionne la plateforme ?</h2>
              <p className="text-sm text-slate-600">
                Un cycle logistique maîtrisé en 4 étapes, de l&apos;agence de départ jusqu&apos;à la validation OTP finale.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenLogin}
              className="text-xs font-semibold text-orange-700 hover:text-orange-800 underline underline-offset-2 whitespace-nowrap cursor-pointer"
            >
              Accéder à l&apos;espace professionnel →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {WORKFLOW_STEPS.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = activeWorkflowIdx === idx;
              return (
                <motion.button
                  key={item.step}
                  type="button"
                  onClick={() => setActiveWorkflowIdx(idx)}
                  whileHover={{ y: -2 }}
                  transition={{ duration: 0.16 }}
                  className={`text-left rounded-xl border overflow-hidden transition-colors cursor-pointer flex flex-col ${
                    isSelected
                      ? 'bg-gradient-to-br from-slate-900 to-emerald-950 text-white border-slate-900'
                      : 'bg-slate-50/70 text-slate-900 border-slate-200 hover:border-orange-300'
                  }`}
                >
                  <div className="h-32 w-full bg-slate-200 overflow-hidden shrink-0">
                    <SafeImage
                      src={item.image}
                      alt={item.imageAlt}
                      caption={item.title}
                      fallbackKind={item.fallbackKind}
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col">
                    <div className="flex items-center justify-between mb-2">
                      <span className={`font-mono text-xs font-semibold ${isSelected ? 'text-orange-400' : item.accentText}`}>
                        Étape {item.step}
                      </span>
                      <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${isSelected ? 'bg-white/10 text-white' : `${item.accentBg} ${item.accentText}`}`}>
                        <Icon className="w-4 h-4" />
                      </span>
                    </div>
                    <h3 className="text-sm font-bold">{item.title}</h3>
                    <p className={`text-xs mt-1.5 leading-relaxed ${isSelected ? 'text-slate-300' : 'text-slate-600'}`}>
                      {item.desc}
                    </p>
                  </div>
                </motion.button>
              );
            })}
          </div>

          {/* Active step visual detail */}
          <div className="rounded-xl bg-slate-50 border border-slate-200 overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
            <div className="md:col-span-4 h-44 md:h-auto bg-slate-900 overflow-hidden">
              <SafeImage
                src={WORKFLOW_STEPS[activeWorkflowIdx].image}
                alt={WORKFLOW_STEPS[activeWorkflowIdx].imageAlt}
                caption={WORKFLOW_STEPS[activeWorkflowIdx].title}
                fallbackKind={WORKFLOW_STEPS[activeWorkflowIdx].fallbackKind}
              />
            </div>
            <div className="md:col-span-8 p-5 flex flex-col justify-center space-y-1.5">
              <p className="text-xs font-mono font-semibold text-orange-700">
                Étape {WORKFLOW_STEPS[activeWorkflowIdx].step} sélectionnée — À titre informatif
              </p>
              <h3 className="text-base font-bold text-slate-900">{WORKFLOW_STEPS[activeWorkflowIdx].title}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{WORKFLOW_STEPS[activeWorkflowIdx].detail}</p>
            </div>
          </div>
        </section>

        {/* Tracking Result Panel */}
        {(trackingError || trackingResult) && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
            {trackingError && (
              <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
                {trackingError}
              </div>
            )}

            {trackingResult?.type === 'PACKAGE' && (
              <>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <p className="text-xs text-slate-500">
                      Suivi individuel · Expédition <span className="font-mono">{trackingResult.package.shipment_tracking}</span> · {trackingResult.package.category_name}
                    </p>
                    <h2 className="text-xl font-bold font-mono text-slate-900 mt-1">
                      {trackingResult.package.tracking_number}
                    </h2>
                    <p className="text-sm text-slate-600 mt-0.5">{trackingResult.package.description}</p>
                  </div>
                  <div className="text-left md:text-right space-y-1">
                    <div className={`text-sm font-semibold ${statusTextColor(trackingResult.package.logistic_status)}`}>
                      {LOGISTIC_LABELS[trackingResult.package.logistic_status] || trackingResult.package.logistic_status}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {trackingResult.package.origin_city_name} → {trackingResult.package.destination_city_name} · {trackingResult.package.weight_kg} kg
                    </div>
                  </div>
                </div>

                {/* 4 Independent Dimensions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-xs text-slate-500">1. Statut logistique</p>
                    <p className={`text-sm font-semibold mt-1 ${statusTextColor(trackingResult.package.logistic_status)}`}>
                      {LOGISTIC_LABELS[trackingResult.package.logistic_status] || trackingResult.package.logistic_status}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-xs text-slate-500">2. Localisation physique</p>
                    <p className="text-sm font-semibold text-slate-900 mt-1">
                      {trackingResult.package.current_agency_name || 'En transit inter-urbain'}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-xs text-slate-500">3. Situation financière</p>
                    <p className={`text-sm font-semibold mt-1 ${statusTextColor(trackingResult.package.financial_status)}`}>
                      {FINANCIAL_LABELS[trackingResult.package.financial_status] || trackingResult.package.financial_status}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="text-xs text-slate-500">4. Situation de livraison</p>
                    <p className={`text-sm font-semibold mt-1 ${statusTextColor(trackingResult.package.delivery_status)}`}>
                      {DELIVERY_LABELS[trackingResult.package.delivery_status] || trackingResult.package.delivery_status}
                    </p>
                  </div>
                </div>

                {/* Timeline */}
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-4">Historique des étapes du colis</h3>
                  <div className="divide-y divide-slate-100 border-t border-slate-200">
                    {trackingResult.events.map((ev: any) => (
                      <div key={ev.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-start gap-3">
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                          <div>
                            <p className="text-sm font-medium text-slate-900">
                              {LOGISTIC_LABELS[ev.new_status] || ev.new_status}
                            </p>
                            <p className="text-xs text-slate-600">{ev.notes}</p>
                          </div>
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums pl-7 sm:pl-0 sm:text-right">
                          {ev.agency_name ? `${ev.agency_name} · ` : ''}
                          {formatDateTime(ev.created_at)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {trackingResult?.type === 'SHIPMENT' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
                  <div>
                    <p className="text-xs text-slate-500">Récapitulatif d&apos;expédition</p>
                    <h2 className="text-xl font-bold font-mono text-slate-900">{trackingResult.shipment.tracking_number}</h2>
                  </div>
                  <p className="text-sm text-slate-700">
                    {trackingResult.shipment.origin_city_name} → {trackingResult.shipment.destination_city_name} · {trackingResult.shipment.service_name}
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 pr-4 font-medium">N° Colis</th>
                        <th className="py-2.5 pr-4 font-medium">Catégorie & Description</th>
                        <th className="py-2.5 pr-4 font-medium">Poids</th>
                        <th className="py-2.5 pr-4 font-medium">Agence actuelle</th>
                        <th className="py-2.5 font-medium">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {trackingResult.packages.map((p: any) => (
                        <tr key={p.tracking_number} className="hover:bg-slate-50">
                          <td className="py-3 pr-4 font-mono">
                            <button
                              type="button"
                              onClick={() => {
                                setTrackingQuery(p.tracking_number);
                                handleTrack(p.tracking_number);
                              }}
                              className="text-emerald-700 font-medium underline underline-offset-2 cursor-pointer"
                            >
                              {p.tracking_number}
                            </button>
                          </td>
                          <td className="py-3 pr-4 text-slate-700">
                            {p.category_name} · {p.description}
                          </td>
                          <td className="py-3 pr-4 font-mono tabular-nums">{p.weight_kg} kg</td>
                          <td className="py-3 pr-4 text-slate-600">{p.current_agency_name || 'En transit'}</td>
                          <td className={`py-3 font-medium ${statusTextColor(p.logistic_status)}`}>
                            {LOGISTIC_LABELS[p.logistic_status] || p.logistic_status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Quote Simulator + Online Shipment Request */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Quote Simulator */}
          <div id="tarifs" className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                <Calculator className="w-5 h-5" />
              </span>
              <h2 className="text-lg font-bold text-slate-900">Simulateur de tarif fixe</h2>
            </div>
            <p className="text-sm text-slate-600">
              Calculez votre tarif selon la grille officielle (base + poids) et l&apos;option d&apos;assurance facultative.
            </p>

            <form onSubmit={handleQuote} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ville de départ</label>
                  <select
                    value={originCityId}
                    onChange={e => setOriginCityId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {catalog?.cities.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ville de destination</label>
                  <select
                    value={destCityId}
                    onChange={e => setDestCityId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {catalog?.cities.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie de colis</label>
                  <select
                    value={categoryId}
                    onChange={e => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {catalog?.categories.map(cat => (
                      <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Poids total (kg)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={weightKg}
                    onChange={e => setWeightKg(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={insuranceOpted}
                      onChange={e => setInsuranceOpted(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Assurance facultative (1,5%)
                  </label>
                </div>
              </div>

              {insuranceOpted && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Valeur déclarée (XOF)</label>
                  <input
                    type="number"
                    min="1000"
                    step="1000"
                    value={declaredValue}
                    onChange={e => setDeclaredValue(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <button
                type="submit"
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors cursor-pointer"
              >
                Calculer le tarif
              </button>
            </form>

            {quoteError && <p className="text-sm text-red-700">{quoteError}</p>}

            {quote && (
              <div className="p-4 rounded-lg bg-emerald-50/60 border border-emerald-200 space-y-2 text-sm">
                {quote.found ? (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>Grille appliquée</span>
                      <span className="font-medium text-slate-900">{quote.ruleName}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Transport (base + poids)</span>
                      <span className="font-mono tabular-nums">{formatXof(quote.baseTariffXof)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Prime d&apos;assurance</span>
                      <span className="font-mono tabular-nums">{formatXof(quote.insuranceFeeXof)}</span>
                    </div>
                    <div className="pt-2 border-t border-emerald-200 flex justify-between font-bold text-slate-900">
                      <span>Total estimé</span>
                      <span className="font-mono tabular-nums text-emerald-700">{formatXof(quote.totalAmountXof)}</span>
                    </div>
                  </>
                ) : (
                  <p className="text-amber-700">{quote.ruleName}</p>
                )}
              </div>
            )}
          </div>

          {/* Online Shipment Request */}
          <div id="demande" className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                <Package className="w-5 h-5" />
              </span>
              <h2 className="text-lg font-bold text-slate-900">Demander une expédition en ligne</h2>
            </div>
            <p className="text-sm text-slate-600">
              Enregistrez votre intention d&apos;envoi (dépôt en agence ou enlèvement à domicile). Nos agents convertissent votre demande dès réception physique.
            </p>

            {reqSuccess && (
              <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
                {reqSuccess}
              </div>
            )}
            {reqError && (
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                {reqError}
              </div>
            )}

            <form onSubmit={handleCreateRequest} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom de l&apos;expéditeur</label>
                  <input
                    required
                    type="text"
                    value={reqForm.requesterName}
                    onChange={e => setReqForm({ ...reqForm, requesterName: e.target.value })}
                    placeholder="Ex: Kouamé Jean"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone expéditeur</label>
                  <input
                    required
                    type="text"
                    value={reqForm.requesterPhone}
                    onChange={e => setReqForm({ ...reqForm, requesterPhone: e.target.value })}
                    placeholder="+225 07 00 00 00 00"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Agence de départ</label>
                  <select
                    value={reqForm.originAgencyId}
                    onChange={e => setReqForm({ ...reqForm, originAgencyId: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {catalog?.agencies.map(a => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ville de destination</label>
                  <select
                    value={reqForm.destinationCityId}
                    onChange={e => setReqForm({ ...reqForm, destinationCityId: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {catalog?.cities.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mode de dépôt</label>
                  <select
                    value={reqForm.receptionMode}
                    onChange={e => setReqForm({ ...reqForm, receptionMode: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {getLookupOptions(catalog, 'reception_mode', [
                      { code: 'AGENCY_DROP', label: 'Dépôt physique en agence' },
                      { code: 'HOME_PICKUP', label: 'Enlèvement à domicile' },
                    ]).map(opt => (
                      <option key={opt.code} value={opt.code}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mode de réception destinataire</label>
                  <select
                    value={reqForm.deliveryMode}
                    onChange={e => setReqForm({ ...reqForm, deliveryMode: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {getLookupOptions(catalog, 'delivery_mode', [
                      { code: 'HOME_DELIVERY', label: 'Livraison à domicile (avec OTP)' },
                      { code: 'AGENCY_PICKUP', label: 'Retrait en agence (avec OTP)' },
                    ]).map(opt => (
                      <option key={opt.code} value={opt.code}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {reqForm.receptionMode === 'HOME_PICKUP' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Adresse d&apos;enlèvement</label>
                    <input
                      required
                      type="text"
                      value={reqForm.pickupAddress}
                      onChange={e => setReqForm({ ...reqForm, pickupAddress: e.target.value })}
                      placeholder="Quartier, rue, repère"
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Créneau souhaité</label>
                    <select
                      value={reqForm.pickupSlot}
                      onChange={e => setReqForm({ ...reqForm, pickupSlot: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      {getLookupOptions(catalog, 'pickup_slot', [
                        { code: '09h00 - 12h00', label: 'Matin (09h00 - 12h00)' },
                        { code: '14h00 - 17h00', label: 'Après-midi (14h00 - 17h00)' },
                      ]).map(opt => (
                        <option key={opt.code} value={opt.code}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom du destinataire</label>
                  <input
                    required
                    type="text"
                    value={reqForm.recipientName}
                    onChange={e => setReqForm({ ...reqForm, recipientName: e.target.value })}
                    placeholder="Ex: Touré Aminata"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone destinataire (pour OTP)</label>
                  <input
                    required
                    type="text"
                    value={reqForm.recipientPhone}
                    onChange={e => setReqForm({ ...reqForm, recipientPhone: e.target.value })}
                    placeholder="+225 05 00 00 00 00"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
                  <select
                    value={reqForm.categoryId}
                    onChange={e => setReqForm({ ...reqForm, categoryId: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {catalog?.categories.map(cat => (
                      <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Service</label>
                  <select
                    value={reqForm.serviceTypeId}
                    onChange={e => setReqForm({ ...reqForm, serviceTypeId: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {catalog?.serviceTypes.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Poids estimé (kg)</label>
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={reqForm.estimatedWeightKg}
                    onChange={e => setReqForm({ ...reqForm, estimatedWeightKg: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Adresse de livraison {reqForm.deliveryMode === 'HOME_DELIVERY' ? '(domicile)' : '(optionnelle)'}
                  </label>
                  <input
                    type="text"
                    required={reqForm.deliveryMode === 'HOME_DELIVERY'}
                    value={reqForm.recipientAddress}
                    onChange={e => setReqForm({ ...reqForm, recipientAddress: e.target.value })}
                    placeholder="Commune, quartier, repère de livraison"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Description du colis (optionnel)</label>
                  <input
                    type="text"
                    value={reqForm.declaredNotes}
                    onChange={e => setReqForm({ ...reqForm, declaredNotes: e.target.value })}
                    placeholder="Ex: Carton textile, pièces détachées..."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={reqSubmitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <span>{reqSubmitting ? 'Envoi en cours...' : 'Soumettre la demande d\'expédition'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        </section>

        {/* Agency Network */}
        <section id="agences" className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Réseau d&apos;agences & entrepôts</h2>
              <p className="text-sm text-slate-600">Points de dépôt, de stockage et de retrait en Côte d&apos;Ivoire.</p>
            </div>
            <div className="flex items-center gap-2 text-xs text-emerald-800 font-medium">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              <span>Contrôle strict par agence et preuve OTP</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl overflow-hidden border border-slate-200 relative h-44 bg-slate-900">
              <SafeImage
                src={APP_IMAGES.parcelQrScan}
                alt="Contrôle et étiquetage QR des colis au comptoir d'agence"
                caption="Guichet d'enregistrement & contrôle QR"
                fallbackKind="parcel"
              />
              <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent text-white">
                <p className="text-xs font-semibold text-orange-300">Réception & Étiquetage QR</p>
                <p className="text-xs text-slate-100 mt-0.5">Chaque colis est pesé, étiqueté et contrôlé dès le dépôt en agence.</p>
              </div>
            </div>
            <div className="rounded-xl overflow-hidden border border-slate-200 relative h-44 bg-slate-900">
              <SafeImage
                src={APP_IMAGES.adminControl}
                alt="Centre de pilotage des flux interurbains à Abidjan"
                caption="Centre de supervision multi-agences"
                fallbackKind="admin"
              />
              <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent text-white">
                <p className="text-xs font-semibold text-emerald-300">Supervision temps réel</p>
                <p className="text-xs text-slate-100 mt-0.5">Coordination centralisée des corridors Abidjan, San-Pédro, Bouaké et Yamoussoukro.</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {catalog?.agencies.map(ag => (
              <div
                key={ag.id}
                className={`p-4 rounded-lg border space-y-1.5 ${
                  ag.is_hub ? 'border-orange-200 bg-orange-50/40' : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <p className={`text-xs font-mono font-semibold ${ag.is_hub ? 'text-orange-700' : 'text-sky-700'}`}>
                  {ag.code} · {ag.city_name} {ag.is_hub ? '· Hub principal' : ''}
                </p>
                <p className="text-sm font-semibold text-slate-900">{ag.name}</p>
                <p className="text-xs text-slate-600 flex items-start gap-1.5">
                  <MapPin className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${ag.is_hub ? 'text-orange-600' : 'text-slate-400'}`} />
                  <span>{ag.address}</span>
                </p>
                <p className="text-xs font-mono text-slate-700 pt-1">{ag.phone}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-slate-900 text-slate-300 mt-12">
        <div className="max-w-7xl mx-auto px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <span>
            <strong className="text-white">Ivoire<span className="text-orange-400">Fret</span></strong> Logistique &amp; Transit SARL · Devise XOF · Fuseau Africa/Abidjan
          </span>
          <span className="text-slate-400">Conformité protection des données (Loi n° 2013-450)</span>
        </div>
      </footer>
    </div>
  );
}
