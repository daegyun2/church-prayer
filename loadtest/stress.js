// k6 가혹 조건 테스트 — 모든 기기가 같은 순간에 요청 (loadtest/README.md "가혹 조건")
//
//   -e TEST=spike      1. 순간 몰림: VUS대가 1초 안에 chat_feed 폴링 + touch_participant 각 1회
//   -e TEST=reconnect  2. 재접속 폭풍: VUS대가 동시에 첫 화면 GET + chat_feed 최근 200개 + touch
//   -e TEST=submit     3. 전송 폭주: VUS대가 10초 안에 기도 1건씩
//   -e TEST=dup        4. 중복 전송: 기기마다 같은 client_request_id로 동시에 3번 (기본 20대, 기기 번호 2001~)
//
// 필수: BASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, EVENT_SLUG, EVENT_ID(행사 uuid), START_AT(시작 시각, epoch ms)
// 실제 행사(newyear-2026)는 -e ALLOW_PROD=1 일 때만.
// 기기 UUID는 member.js와 같은 패턴 (00000000-0000-4000-9000-<번호>) → cleanup.sql로 함께 정리된다.

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/$/, '');
const SUPABASE_URL = (__ENV.SUPABASE_URL || '').replace(/\/$/, '');
const ANON = __ENV.SUPABASE_ANON_KEY || '';
const SLUG = __ENV.EVENT_SLUG || 'dev';
const EVENT_ID = __ENV.EVENT_ID || '';
const TEST = __ENV.TEST || '';
const START_AT = Number(__ENV.START_AT || 0);
const VUS = Number(__ENV.VUS || (TEST === 'dup' ? 20 : 1000));
const OFFSET = Number(__ENV.DEVICE_OFFSET || (TEST === 'dup' ? 2000 : 0));

if (!BASE_URL || !SUPABASE_URL || !ANON || !EVENT_ID || !START_AT) throw new Error('BASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY, EVENT_ID, START_AT 필요');
if (!['spike', 'reconnect', 'submit', 'dup'].includes(TEST)) throw new Error('TEST=spike|reconnect|submit|dup');
if (SLUG === 'newyear-2026' && __ENV.ALLOW_PROD !== '1') throw new Error('실제 행사 대상은 -e ALLOW_PROD=1 필요');

const LIMITS = {
  spike: { 'http_req_failed': ['rate<0.01'], 'http_req_duration': ['max<3000'] },
  reconnect: { 'http_req_failed': ['rate<0.01'], wall_ms: ['max<10000'] },
  submit: { 'http_req_failed': ['rate<0.01'], 'http_req_duration{name:submit_prayer}': ['p(95)<3000'] },
  dup: { 'http_req_failed': ['rate<0.01'] },
};

const NAMES = ['page', 'touch', 'feed_poll', 'feed_resync', 'consent', 'submit_prayer'];
const extra = {};
for (const n of NAMES) {
  extra[`http_req_duration{name:${n}}`] = ['p(95)<600000'];
  extra[`http_reqs{name:${n}}`] = ['count>=0'];
}
for (const src of ['app', 'vercel', 'supabase', 'other']) for (const code of ['403', '429', '5xx']) extra[`blocked_responses{src:${src},code:${code}}`] = ['count>=0'];
const DUP_CODES = ['ok', 'duplicate', 'rate_limited', 'server_error', 'bad_request', 'http200', 'http429', 'http500', 'http502', 'http503'];
for (const code of DUP_CODES) extra[`dup_status{code:${code}}`] = ['count>=0'];

