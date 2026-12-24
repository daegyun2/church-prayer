// k6 부하 테스트 — 송구영신예배 당일 흐름 시뮬레이션 (실제와 같은 경로)
//
//   폴링·heartbeat → Supabase 직접 (chat_feed REST 4초, touch_participant RPC 30초, 60초마다 최근 200개 재조회)
//   동의·기도·채팅 전송 → Vercel API (/api/public/*)
//
// 시나리오 (시작 기준 경과 시간)
//   0~2분   ramp   : 0 → VUS명 접속·동의
//   2~7분   burst  : 기도제목 전송 몰림(앞쪽), 채팅 시작
//                    기도제목은 기기당 1개 (2026-12-24). PRAYER_RATE(기본 0.9) 비율이 2~7분에 1건.
//                    보낸 사람 중 EDIT_RATE(기본 0.2)는 3~60초 뒤 고치기(/api/public/prayer/edit, 승인 전만 성공)
//                    RESEND_RATE(기본 0.1)는 같은 화면에서 한 번 더 보내기 → 서버가 'already_sent'(409)로 막아야 정상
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
//   DEVICE_OFFSET      기기 번호 시작값 (기본 0). 이전 테스트 데이터를 지우지 않고 다시 돌릴 때 1000 등으로
//   PRAYER_RATE        기도 보내는 비율 (기본 0.9)
//   EDIT_RATE          보낸 사람 중 고치는 비율 (기본 0.2)
//   RESEND_RATE        보낸 사람 중 한 번 더 보내 보는 비율 (기본 0.1, 409 already_sent가 정상)
//   PRAYER_PER_SEC     기도를 1초에 이만큼씩 고르게 보내기 (기본 0 = 앞쪽에 몰리는 분포). LED에서 나무가 차는 모습을 볼 때.
//                      접속이 끝나고 5초 뒤부터 기기 번호 순서대로. 응원 댓글도 그동안 고르게 퍼짐
//   WALL               '함께 기도하기' 탭을 여는 사람 비율 (기본 0.5). 0이면 끔
//   AMENS              탭을 연 사람이 누르는 '함께 기도합니다' 최대 수 (기본 0: 2026-12-24 폰에서 공감 버튼을 뺌. 서버만 보려면 6 등)
//
// 2026-12-23 추가 요청 (실제 폰과 같은 경로·주기)
//   함께 기도하기  : 탭을 연 동안 채팅 폴링 대신 GET /rpc/get_prayer_wall 10초 (처음 1번은 prayer_cards 최근 40장)
//   공감          : POST /rpc/amen_prayer (Supabase 직접)
//   내 기도 순서   : 기도를 보낸 사람만, 보내기 탭에 있을 때 GET /rpc/get_my_prayers 15초. 모두 송출·비공개·숨김이면 멈춤
//
// 자동 중단: 실패율 10% 이상 또는 5xx 200건 이상이면 30초 판정 후 중단 (abortOnFail)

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
const DEVICE_OFFSET = Math.max(0, Math.floor(Number(__ENV.DEVICE_OFFSET || 0))); // 지우지 않고 다시 돌릴 때 기기 번호를 띄움 (기기당 기도 1개라서)
const SCALE = Number(__ENV.TIME_SCALE || 1);
const SEND = __ENV.SEND !== '0';
const PROD_SLUG = 'newyear-2026';
const rate = (v, d) => Math.min(1, Math.max(0, Number(v ?? d)));
const PRAYER_RATE = rate(__ENV.PRAYER_RATE, 0.9);
const EDIT_RATE = rate(__ENV.EDIT_RATE, 0.2);
const RESEND_RATE = rate(__ENV.RESEND_RATE, 0.1);
const PRAYER_PER_SEC = Math.max(0, Number(__ENV.PRAYER_PER_SEC || 0));
const WALL = Math.min(1, Math.max(0, Number(__ENV.WALL ?? 0.5)));
const AMENS = Math.max(0, Number(__ENV.AMENS ?? 0));

