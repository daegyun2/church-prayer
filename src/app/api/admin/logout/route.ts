import { NextRequest, NextResponse } from 'next/server';
import { clearAdminSessionCookie } from '@/lib/adminAuth';
import { isSameOriginRequest } from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ ok: false }, { status: 403 });
  const response = NextResponse.json({ ok: true });
  clearAdminSessionCookie(response);
  return response;
}
