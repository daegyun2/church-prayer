'use client';

import { useState } from 'react';
import { LogoMark } from '@/components/member/icons';
import { AdminApiError, adminFetch } from '@/lib/admin/api';

export function LoginForm({ onLoggedIn }: { onLoggedIn: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    try {
      await adminFetch('/api/admin/login', { body: { password } });
      setPassword('');
      onLoggedIn();
    } catch (err) {
      if (err instanceof AdminApiError) {
        if (err.code === 'locked') setError(`로그인을 너무 많이 실패했습니다. ${err.data.retryAfter ?? 300}초 후 다시 시도해 주세요.`);
        else if (err.code === 'wrong_password') setError(`비밀번호가 맞지 않습니다. (남은 시도 ${err.data.remaining ?? '-'}회)`);
        else if (err.code === 'server_not_configured') setError('서버 설정(ADMIN_PASSWORD 등)이 필요합니다.');
        else setError('로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      } else setError('인터넷 연결을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <LogoMark size={40} className="mx-auto text-accent" />
      <h1 className="mt-3 text-center text-[24px] font-bold text-ink">관리자 로그인</h1>
      <form
        className="mt-8 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor="admin-pw" className="text-[16px] font-semibold text-ink">
          비밀번호
        </label>
        <input
          id="admin-pw"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="h-14 rounded-ui border border-field-line bg-white px-4 text-[18px]"
        />
        {error && <p className="text-[15px] font-semibold text-danger">{error}</p>}
        <button type="submit" disabled={busy || !password} className="mt-2 h-14 rounded-ui bg-accent text-[18px] font-bold text-accent-fg disabled:opacity-40">
          {busy ? '확인 중…' : '로그인'}
        </button>
      </form>
    </main>
  );
}