// 기도 글 (2026-12-24: 100자 제한) — 짧은 글부터 100자 꽉 찬 글까지 섞는다
const PRAYER_BASE = '가족의 건강과 새해의 평안을 위해 기도합니다. 아이들이 믿음 안에서 자라고, 부모님이 강건하시며, 일터에서 지혜와 감사가 넘치게 해 주세요. 교회와 이웃을 섬기는 한 해 되게 해 주세요. 아멘.';
function prayerText() {
  const head = `부하 테스트 VU ${__VU}.\n`;
  const want = [20, 45, 70, 100][Math.floor(Math.random() * 4)];
  return [...(head + PRAYER_BASE)].slice(0, want).join('');
}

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

// 차단·오류 응답 분류: src = app(우리 API가 JSON으로 거절) | vercel(Vercel 방화벽·플랫폼) | supabase | other
const BLOCK_SRCS = ['app', 'vercel', 'supabase', 'other'];
const BLOCK_CODES = ['403', '429', '5xx'];
const NAMES = ['page', 'consent', 'touch', 'feed_poll', 'feed_resync', 'submit_prayer', 'edit_prayer', 'submit_chat', 'wall_first', 'wall_poll', 'amen', 'my_status'];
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
    ...Object.fromEntries(BLOCK_SRCS.flatMap((src) => BLOCK_CODES.map((code) => [`blocked_responses{src:${src},code:${code}}`, ['count>=0']]))),
    http_req_failed: [
      'rate<0.01', // 오류율 1% 미만 (합격 기준)
      { threshold: 'rate<0.10', abortOnFail: true, delayAbortEval: '30s' }, // 10% 이상이면 중단
    ],
    resp_5xx: [{ threshold: 'count<200', abortOnFail: true, delayAbortEval: '30s' }], // 5xx가 계속되면 중단
    'http_req_duration{name:feed_poll}': ['p(95)<800'],
    'http_req_duration{name:touch}': ['p(95)<800'],
    'http_req_duration{name:consent}': ['p(95)<2000'],
    'http_req_duration{name:submit_prayer}': ['p(95)<2000'],
    'http_req_duration{name:submit_chat}': ['p(95)<2000'],
    'http_req_duration{name:edit_prayer}': ['p(95)<2000'],
    already_sent_ok: ['count>=0'],
    already_sent_bad: ['count<1'], // 1인 1개 위반 0건 (합격 기준)
    prayers_edited: ['count>=0'],
    edit_not_editable: ['count>=0'],
    'http_req_duration{name:wall_poll}': ['p(95)<800'],
    'http_req_duration{name:amen}': ['p(95)<800'],
    'http_req_duration{name:my_status}': ['p(95)<800'],
    submit_rejected: ['count<10'], // 속도 제한·마감 등으로 거절된 전송
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const submitRejected = new Counter('submit_rejected');
const blockedResponses = new Counter('blocked_responses');
const resp5xx = new Counter('resp_5xx');
let blockSamples = 0;

