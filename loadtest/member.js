// k6 부하 테스트 — 송구영신예배 당일 흐름 시뮬레이션 (실제와 같은 경로)
//
//   폴링·heartbeat → Supabase 직접 (chat_feed REST 4초, touch_participant RPC 30초, 60초마다 최근 200개 재조회)
//   동의·기도·채팅 전송 → Vercel API (/api/public/*)
//
// 시나리오 (시작 기준 경과 시간)
//   0~2분   ramp   : 0 → VUS명 접속·동의
//   2~7분   burst  : 약 70%가 기도제목 전송(앞쪽에 몰림), 채팅 시작
//   7~20분  steady : 폴링 유지, 가끔 채팅
//   20~25분 down   : 점점 종료
//
// 실행 방법은 loadtest/README.md.
//
// 필수 환경 변수 (-e 로 전달)
//   BASE_URL           대상 배포 주소 (예: https://cheomdan-prayer.vercel.app)
//   SUPABASE_URL       https://<ref>.supabase.co
//   SUPABASE_ANON_KEY  anon 키 (공개 키)
//   EVENT_SLUG         대상 배포가 쓰는 slug (기본 dev). Production이면 newyear-2026
// 선택
//   ALLOW_PROD=1       EVENT_SLUG=newyear-2026(실제 행사)를 허용. 이 값이 없으면 실제 행사로는 실행되지 않는다
//   VUS                최대 동시 접속, 기본 600
//   TIME_SCALE         시간 축소 비율 (기본 1). 예: 0.2 → 25분 시나리오를 5분으로 (사전 점검용)
//   VERCEL_BYPASS      Preview 보호(Deployment Protection) 우회 토큰
//   SEND               0이면 전송 없이 폴링만 (Vercel 호출 최소)

import http from 'k6/http';
import exec from 'k6/execution';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/$/, '');
const SUPABASE_URL = (__ENV.SUPABASE_URL || '').replace(/\/$/, '');
const ANON = __ENV.SUPABASE_ANON_KEY || '';
const SLUG = __ENV.EVENT_SLUG || 'dev';
const VUS = Number(__ENV.VUS || 600);
const SCALE = Number(__ENV.TIME_SCALE || 1);
const SEND = __ENV.SEND !== '0';
const PROD_SLUG = 'newyear-2026';

if (!BASE_URL || !SUPABASE_URL || !ANON) {
  throw new Error('BASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY 환경 변수가 필요합니다 (loadtest/README.md 참고)');
}
if (SLUG === PROD_SLUG && __ENV.ALLOW_PROD !== '1') {
  throw new Error('실제 행사(newyear-2026) 대상 실행은 -e ALLOW_PROD=1 을 명시했을 때만 허용됩니다.');
}
if (!(SCALE > 0 && SCALE <= 1)) throw new Error('TIME_SCALE은 0보다 크고 1 이하');

// 경과 시간(초) 구간 — TIME_SCALE 적용
const T = { rampEnd: 120 * SCALE, burstEnd: 420 * SCALE, steadyEnd: 1200 * SCALE, end: 1500 * SCALE };
const dur = (sec) => `${Math.max(1, Math.round(sec))}s`;

const NAMES = ['page', 'consent', 'touch', 'feed_poll', 'feed_resync', 'submit_prayer', 'submit_chat'];
const PHASES = ['ramp', 'burst', 'steady', 'down'];

// 구간별 p95를 요약에 남기기 위한 느슨한 임계값(통과 여부와 무관, 지표 수집용)
const phaseThresholds = {};
for (const n of NAMES) {
  phaseThresholds[`http_req_duration{name:${n}}`] = ['p(95)<600000'];
  phaseThresholds[`http_reqs{name:${n}}`] = ['count>=0'];
  for (const p of PHASES) {
    phaseThresholds[`http_req_duration{name:${n},phase:${p}}`] = ['p(95)<600000'];
    phaseThresholds[`http_reqs{name:${n},phase:${p}}`] = ['count>=0'];
  }
}

