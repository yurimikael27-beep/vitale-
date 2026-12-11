import React, { useState } from 'react';
import { Lock, Mail, ShieldCheck } from 'lucide-react';
import { signInWithGoogle, setStaffSessionToken } from '../lib/firebase.ts';
import { FeedbackBanner } from './UI.tsx';

export function LoginView({
  onStaffSignedIn,
}: {
  onStaffSignedIn: () => Promise<void>;
}) {
  const [mode, setMode] = useState<'google' | 'password'>('google');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGoogleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithGoogle();
      await onStaffSignedIn();
    } catch (err) {
      console.error(err);
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir o login com Google.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setError(data.error || 'Falha ao validar e-mail e senha.');
        return;
      }
      setStaffSessionToken(data.token);
      await onStaffSignedIn();
    } catch {
      setError('Erro de conexão ao tentar entrar. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F7F8F6]">
      {/* Left Brand Panel */}
      <div className="lg:col-span-5 bg-[#0B3B2E] text-white p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg border border-[#C59B43]/50 bg-[#0F4C3A] flex items-center justify-center shrink-0">
              <svg
                viewBox="0 0 24 24"
                className="w-5 h-5 text-[#C59B43]"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
              >
                <path d="M7 4c-2.2 0-3.5 1.8-3.5 4.2 0 3.2 1.8 6.8 2.8 10.2.3 1.1 1.4 1.6 2.2.8l1.6-2.2c.9-1.2 2.9-1.2 3.8 0l1.6 2.2c.8.8 1.9.3 2.2-.8 1-3.4 2.8-7 2.8-10.2C20.5 5.8 19.2 4 17 4c-1.8 0-3.2 1.1-5 1.1S8.8 4 7 4z" />
              </svg>
            </div>
            <div>
              <h1 className="font-serif text-2xl font-bold tracking-tight text-white">
                Vitale
              </h1>
              <p className="text-xs text-[#C59B43] tracking-wide">
                Clínica Integrada
              </p>
            </div>
          </div>

          <div className="mt-14 max-w-md">
            <h2 className="font-serif text-3xl lg:text-4xl font-semibold leading-tight text-white text-balance">
              Gestão odontológica com precisão clínica e financeira.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-white/75">
              Agenda integrada sem conflitos, prontuário completo de pacientes, controle rigoroso de produção por dentista executante, recebimentos parciais e comissionamento transparente.
            </p>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-white/10 space-y-2 text-xs text-white/70">
          <div className="flex items-center gap-2 text-[#E5C881]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Acesso autenticado por perfil (Administrador, Recepção e Dentista)</span>
          </div>
          <p>
            Auditoria de alterações, exportação LGPD e banco PostgreSQL persistente.
          </p>
        </div>
      </div>

      {/* Right Sign-in Panel */}
      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white border border-[#E4E8E5] rounded-xl p-8">
          <div className="mb-6">
            <h3 className="text-xl font-semibold text-[#11221C]">
              Acessar o sistema
            </h3>
            <p className="text-sm text-[#52635D] mt-1">
              Entre com sua conta Google autorizada ou credenciais da equipe.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F3F5F2] rounded-lg mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('google');
                setError('');
              }}
              className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'google'
                  ? 'bg-white text-[#11221C] shadow-sm'
                  : 'text-[#52635D] hover:text-[#11221C]'
              }`}
            >
              Conta Google
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('password');
                setError('');
              }}
              className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'password'
                  ? 'bg-white text-[#11221C] shadow-sm'
                  : 'text-[#52635D] hover:text-[#11221C]'
              }`}
            >
              E-mail e Senha
            </button>
          </div>

          {error && (
            <div className="mb-5">
              <FeedbackBanner type="error" message={error} onClose={() => setError('')} />
            </div>
          )}

          {mode === 'google' ? (
            <div className="space-y-4">
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleSignIn}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] disabled:opacity-60 rounded-lg transition-colors"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"
                  />
                </svg>
                {loading ? 'Autenticando...' : 'Entrar com Google'}
              </button>
              <p className="text-xs text-[#6B7B75] leading-relaxed">
                O administrador principal da clínica utiliza a conta Google vinculada. Novos usuários da equipe podem ser liberados pelo Administrador em Configurações.
              </p>
            </div>
          ) : (
            <form onSubmit={handlePasswordSignIn} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#11221C] mb-1.5">
                  E-mail profissional
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#6B7B75] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="profissional@vitaleclinica.com.br"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-[#E4E8E5] rounded-lg focus:outline-none focus:border-[#0F4C3A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#11221C] mb-1.5">
                  Senha
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#6B7B75] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-[#E4E8E5] rounded-lg focus:outline-none focus:border-[#0F4C3A]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full px-4 py-2.5 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#145D47] disabled:opacity-60 rounded-lg transition-colors"
              >
                {loading ? 'Entrando...' : 'Entrar no sistema'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
