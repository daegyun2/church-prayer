import { NextRequest, NextResponse } from 'next/server';
import { safeEqualString } from '@/lib/security';
import { isSupabaseAdminConfigured, supabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

/**
 * Supabase 무료 플랜 7일 미사용 일시정지(Pause) 방지용 Keep-Alive 엔드포인트
 * - Vercel Cron은 CRON_SECRET 환경변수 설정 시 자동으로 Authorization: Bearer <CRON_SECRET> 헤더를 전송합니다.
 * - 외부 무단 반복 호출을 막기 위해 CRON_SECRET 검증을 필수로 수행합니다.
 */
export async function GET(request: NextRequest) {
  const checkedAt = new Date().toISOString();
  const cronSecret = process.env.CRON_SECRET?.trim() || '';

  if (!cronSecret) {
    return NextResponse.json(
      {
        ok: false,
        error: 'CRON_SECRET is not configured',
        checkedAt,
      },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get('authorization') || '';
  const expectedHeader = `Bearer ${cronSecret}`;
  if (!safeEqualString(authHeader, expectedHeader)) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized', checkedAt },
      { status: 401 }
    );
  }

  if (!isSupabaseAdminConfigured || !supabaseAdmin) {
    return NextResponse.json({
      ok: true,
      mode: 'local-demo',
      checkedAt,
    });
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('events')
      .select('slug, title')
      .limit(1)
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        {
          ok: false,
          mode: 'supabase',
          error: error.message,
          checkedAt,
        },
        { status: 500 }
      );
    }

    // 보관 기간(retention_until)이 지난 행사 데이터 자동 삭제 (하루 1회)
    const { data: purged, error: purgeError } = await supabaseAdmin.rpc('purge_expired_events');
    if (purgeError) console.error('purge_expired_events:', purgeError.message);

    return NextResponse.json({
      ok: true,
      mode: 'supabase',
      status: 'alive',
      purgedEvents: purgeError ? null : purged,
      event: data?.slug ?? null,
      checkedAt,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        mode: 'supabase',
        error: err instanceof Error ? err.message : 'Unknown error',
        checkedAt,
      },
      { status: 500 }
    );
  }
}