export const options = {
  scenarios: { burst: { executor: 'per-vu-iterations', vus: VUS, iterations: 1, maxDuration: '3m' } },
  thresholds: { ...extra, ...LIMITS[TEST] },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const wallMs = new Trend('wall_ms', true); // START_AT부터 이 기기의 요청이 모두 끝날 때까지
const blocked = new Counter('blocked_responses');
const okSubmit = new Counter('submit_ok');
const dupStatus = new Counter('dup_status'); // tag code: ok | duplicate | 기타
let samples = 0;

const sb = { apikey: ANON, Authorization: `Bearer ${ANON}` };
const api = { 'Content-Type': 'application/json', Origin: BASE_URL };
const deviceId = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;

function classify(res, name) {
  const st = res.status;
  if (st !== 403 && st !== 429 && st < 500) return;
  const code = st >= 500 ? '5xx' : String(st);
  let appCode = '';
  try {
    appCode = res.json('code') || '';
  } catch {
    appCode = '';
  }
  const src = (res.url || '').startsWith(SUPABASE_URL) ? 'supabase' : appCode ? 'app' : res.headers['X-Vercel-Id'] || res.headers['X-Vercel-Mitigated'] ? 'vercel' : 'other';
  blocked.add(1, { src, code });
  if (samples++ < 8) console.warn(`[${name}] ${st} src=${src} code=${appCode} mitigated=${res.headers['X-Vercel-Mitigated'] || '-'} body=${String(res.body).slice(0, 120)}`);
}

function waitForStart() {
  const ms = START_AT - Date.now();
  if (ms > 0) sleep(ms / 1000);
}

const feedUrl = (q) => `${SUPABASE_URL}/rest/v1/chat_feed?select=feed_seq,chat_seq,display_name,content,created_at&event_id=eq.${EVENT_ID}&${q}`;
const touchReq = (id) => ({
  method: 'POST',
  url: `${SUPABASE_URL}/rest/v1/rpc/touch_participant`,
  body: JSON.stringify({ p_event_slug: SLUG, p_participant_id: id }),
  params: { headers: { ...sb, 'Content-Type': 'application/json' }, tags: { name: 'touch' } },
});

export default function () {
  const n = OFFSET + __VU;
  const id = deviceId(n);

  if (TEST === 'dup') {
    // 준비: 새 기기라 동의 먼저 (시작 전)
    http.post(`${BASE_URL}/api/public/consent`, JSON.stringify({ participantId: id, name: `중복테스트${n}` }), { headers: api, tags: { name: 'consent' } });
  }

  waitForStart();

  if (TEST === 'spike') {
    // 1초 안에 흩어서 (같은 밀리초에 1,000개가 동시에 열리는 것은 실제로도 없으므로)
    sleep(Math.random());
    const res = http.batch([
      { method: 'GET', url: feedUrl('feed_seq=gt.0&order=feed_seq.asc&limit=100'), params: { headers: sb, tags: { name: 'feed_poll' } } },
      touchReq(id),
    ]);
    res.forEach((r, i) => classify(r, i ? 'touch' : 'feed_poll'));
    check(res, { 'all 200': (rs) => rs.every((r) => r.status === 200) });
  } else if (TEST === 'reconnect') {
    const res = http.batch([
      { method: 'GET', url: `${BASE_URL}/`, params: { headers: api, tags: { name: 'page' } } },
      { method: 'GET', url: feedUrl('order=feed_seq.desc&limit=200'), params: { headers: sb, tags: { name: 'feed_resync' } } },
      touchReq(id),
    ]);
    res.forEach((r, i) => classify(r, ['page', 'feed_resync', 'touch'][i]));
    check(res, { 'all 200': (rs) => rs.every((r) => r.status === 200) });
  } else if (TEST === 'submit') {
    sleep(Math.random() * 10); // 10초 안에 고르게
    const res = http.post(
      `${BASE_URL}/api/public/prayer`,
      JSON.stringify({ participantId: id, name: `부하테스트${n}`, content: `가혹3 전송 폭주 기도 ${n}`, namePublic: true, contentPublic: true, clientRequestId: uuidv4() }),
      { headers: api, tags: { name: 'submit_prayer' } }
    );
    classify(res, 'submit_prayer');
    let ok = false;
    try {
      ok = res.status === 200 && res.json('ok') === true;
    } catch {
      ok = false;
    }
    if (ok) okSubmit.add(1);
    check(res, { 'submit ok': () => ok });
  } else if (TEST === 'dup') {
    const body = JSON.stringify({ participantId: id, name: `중복테스트${n}`, content: `가혹4 중복 전송 ${n}`, namePublic: true, contentPublic: true, clientRequestId: uuidv4() });
    const req = { method: 'POST', url: `${BASE_URL}/api/public/prayer`, body, params: { headers: api, tags: { name: 'submit_prayer' } } };
    const res = http.batch([req, req, req]);
    res.forEach((r) => {
      classify(r, 'submit_prayer');
      let code = `http${r.status}`;
      try {
        code = r.json('code') || code;
      } catch {
        // 그대로
      }
      dupStatus.add(1, { code });
    });
    check(res, { '3건 모두 200': (rs) => rs.every((r) => r.status === 200) });
  }

  wallMs.add(Date.now() - START_AT);
}

export function handleSummary(data) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const m = (k) => data.metrics[k];
  const v = (k, s) => (m(k) && m(k).values[s] !== undefined ? m(k).values[s] : null);
  const c = (k) => (m(k) ? m(k).values.count : 0);
  const ms = (x) => (x === null ? '-' : `${Math.round(x)}ms`);
  const L = [];
  L.push(`가혹 조건 ${TEST} (${stamp}) — ${VUS}대, slug=${SLUG}`);
  L.push(`요청 ${c('http_reqs')}건, 실패율 ${((v('http_req_failed', 'rate') || 0) * 100).toFixed(2)}%, 응답 p95 ${ms(v('http_req_duration', 'p(95)'))}, 최대 ${ms(v('http_req_duration', 'max'))}`);
  L.push(`시작부터 마지막 기기 완료까지(wall) 최대 ${ms(v('wall_ms', 'max'))}, p95 ${ms(v('wall_ms', 'p(95)'))}`);
  for (const n of NAMES) if (c(`http_reqs{name:${n}}`)) L.push(`  ${n.padEnd(14)} ${c(`http_reqs{name:${n}}`)}건  p95 ${ms(v(`http_req_duration{name:${n}}`, 'p(95)'))}  최대 ${ms(v(`http_req_duration{name:${n}}`, 'max'))}`);
  const st = [];
  for (const src of ['app', 'vercel', 'supabase', 'other']) for (const code of ['403', '429', '5xx']) if (c(`blocked_responses{src:${src},code:${code}}`)) st.push(`${code}(${src}) ${c(`blocked_responses{src:${src},code:${code}}`)}`);
  L.push(`상태 코드: ${st.length ? st.join(', ') : '403·429·5xx 0건'}`);
  if (TEST === 'submit') L.push(`전송 성공 ${c('submit_ok')}건`);
  if (TEST === 'dup') {
    const parts = DUP_CODES.filter((code) => c(`dup_status{code:${code}}`)).map((code) => `${code} ${c(`dup_status{code:${code}}`)}`);
    L.push(`중복 응답 ${c('dup_status')}건: ${parts.join(', ') || '-'} (기타 코드는 합계와 차이로 확인)`);
  }
  L.push(`받은 데이터 ${(c('data_received') / 1048576).toFixed(1)}MB`);
  const res = Object.entries(LIMITS[TEST]).map(([k]) => `${k} ${Object.values(m(k)?.thresholds || {}).every((t) => t.ok) ? '통과' : '실패'}`);
  L.push(`기준: ${res.join(' / ')}`);
  return {
    stdout: `\n${L.join('\n')}\n`,
    [`loadtest/results/stress-${TEST}-${stamp}.json`]: JSON.stringify(data, null, 2),
    [`loadtest/results/stress-${TEST}-${stamp}.txt`]: `${L.join('\n')}\n`,
  };
}