export const options = {
  scenarios: {
    members: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: dur(T.rampEnd), target: VUS },
        { duration: dur(T.steadyEnd - T.rampEnd), target: VUS },
        { duration: dur(T.end - T.steadyEnd), target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    ...phaseThresholds, // 아래 실제 기준이 같은 키를 덮어쓴다
    http_req_failed: ['rate<0.01'], // 오류율 1% 미만
    'http_req_duration{name:feed_poll}': ['p(95)<800'],
    'http_req_duration{name:touch}': ['p(95)<800'],
    'http_req_duration{name:consent}': ['p(95)<2000'],
    'http_req_duration{name:submit_prayer}': ['p(95)<2000'],
    'http_req_duration{name:submit_chat}': ['p(95)<2000'],
    submit_rejected: ['count<10'], // 속도 제한·마감 등으로 거절된 전송
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const submitRejected = new Counter('submit_rejected');
const prayersSentCount = new Counter('prayers_sent');
const chatsSentCount = new Counter('chats_sent');
const feedRows = new Trend('feed_rows_per_poll');

const sbHeaders = { apikey: ANON, Authorization: `Bearer ${ANON}` };
const apiHeaders = { 'Content-Type': 'application/json', Origin: BASE_URL };
if (__ENV.VERCEL_BYPASS) apiHeaders['x-vercel-protection-bypass'] = __ENV.VERCEL_BYPASS;

// 정리할 때 정확히 골라 지울 수 있도록 고정 패턴의 기기 UUID (… -4000-9000-<VU 번호>)
function deviceId(vu) {
  return `00000000-0000-4000-9000-${String(vu).padStart(12, '0')}`;
}

function elapsedSec() {
  return (Date.now() - exec.scenario.startTime) / 1000;
}

function phaseNow() {
  const t = elapsedSec();
  if (t < T.rampEnd) return 'ramp';
  if (t < T.burstEnd) return 'burst';
  if (t < T.steadyEnd) return 'steady';
  return 'down';
}

const uniform = (a, b) => a + Math.random() * (b - a);

// VU마다 따로 갖는 상태 (모듈 변수는 VU별로 분리된다)
let started = false;
let eventId = null;
let lastFeedSeq = 0;
let lastTouch = 0;
let lastResync = 0;
let prayerAt = null; // 기도 보낼 시각(경과 초). null이면 보내지 않음
let chatAts = []; // 채팅 보낼 시각들(경과 초), 오름차순

function planSends() {
  // 약 70%가 2~7분 사이에 기도제목 1건. 앞쪽(2~4분)에 몰리도록 제곱 분포
  prayerAt = Math.random() < 0.7 ? T.rampEnd + (T.burstEnd - T.rampEnd) * Math.random() ** 2 : null;
  const chats = [];
  // 2~7분: 60%가 1건, 그중 30%는 1건 더
  if (Math.random() < 0.6) chats.push(uniform(T.rampEnd, T.burstEnd));
  if (chats.length && Math.random() < 0.3) chats.push(uniform(T.rampEnd, T.burstEnd));
  // 7~20분: 가끔 — 40%가 1건
  if (Math.random() < 0.4) chats.push(uniform(T.burstEnd, T.steadyEnd));
  chatAts = chats.sort((a, b) => a - b);
}

function tags(name) {
  return { name, phase: phaseNow() };
}

function touch(id) {
  const res = http.post(
    `${SUPABASE_URL}/rest/v1/rpc/touch_participant`,
    JSON.stringify({ p_event_slug: SLUG, p_participant_id: id }),
    { headers: { ...sbHeaders, 'Content-Type': 'application/json' }, tags: tags('touch') }
  );
  check(res, { 'touch 200': (r) => r.status === 200 });
  lastTouch = Date.now();
  if (res.status === 200) {
    const info = res.json();
    if (info && info.event_id) eventId = info.event_id;
  }
}

function submit(path, body, name) {
  const res = http.post(`${BASE_URL}${path}`, JSON.stringify(body), { headers: apiHeaders, tags: tags(name) });
  let ok = false;
  try {
    ok = res.status === 200 && res.json('ok') === true;
  } catch {
    ok = false;
  }
  check(res, { [`${name} ok`]: () => ok });
  if (!ok) submitRejected.add(1, { name, status: String(res.status) });
  return ok;
}

export default function () {
  const id = deviceId(__VU);
  const name = `부하테스트${__VU}`;

  if (!started) {
    started = true;
    planSends();
    // 접속 순간이 한꺼번에 몰리지 않게 0~4초 분산
    sleep(Math.random() * 4);
    http.get(`${BASE_URL}/`, { headers: apiHeaders, tags: tags('page') });
    touch(null);
    if (SEND) submit('/api/public/consent', { participantId: id, name }, 'consent');
    touch(id);
  }
  if (!eventId) {
    sleep(5);
    touch(id);
    return;
  }

  const now = Date.now();

  // 60초마다 최근 200개 전체 재조회 (숨김 반영), 그 외에는 새 글만
  if (now - lastResync > 60_000) {
    const res = http.get(
      `${SUPABASE_URL}/rest/v1/chat_feed?select=feed_seq,chat_seq,display_name,content,created_at&event_id=eq.${eventId}&order=feed_seq.desc&limit=200`,
      { headers: sbHeaders, tags: tags('feed_resync') }
    );
    check(res, { 'resync 200': (r) => r.status === 200 });
    if (res.status === 200) {
      const rows = res.json();
      if (rows.length) lastFeedSeq = Math.max(lastFeedSeq, rows[0].feed_seq);
    }
    lastResync = now;
  } else {
    const res = http.get(
      `${SUPABASE_URL}/rest/v1/chat_feed?select=feed_seq,chat_seq,display_name,content,created_at&event_id=eq.${eventId}&feed_seq=gt.${lastFeedSeq}&order=feed_seq.asc&limit=100`,
      { headers: sbHeaders, tags: tags('feed_poll') }
    );
    check(res, { 'feed 200': (r) => r.status === 200 });
    if (res.status === 200) {
      const rows = res.json();
      feedRows.add(rows.length);
      if (rows.length) lastFeedSeq = rows[rows.length - 1].feed_seq;
    }
  }

  // heartbeat 30초 ± 3초
  if (now - lastTouch > 30_000 + (Math.random() * 6000 - 3000)) touch(id);

  // 예정 시각이 된 전송 (한 틱에 1건만 — 같은 기기 속도 제한 2초/10초를 넘지 않게)
  if (SEND) {
    const t = elapsedSec();
    if (prayerAt !== null && t >= prayerAt) {
      prayerAt = null;
      const ok = submit(
        '/api/public/prayer',
        {
          participantId: id,
          name,
          content: `부하 테스트 기도제목입니다. VU ${__VU}.\n가족의 건강과 새해의 평안을 위해 기도합니다.`,
          namePublic: Math.random() < 0.8,
          contentPublic: Math.random() < 0.9,
          clientRequestId: uuidv4(),
        },
        'submit_prayer'
      );
      if (ok) prayersSentCount.add(1);
    } else if (chatAts.length && t >= chatAts[0]) {
      chatAts.shift();
      const ok = submit(
        '/api/public/chat',
        { participantId: id, name, content: `아멘! 함께 기도합니다 (${__VU})`, namePublic: true, clientRequestId: uuidv4() },
        'submit_chat'
      );
      if (ok) chatsSentCount.add(1);
    }
  }

  // 폰과 같은 4초 ± 0.5초 주기
  sleep(4 + (Math.random() - 0.5));
}

export function handleSummary(data) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const m = (k) => data.metrics[k];
  const v = (k, stat) => (m(k) && m(k).values[stat] !== undefined ? m(k).values[stat] : null);
  const ms = (x) => (x === null ? '-' : `${Math.round(x)}ms`);
  const count = (k) => (m(k) ? m(k).values.count : 0);

  const lines = [];
  lines.push(`부하 테스트 결과 (${stamp}) — 최대 ${VUS} VU, slug=${SLUG}, TIME_SCALE=${SCALE}`);
  lines.push(`전체 요청 ${count('http_reqs')}건, 실패율 ${((v('http_req_failed', 'rate') || 0) * 100).toFixed(2)}%`);
  lines.push(`기도 전송 성공 ${count('prayers_sent')}건, 채팅 전송 성공 ${count('chats_sent')}건, 거절 ${count('submit_rejected')}건`);
  lines.push('');
  lines.push('| 요청 | 건수 | p95 | p99 | 최대 |');
  lines.push('|---|---|---|---|---|');
  for (const n of NAMES) {
    const k = `http_req_duration{name:${n}}`;
    const reqs = count(`http_reqs{name:${n}}`);
    if (!reqs) continue;
    lines.push(`| ${n} | ${reqs || '-'} | ${ms(v(k, 'p(95)'))} | ${ms(v(k, 'p(99)'))} | ${ms(v(k, 'max'))} |`);
  }
  lines.push('');
  lines.push('구간별 p95 (ms): ramp(0~2분) / burst(2~7분) / steady(7~20분) / down(20~25분)');
  let slowest = { key: '-', p95: -1 };
  for (const n of NAMES) {
    const cells = PHASES.map((p) => {
      const k = `http_req_duration{name:${n},phase:${p}}`;
      const p95 = v(k, 'p(95)');
      const c = count(`http_reqs{name:${n},phase:${p}}`);
      if (p95 !== null && c >= 5 && p95 > slowest.p95) slowest = { key: `${n} @ ${p}`, p95 };
      return c ? `${Math.round(p95)}(${c})` : '-';
    });
    lines.push(`  ${n.padEnd(14)} ${cells.join(' / ')}`);
  }
  lines.push(`가장 느린 구간(5건 이상, p95 기준): ${slowest.key} ${ms(slowest.p95)}`);
  lines.push('');
  const failed = Object.entries(data.metrics)
    .filter(([, x]) => x.thresholds && !Object.keys(x.thresholds).some((t) => t === 'p(95)<600000' || t === 'count>=0'))
    .map(([k, x]) => `${k} ${Object.values(x.thresholds).every((t) => t.ok) ? '통과' : '실패'}`);
  lines.push(`합격 기준: ${failed.join(' / ')}`);

  return {
    stdout: `\n${lines.join('\n')}\n`,
    [`loadtest/results/summary-${stamp}.json`]: JSON.stringify(data, null, 2),
    [`loadtest/results/summary-${stamp}.txt`]: `${lines.join('\n')}\n`,
  };
}