/** 403·429·5xx 응답을 출처별로 집계 (IP 기준 차단인지, 서비스 한계인지 구분용) */
function classify(res, name) {
  const st = res.status;
  if (st !== 403 && st !== 429 && st < 500) return;
  const code = st >= 500 ? '5xx' : String(st);
  if (st >= 500) resp5xx.add(1);
  const url = res.url || '';
  let src = 'other';
  let appCode = '';
  try {
    appCode = res.json('code') || '';
  } catch {
    appCode = '';
  }
  if (url.startsWith(SUPABASE_URL)) src = 'supabase';
  else if (appCode) src = 'app';
  else if (res.headers['X-Vercel-Mitigated'] || res.headers['X-Vercel-Id'] || /vercel/i.test(res.headers['Server'] || '')) src = 'vercel';
  blockedResponses.add(1, { src, code });
  if (blockSamples < 8) {
    blockSamples += 1;
    console.warn(`[${name}] ${st} src=${src} code=${appCode} mitigated=${res.headers['X-Vercel-Mitigated'] || '-'} body=${String(res.body).slice(0, 120)}`);
  }
}
const prayersSentCount = new Counter('prayers_sent');
const prayersEdited = new Counter('prayers_edited');
const alreadySentOk = new Counter('already_sent_ok'); // 두 번째 보내기를 서버가 막음 (정상)
const alreadySentBad = new Counter('already_sent_bad'); // 두 번째 보내기가 통과됨 (1인 1개 위반)
const editNotEditable = new Counter('edit_not_editable'); // 이미 승인돼서 고치기 거절 (정상)
const chatsSentCount = new Counter('chats_sent');
const feedRows = new Trend('feed_rows_per_poll');
const amensSent = new Counter('amens_sent');
const amenRejected = new Counter('amen_rejected');

const sbHeaders = { apikey: ANON, Authorization: `Bearer ${ANON}` };
const apiHeaders = { 'Content-Type': 'application/json', Origin: BASE_URL };
// 두 번째 보내기(already_sent)와 승인 뒤 고치기(not_editable)는 409가 정상 → 실패율에서 뺀다
const expect409 = http.expectedStatuses(200, 409);
if (__ENV.VERCEL_BYPASS) apiHeaders['x-vercel-protection-bypass'] = __ENV.VERCEL_BYPASS;

