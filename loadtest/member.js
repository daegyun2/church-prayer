// k6 부하 테스트 — 성도 폰 1,000대 시뮬레이션 (실제와 같은 경로)
//
//   폴링·heartbeat → Supabase 직접 (chat_feed REST 4초, touch_participant RPC 30초, 60초마다 최근 200개 재조회)
//   동의·기도·채팅 전송 → Vercel API (/api/public/*)
//
// 실행 방법은 loadtest/README.md. 반드시 dev 행사(= Vercel Preview 배포)로 돌린다. 실제 행사(newyear-2026) 금지.
//
// 필수 환경 변수 (-e 로 전달)
//   BASE_URL           Vercel Preview 배포 주소 (예: https://church-prayer-git-main-xxx.vercel.app)
//   SUPABASE_URL       https://<ref>.supabase.co
//   SUPABASE_ANON_KEY  anon 키 (공개 키)
// 선택
//   EVENT_SLUG         기본 dev  (Preview 배포가 쓰는 slug와 같아야 함)
//   VUS                기본 1000
//   HOLD               최대 인원 유지 시간, 기본 10m
//   VERCEL_BYPASS      Preview 보호(Deployment Protection) 우회 토큰
//   SEND               0이면 전송 없이 폴링만 (Vercel 호출 0)

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { uuidv4 } from 'https://jslib.k6.io/k6-utils/1.4.0/index.js';

const BASE_URL = (__ENV.BASE_URL || '').replace(/\/$/, '');
const SUPABASE_URL = (__ENV.SUPABASE_URL || '').replace(/\/$/, '');
const ANON = __ENV.SUPABASE_ANON_KEY || '';
const SLUG = __ENV.EVENT_SLUG || 'dev';
const VUS = Number(__ENV.VUS || 1000);
const HOLD = __ENV.HOLD || '10m';
const SEND = __ENV.SEND !== '0';

if (!BASE_URL || !SUPABASE_URL || !ANON) {
  throw new Error('BASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY 환경 변수가 필요합니다 (loadtest/README.md 참고)');
}
if (SLUG === 'newyear-2026') {
  throw new Error('실제 행사(newyear-2026)로는 부하 테스트를 하지 않습니다. dev를 쓰세요.');
}

export const options = {
  scenarios: {
    members: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '2m', target: VUS }, // 예배 시작 전 QR 접속이 몰리는 구간
        { duration: HOLD, target: VUS }, // 전원 접속 유지 (폴링 + 간헐 전송)
        { duration: '1m', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'], // 오류율 1% 미만
    'http_req_duration{name:feed_poll}': ['p(95)<800'],
    'http_req_duration{name:touch}': ['p(95)<800'],
    'http_req_duration{name:submit_prayer}': ['p(95)<2000'],
    'http_req_duration{name:submit_chat}': ['p(95)<2000'],
    submit_rejected: ['count<10'], // 속도 제한·마감 등으로 거절된 전송
  },
};

const submitRejected = new Counter('submit_rejected');
const feedRows = new Trend('feed_rows_per_poll');

const sbHeaders = { apikey: ANON, Authorization: `Bearer ${ANON}` };
const apiHeaders = { 'Content-Type': 'application/json', Origin: BASE_URL };
if (__ENV.VERCEL_BYPASS) apiHeaders['x-vercel-protection-bypass'] = __ENV.VERCEL_BYPASS;

// 정리할 때 정확히 골라 지울 수 있도록 고정 패턴의 기기 UUID (… -4000-9000-<VU 번호>)
function deviceId(vu) {
  return `00000000-0000-4000-9000-${String(vu).padStart(12, '0')}`;
}

// VU마다 따로 갖는 상태 (모듈 변수는 VU별로 분리된다)
let started = false;
let eventId = null;
let lastFeedSeq = 0;
let lastTouch = 0;
let lastResync = 0;
let prayersSent = 0;
let chatsSent = 0;
let prayerQuota = 1;
let chatQuota = 3;

