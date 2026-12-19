import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, UserPlus, X } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import type { AuthUser } from '../types.ts';
import { APP_IMAGES, SafeImage } from './InfoMediaBanner.tsx';

interface LoginModalProps {
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
  notice?: string;
}

export function LoginModal({ onClose, onSuccess, notice }: LoginModalProps) {
  const [setupChecked, setSetupChecked] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);

  // Standard login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // First-run Super Admin setup state
  const [setupForm, setSetupForm] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ needsSetup: boolean }>('/api/auth/setup-status')
      .then(res => {
        if (!cancelled) {
          setNeedsSetup(Boolean(res.needsSetup));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSetupChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser; token?: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      if (res.token) {
        setAuthToken(res.token);
      }
      onSuccess(res.user);
    } catch (err: any) {
      setError(err.message || 'Échec de connexion.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (setupForm.password.length < 8) {
      setError('Le mot de passe administrateur doit contenir au moins 8 caractères.');
      return;
    }
    if (setupForm.password !== setupForm.confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser; token?: string }>('/api/auth/setup-admin', {
        method: 'POST',
        body: JSON.stringify({
          firstName: setupForm.firstName.trim(),
          lastName: setupForm.lastName.trim(),
          phone: setupForm.phone.trim(),
          email: setupForm.email.trim(),
          password: setupForm.password,
        }),
      });
      if (res.token) {
        setAuthToken(res.token);
      }
      onSuccess(res.user);
    } catch (err: any) {
      setError(err.message || "Impossible d'initialiser le compte administrateur.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden shadow-xl">
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-950 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-orange-600 flex items-center justify-center">
              {needsSetup ? <UserPlus className="w-3.5 h-3.5 text-white" /> : <Lock className="w-3.5 h-3.5 text-white" />}
            </div>
            <h2 className="text-base font-bold">
              {needsSetup ? 'Initialisation du premier Administrateur' : "Connexion à l'espace IvoireFret"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {notice && (
          <div className="px-6 py-3 bg-amber-50 border-b border-amber-200 text-xs font-medium text-amber-900">
            {notice}
          </div>
        )}

        {!setupChecked ? (
          <div className="p-10 text-center text-sm text-slate-500">Vérification de la configuration d&apos;accès...</div>
        ) : needsSetup ? (
          <form onSubmit={handleSetupSubmit} className="p-6 space-y-4">
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 leading-relaxed">
              Aucun compte utilisateur n&apos;est encore enregistré sur cette instance de production. Créez le premier compte{' '}
              <strong>Super Administrateur</strong> pour configurer vos agences, équipes, clients et transporteurs.
            </div>

            {error && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Prénom</label>
                <input
                  type="text"
                  required
                  value={setupForm.firstName}
                  onChange={e => setSetupForm({ ...setupForm, firstName: e.target.value })}
                  placeholder="Ex: Kouadio"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nom</label>
                <input
                  type="text"
                  required
                  value={setupForm.lastName}
                  onChange={e => setSetupForm({ ...setupForm, lastName: e.target.value })}
                  placeholder="Ex: N'Guessan"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Adresse e-mail professionnelle</label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={setupForm.email}
                  onChange={e => setSetupForm({ ...setupForm, email: e.target.value })}
                  placeholder="admin@votre-entreprise.ci"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
                <input
                  type="text"
                  required
                  value={setupForm.phone}
                  onChange={e => setSetupForm({ ...setupForm, phone: e.target.value })}
                  placeholder="+225 07 00 00 00 00"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mot de passe (min. 8 caractères)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={setupForm.password}
                  onChange={e => setSetupForm({ ...setupForm, password: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Confirmer le mot de passe</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={setupForm.confirmPassword}
                  onChange={e => setSetupForm({ ...setupForm, confirmPassword: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Initialisation...' : 'Créer le Super Administrateur et ouvrir la plateforme'}
            </button>
          </form>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-200">
            <form onSubmit={handleLoginSubmit} className="md:col-span-6 p-6 space-y-4">
              {error && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Adresse e-mail</label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="nom@ivoirefret.ci"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mot de passe</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Vérification...' : 'Se connecter'}
              </button>
            </form>

            <div className="md:col-span-6 p-6 bg-slate-50 flex flex-col justify-between gap-4">
              <div className="h-32 rounded-lg overflow-hidden border border-slate-200 relative bg-slate-900">
                <SafeImage
                  src={APP_IMAGES.adminControl}
                  alt="Centre de pilotage logistique IvoireFret"
                  caption="Contrôle RBAC multi-agences"
                  fallbackKind="admin"
                />
                <div className="absolute inset-x-0 bottom-0 px-3 py-2 bg-gradient-to-t from-slate-950/85 to-transparent text-white">
                  <p className="text-xs font-medium text-orange-200">Accès cloisonné par fonction et agence</p>
                </div>
              </div>
              <div className="space-y-2 text-xs text-slate-600 leading-relaxed">
                <div className="flex items-center gap-2 font-semibold text-slate-800">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Sécurité des accès professionnels</span>
                </div>
                <p>
                  Chaque compte est restreint selon son rôle, ses agences d&apos;affectation et ses menus autorisés.
                </p>
                <p className="text-slate-500">
                  En cas d&apos;oubli d&apos;identifiants ou de compte désactivé, contactez l&apos;administrateur de votre organisation.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