// 정리할 때 정확히 골라 지울 수 있도록 고정 패턴의 기기 UUID (… -4000-9000-<VU 번호>)
function deviceId(vu) {
  return `00000000-0000-4000-9000-${String(vu + DEVICE_OFFSET).padStart(12, '0')}`;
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
let prayerAt = Infinity; // 기도 보낼 시각(경과 초). 기기당 1개
let resendAt = Infinity; // 한 번 더 보내 보는 시각
let editAt = Infinity; // 고치는 시각
let chatAts = []; // 채팅 보낼 시각들(경과 초), 오름차순
// 함께 기도하기 탭 (열려 있는 동안은 채팅 폴링 대신 카드 폴링 — 실제 폰과 같음)
let wallFrom = Infinity;
let wallTo = -Infinity;
let wallLoaded = false;
let lastWall = 0;
let wallRev = 0;
let wallCrev = 0;
let wallCards = []; // prayer_seq
let amensLeft = 0;
const amened = new Set();
// 내 기도 순서
const mySeqs = [];
let myDone = false;
let lastMy = 0;

function planSends() {
  // 첫 기도: 2~7분 사이, 앞쪽(2~4분)에 몰리도록 제곱 분포
  const first = PRAYER_PER_SEC ? T.rampEnd + 5 + (__VU - 1) / PRAYER_PER_SEC : T.rampEnd + (T.burstEnd - T.rampEnd) * Math.random() ** 2;
  if (Math.random() < PRAYER_RATE) {
    prayerAt = first;
    // 고치기·다시 보내기는 실제 초 기준(시간 축소와 무관): 쓰고 나서 금방 하는 행동
    if (Math.random() < EDIT_RATE) editAt = first + uniform(3, 60);
    if (Math.random() < RESEND_RATE) resendAt = first + uniform(5, 60);
  }
  const chats = [];
  // 2~7분: 60%가 1건, 그중 30%는 1건 더
  if (Math.random() < 0.6) chats.push(uniform(T.rampEnd, T.burstEnd));
  if (chats.length && Math.random() < 0.3) chats.push(uniform(T.rampEnd, T.burstEnd));
  // 7~20분: 가끔 — 40%가 1건
  if (Math.random() < 0.4) chats.push(uniform(T.burstEnd, T.steadyEnd));
  if (PRAYER_PER_SEC) for (let i = 0; i < chats.length; i++) chats[i] = uniform(T.rampEnd + 5, T.steadyEnd);
  chatAts = chats.sort((a, b) => a - b);

  // 함께 기도하기: WALL 비율만, 기도 몰림 뒤 아무 때나 3~8분 동안 열어 봄
  if (Math.random() < WALL) {
    wallFrom = uniform(T.rampEnd + 60 * SCALE, T.steadyEnd - 180 * SCALE);
    wallTo = wallFrom + uniform(180, 480) * SCALE;
    amensLeft = Math.floor(Math.random() * (AMENS + 1));
  }
}

function wallPoll() {
  lastWall = Date.now();
  if (!wallLoaded) {
    const res = http.get(
      `${SUPABASE_URL}/rest/v1/prayer_cards?select=prayer_seq,ord,display_name,content,created_at,removed,amen_count,rev,crev&event_id=eq.${eventId}&removed=is.false&order=ord.desc&limit=40&apikey=${ANON}`,
      { tags: tags('wall_first') }
    );
    classify(res, 'wall_first');
    check(res, { 'wall_first 200': (r) => r.status === 200 });
    if (res.status === 200) {
      const rows = res.json();
      wallLoaded = true;
      for (const c of rows) {
        wallRev = Math.max(wallRev, c.rev);
        wallCrev = Math.max(wallCrev, c.crev);
        wallCards.push(c.prayer_seq);
      }
    }
    return;
  }
  const res = http.get(
    `${SUPABASE_URL}/rest/v1/rpc/get_prayer_wall?p_event_id=${eventId}&p_rev=${wallRev}&p_crev=${wallCrev}&p_with_cards=true&p_with_counts=true&apikey=${ANON}`,
    { tags: tags('wall_poll') }
  );
  classify(res, 'wall_poll');
  check(res, { 'wall_poll 200': (r) => r.status === 200 });
  if (res.status !== 200) return;
  const j = res.json();
  for (const c of j.cards || []) {
    wallRev = Math.max(wallRev, c.rev);
    if (!c.removed && wallCards.length < 200) wallCards.push(c.prayer_seq);
  }
  for (const c of j.counts || []) wallCrev = Math.max(wallCrev, c[3]);

  // 공감: 아직 누르지 않은 카드 하나 (폴링 1번에 최대 1번)
  if (amensLeft > 0 && wallCards.length && Math.random() < 0.6) {
    const seq = wallCards[Math.floor(Math.random() * wallCards.length)];
    if (!amened.has(seq)) {
      amened.add(seq);
      amensLeft -= 1;
      const r = http.post(
        `${SUPABASE_URL}/rest/v1/rpc/amen_prayer`,
        JSON.stringify({ p_event_slug: SLUG, p_participant_id: deviceId(__VU), p_prayer_seq: seq }),
        { headers: { ...sbHeaders, 'Content-Type': 'application/json' }, tags: tags('amen') }
      );
      classify(r, 'amen');
      check(r, { 'amen 200': (x) => x.status === 200 });
      let ok = false;
      try {
        ok = r.status === 200 && r.json('ok') === true;
      } catch {
        ok = false;
      }
      if (ok) amensSent.add(1);
      else amenRejected.add(1);
    }
  }
}

function myStatusPoll(id) {
  lastMy = Date.now();
  const res = http.get(
    `${SUPABASE_URL}/rest/v1/rpc/get_my_prayers?p_event_slug=${SLUG}&p_participant_id=${id}&apikey=${ANON}`,
    { tags: tags('my_status') }
  );
  classify(res, 'my_status');
  check(res, { 'my_status 200': (r) => r.status === 200 });
  if (res.status !== 200) return;
  const items = res.json('items') || [];
  const states = new Map(items.map((i) => [i.seq, i.state]));
  // 실제 앱처럼: 보낸 기도가 모두 끝난 상태(송출됨·비공개·숨김)면 더 묻지 않음 (새로 보내면 다시 시작)
  myDone = mySeqs.every((s) => ['displayed', 'private', 'hidden'].includes(states.get(s)));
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
  classify(res, 'touch');
  check(res, { 'touch 200': (r) => r.status === 200 });
  lastTouch = Date.now();
  if (res.status === 200) {
    const info = res.json();
    if (info && info.event_id) eventId = info.event_id;
  }
}

function submit(path, body, name) {
  const res = http.post(`${BASE_URL}${path}`, JSON.stringify(body), { headers: apiHeaders, tags: tags(name) });
  classify(res, name);
  let ok = false;
  try {
    ok = res.status === 200 && res.json('ok') === true;
  } catch {
    ok = false;
  }
  check(res, { [`${name} ok`]: () => ok });
  if (!ok) submitRejected.add(1, { name, status: String(res.status) });
  if (ok && name === 'submit_prayer') {
    try {
      const seq = res.json('seq');
      if (typeof seq === 'number') {
        mySeqs.push(seq);
        myDone = false;
      }
    } catch {
      // 번호 없음
    }
  }
  return ok;
}

/** 같은 기기에서 한 번 더 보내기 → 409 already_sent여야 정상 */
function resendPrayer(id, name) {
  const res = http.post(
    `${BASE_URL}/api/public/prayer`,
    JSON.stringify({ participantId: id, name, content: `두 번째 기도 (${__VU})`, namePublic: true, contentPublic: true, clientRequestId: uuidv4() }),
    { headers: apiHeaders, tags: tags('submit_prayer'), responseCallback: expect409 }
  );
  let code = '';
  try {
    code = res.json('code') || '';
  } catch {
    code = '';
  }
  if (res.status === 409 && code === 'already_sent') alreadySentOk.add(1);
  else {
    classify(res, 'submit_prayer');
    if (res.status === 200) alreadySentBad.add(1);
    else submitRejected.add(1, { name: 'resend', status: String(res.status) });
  }
  check(res, { 'resend blocked': () => res.status === 409 && code === 'already_sent' });
}

/** 내 기도 고치기. 승인 전이면 ok, 이미 승인됐으면 409 not_editable(정상) */
function editPrayer(id) {
  const res = http.post(
    `${BASE_URL}/api/public/prayer/edit`,
    JSON.stringify({
      participantId: id,
      seq: mySeqs[0],
      content: `부하 테스트 기도제목입니다. VU ${__VU}. (고침)\n가족의 건강과 새해의 평안을 위해 기도합니다.`,
      namePublic: true,
      contentPublic: true,
    }),
    { headers: apiHeaders, tags: tags('edit_prayer'), responseCallback: expect409 }
  );
  let code = '';
  try {
    code = res.json('code') || '';
  } catch {
    code = '';
  }
  const ok = res.status === 200 && code === 'ok';
  if (ok) prayersEdited.add(1);
  else if (res.status === 409 && code === 'not_editable') editNotEditable.add(1);
  else {
    classify(res, 'edit_prayer');
    submitRejected.add(1, { name: 'edit', status: String(res.status) });
  }
  check(res, { 'edit ok or not_editable': () => ok || (res.status === 409 && code === 'not_editable') });
}

export default function () {
  const id = deviceId(__VU);
  const name = `부하테스트${__VU}`;

  if (!started) {
    started = true;
    planSends();
    // 접속 순간이 한꺼번에 몰리지 않게 0~4초 분산
    sleep(Math.random() * 4);
    classify(http.get(`${BASE_URL}/`, { headers: apiHeaders, tags: tags('page') }), 'page');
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
  const tNow = elapsedSec();
  const onWall = tNow >= wallFrom && tNow < wallTo;

  if (onWall) {
    // 함께 기도하기 탭: 채팅 폴링은 멈추고 카드 10초 ± 1초
    if (now - lastWall > 10_000 + (Math.random() * 2000 - 1000)) wallPoll();
  } else if (mySeqs.length && !myDone && now - lastMy > 15_000 + (Math.random() * 2000 - 1000)) {
    // 보내기 탭: 내 기도 순서 15초 (채팅 폴링과 별개)
    myStatusPoll(id);
  }

  // 60초마다 최근 200개 전체 재조회 (숨김 반영), 그 외에는 새 글만
  if (onWall) {
    // 채팅 피드는 보내기 탭에 있을 때만
  } else if (now - lastResync > 60_000) {
    const res = http.get(
      `${SUPABASE_URL}/rest/v1/chat_feed?select=feed_seq,chat_seq,display_name,content,created_at&event_id=eq.${eventId}&order=feed_seq.desc&limit=200`,
      { headers: sbHeaders, tags: tags('feed_resync') }
    );
    classify(res, 'feed_resync');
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
    classify(res, 'feed_poll');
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
    if (t >= prayerAt) {
      prayerAt = Infinity;
      const ok = submit(
        '/api/public/prayer',
        {
          participantId: id,
          name,
          content: prayerText(),
          namePublic: Math.random() < 0.8,
          contentPublic: Math.random() < 0.9,
          clientRequestId: uuidv4(),
        },
        'submit_prayer'
      );
      if (ok) prayersSentCount.add(1);
    } else if (t >= resendAt && mySeqs.length) {
      resendAt = Infinity;
      resendPrayer(id, name);
    } else if (t >= editAt && mySeqs.length) {
      editAt = Infinity;
      editPrayer(id);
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
  const pause = 4 + (Math.random() - 0.5);
  // 고르게 보내기: 보낼 시각에 맞춰 깨어남 (폴링 주기에 묶여 몰리지 않게)
  sleep(PRAYER_PER_SEC && prayerAt < Infinity ? Math.max(0.05, Math.min(pause, prayerAt - elapsedSec())) : pause);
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
  lines.push(`1인 1개: 두 번째 보내기 막힘 ${count('already_sent_ok')}건 / 통과(위반) ${count('already_sent_bad')}건 · 고치기 성공 ${count('prayers_edited')}건, 승인 뒤라 거절 ${count('edit_not_editable')}건`);
  lines.push(`함께 기도합니다 성공 ${count('amens_sent')}건, 거절 ${count('amen_rejected')}건`);
  const statusCells = [];
  for (const src of BLOCK_SRCS) for (const code of BLOCK_CODES) {
    const c = count(`blocked_responses{src:${src},code:${code}}`);
    if (c) statusCells.push(`${code}(${src}) ${c}건`);
  }
  lines.push(`상태 코드: ${statusCells.length ? statusCells.join(', ') : '403·429·5xx 0건'}`);
  const mb = (n) => (n / 1024 / 1024).toFixed(1);
  // k6는 받은 바이트를 요청 종류별로 나누지 않는다. Vercel 응답(첫 화면·전송)은 작아서 전체 ≈ Supabase Egress 상한으로 본다
  lines.push(`받은 데이터: 전체 ${mb(count('data_received'))}MB (대부분 Supabase 폴링·heartbeat → Supabase Egress 추정 상한)`);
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
    .filter(([k, x]) => x.thresholds && k !== 'resp_5xx' && !Object.keys(x.thresholds).some((t) => t === 'p(95)<600000' || t === 'count>=0'))
    .map(([k, x]) => `${k} ${Object.values(x.thresholds).every((t) => t.ok) ? '통과' : '실패'}`);
  lines.push(`합격 기준: ${failed.join(' / ')}`);

  return {
    stdout: `\n${lines.join('\n')}\n`,
    [`loadtest/results/summary-${stamp}.json`]: JSON.stringify(data, null, 2),
    [`loadtest/results/summary-${stamp}.txt`]: `${lines.join('\n')}\n`,
  };
}
