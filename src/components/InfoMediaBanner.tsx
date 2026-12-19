import React, { useEffect, useState } from 'react';
import { Boxes, CreditCard, Info, KeyRound, Package, ShieldCheck, Truck } from 'lucide-react';

export const APP_IMAGES = {
  heroAbidjan: '/src/assets/images/hero_logistics_abidjan_1795109055292.jpg',
  avatarDirector: '/src/assets/images/avatar_agency_director_1795109056023.jpg',
  warehouseRacking: '/src/assets/images/info_warehouse_racking_1795114116833.jpg',
  parcelQrScan: '/src/assets/images/info_parcel_qr_inspection_1795114120284.jpg',
  highwayFleet: '/src/assets/images/info_highway_fleet_ci_1795114119661.jpg',
  otpDelivery: '/src/assets/images/info_otp_last_mile_1795114119451.jpg',
  agencyPayment: '/src/assets/images/info_agency_mobile_money_1795114119956.jpg',
  adminControl: '/src/assets/images/info_admin_control_team_1795114120551.jpg',
} as const;

type FallbackKind = 'warehouse' | 'parcel' | 'fleet' | 'otp' | 'payment' | 'admin';

function FallbackIcon({ kind }: { kind: FallbackKind }) {
  if (kind === 'warehouse') return <Boxes className="w-7 h-7 text-indigo-500" />;
  if (kind === 'fleet') return <Truck className="w-7 h-7 text-orange-500" />;
  if (kind === 'otp') return <KeyRound className="w-7 h-7 text-emerald-600" />;
  if (kind === 'payment') return <CreditCard className="w-7 h-7 text-sky-600" />;
  if (kind === 'admin') return <ShieldCheck className="w-7 h-7 text-indigo-600" />;
  return <Package className="w-7 h-7 text-orange-500" />;
}

interface SafeImageProps {
  src: string;
  alt: string;
  caption?: string;
  fallbackKind?: FallbackKind;
  className?: string;
}

export function SafeImage({
  src,
  alt,
  caption,
  fallbackKind = 'parcel',
  className = 'w-full h-full object-cover',
}: SafeImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed) {
    return (
      <div className="w-full h-full bg-gradient-to-br from-slate-100 via-orange-50/40 to-emerald-50/40 flex flex-col items-center justify-center p-4 text-center">
        <FallbackIcon kind={fallbackKind} />
        <p className="text-xs font-medium text-slate-700 mt-2">{caption || alt}</p>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

interface ModuleInfoBannerProps {
  imageSrc: string;
  imageAlt: string;
  imageLabel: string;
  fallbackKind?: FallbackKind;
  kicker: string;
  title: string;
  description: string;
  highlights: string[];
  accent?: 'orange' | 'emerald' | 'sky' | 'indigo';
}

const ACCENT_MAP = {
  orange: {
    bg: 'bg-gradient-to-r from-white via-white to-orange-50/50',
    kicker: 'text-orange-700',
    bullet: 'text-orange-600',
  },
  emerald: {
    bg: 'bg-gradient-to-r from-white via-white to-emerald-50/50',
    kicker: 'text-emerald-700',
    bullet: 'text-emerald-700',
  },
  sky: {
    bg: 'bg-gradient-to-r from-white via-white to-sky-50/50',
    kicker: 'text-sky-700',
    bullet: 'text-sky-600',
  },
  indigo: {
    bg: 'bg-gradient-to-r from-white via-white to-indigo-50/50',
    kicker: 'text-indigo-700',
    bullet: 'text-indigo-600',
  },
};

export function ModuleInfoBanner({
  imageSrc,
  imageAlt,
  imageLabel,
  fallbackKind = 'parcel',
  kicker,
  title,
  description,
  highlights,
  accent = 'orange',
}: ModuleInfoBannerProps) {
  const palette = ACCENT_MAP[accent];

  return (
    <div className={`${palette.bg} border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch`}>
      <div className="lg:col-span-4 relative min-h-[160px] max-h-[210px] lg:max-h-none bg-slate-900 overflow-hidden">
        <SafeImage src={imageSrc} alt={imageAlt} caption={imageLabel} fallbackKind={fallbackKind} />
        <div className="absolute inset-x-0 bottom-0 px-4 py-2.5 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent text-white">
          <p className="text-xs font-medium text-slate-100">{imageLabel}</p>
        </div>
      </div>

      <div className="lg:col-span-8 p-5 flex flex-col justify-center space-y-2.5">
        <div className={`flex items-center gap-1.5 text-xs font-semibold ${palette.kicker}`}>
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span>{kicker}</span>
        </div>
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
        <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">{description}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs text-slate-700">
          {highlights.map((item, idx) => (
            <div key={idx} className="flex items-start gap-1.5">
              <span className={`font-mono font-bold ${palette.bullet}`}>0{idx + 1}.</span>
              <span>{item}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