function touch(id) {
  const res = http.post(
    `${SUPABASE_URL}/rest/v1/rpc/touch_participant`,
    JSON.stringify({ p_event_slug: SLUG, p_participant_id: id }),
    { headers: { ...sbHeaders, 'Content-Type': 'application/json' }, tags: { name: 'touch' } }
  );
  check(res, { 'touch 200': (r) => r.status === 200 });
  lastTouch = Date.now();
  if (res.status === 200) {
    const info = res.json();
    if (info && info.event_id) eventId = info.event_id;
  }
}

function submit(path, body, name) {
  const res = http.post(`${BASE_URL}${path}`, JSON.stringify(body), { headers: apiHeaders, tags: { name } });
  const ok = res.status === 200 && res.json('ok') === true;
  check(res, { [`${name} ok`]: () => ok });
  if (!ok) submitRejected.add(1);
  return ok;
}

export default function () {
  const id = deviceId(__VU);
  const name = `부하테스트${__VU}`;

  if (!started) {
    started = true;
    // 접속 순간이 한꺼번에 몰리지 않게 0~4초 분산
    sleep(Math.random() * 4);
    http.get(`${BASE_URL}/`, { headers: apiHeaders, tags: { name: 'page' } });
    touch(null);
    if (SEND) submit('/api/public/consent', { participantId: id, name }, 'consent');
    touch(id);
    // 1인당 기도 1~2건, 채팅 2~6건 (현실적인 비율. Vercel 호출 수 절약)
    prayerQuota = Math.random() < 0.5 ? 1 : 2;
    chatQuota = 2 + Math.floor(Math.random() * 5);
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
      { headers: sbHeaders, tags: { name: 'feed_resync' } }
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
      { headers: sbHeaders, tags: { name: 'feed_poll' } }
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

  // 전송: 유지 구간 10분(150틱) 동안 할당량을 고르게 소진하도록 틱마다 확률로 보냄
  if (SEND) {
    if (prayersSent < prayerQuota && Math.random() < 1 / 75) {
      const ok = submit(
        '/api/public/prayer',
        {
          participantId: id,
          name,
          content: `부하 테스트 기도제목입니다. VU ${__VU}, ${prayersSent + 1}번째.\n가족의 건강과 새해의 평안을 위해 기도합니다.`,
          namePublic: Math.random() < 0.8,
          contentPublic: Math.random() < 0.9,
          clientRequestId: uuidv4(),
        },
        'submit_prayer'
      );
      if (ok) prayersSent += 1;
    } else if (chatsSent < chatQuota && Math.random() < 1 / 30) {
      const ok = submit(
        '/api/public/chat',
        { participantId: id, name, content: `아멘! 함께 기도합니다 (${__VU}-${chatsSent + 1})`, namePublic: true, clientRequestId: uuidv4() },
        'submit_chat'
      );
      if (ok) chatsSent += 1;
    }
  }

  // 폰과 같은 4초 ± 0.5초 주기
  sleep(4 + (Math.random() - 0.5));
}

export function handleSummary(data) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const m = (k) => data.metrics[k];
  const p95 = (k) => (m(k) ? `${Math.round(m(k).values['p(95)'])}ms` : '-');
  const lines = [
    `부하 테스트 결과 (${stamp}) — 최대 ${VUS} VU, slug=${SLUG}`,
    `전체 요청: ${m('http_reqs').values.count}건, 오류율: ${(m('http_req_failed').values.rate * 100).toFixed(2)}%`,
    `p95 응답: 채팅 폴링 ${p95('http_req_duration{name:feed_poll}')}, heartbeat ${p95('http_req_duration{name:touch}')}, ` +
      `기도 전송 ${p95('http_req_duration{name:submit_prayer}')}, 채팅 전송 ${p95('http_req_duration{name:submit_chat}')}`,
    `거절된 전송: ${m('submit_rejected') ? m('submit_rejected').values.count : 0}건`,
    `임계값: ${Object.entries(data.metrics)
      .filter(([, v]) => v.thresholds)
      .map(([k, v]) => `${k} ${Object.values(v.thresholds).every((t) => t.ok) ? '통과' : '실패'}`)
      .join(' / ')}`,
  ];
  return {
    stdout: `\n${lines.join('\n')}\n`,
    [`loadtest/results/summary-${stamp}.json`]: JSON.stringify(data, null, 2),
    [`loadtest/results/summary-${stamp}.txt`]: `${lines.join('\n')}\n`,
  };
}
