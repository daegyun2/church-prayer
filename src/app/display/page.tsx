import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { DisplayApp } from '@/components/display/DisplayApp';
import { brush } from '@/app/displayFonts';
import { DISPLAY_COOKIE_NAME, isDisplayToken } from '@/lib/server/displayAuth';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'LED 송출', robots: { index: false, follow: false } };

export default async function DisplayPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const key = typeof params.key === 'string' ? params.key : null;
  // 최초 접속 /display?key=... → 쿠키 저장 라우트로 (저장 후 키 없는 /display로 돌아옴)
  if (key) redirect(`/api/display/auth?key=${encodeURIComponent(key)}`);

  const token = (await cookies()).get(DISPLAY_COOKIE_NAME)?.value;
  if (!isDisplayToken(token)) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-night-900 p-8 text-center text-warm-50">
        <div>
          <h1 className="text-3xl font-bold">LED 송출 화면</h1>
          <p className="mt-4 text-xl text-warm-300">
            {params.denied ? '접속 키가 맞지 않습니다.' : '접속 키가 필요합니다.'}
            <br />
            주소 끝에 <code className="rounded bg-night-800 px-2">?key=DISPLAY_KEY</code>를 붙여 한 번 열어 주세요.
          </p>
        </div>
      </main>
    );
  }
  return (
    <div className={brush.variable}>
      <DisplayApp />
    </div>
  );
}
