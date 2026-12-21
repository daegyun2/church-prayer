import { NextRequest } from 'next/server';
import { isAdminAuthenticated } from '@/lib/adminAuth';
import { jsonOk } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return jsonOk({ authenticated: isAdminAuthenticated(request) });
}
