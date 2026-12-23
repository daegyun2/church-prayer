// 가혹 조건 5·6 — 도배·악용 입력, 관리자 동시 승인 (Node 22, 프로젝트 폴더에서 실행)
//
//   node loadtest/abuse.mjs <BASE_URL> <5|6|all>
//
// .env.local의 ADMIN_PASSWORD, DISPLAY_KEY를 쓴다 (대상 배포와 같은 값이어야 함). 비밀값은 출력하지 않는다.
// 기기 UUID는 부하 테스트 패턴(00000000-0000-4000-9000-…, 3001번~) → cleanup.sql로 함께 정리된다.
// 결과 확인용 DB 조회(approved_seq 중복 등)는 실행 후 SQL로 따로 한다 (출력 마지막 줄의 seq 목록 사용).

import fs from 'node:fs';
import { createRequire } from 'node:module';

const BASE = (process.argv[2] || '').replace(/\/$/, '');
const WHICH = process.argv[3] || 'all';
if (!BASE) throw new Error('usage: node loadtest/abuse.mjs <BASE_URL> <5|6|all>');
const env = Object.fromEntries(
  fs.readFileSync('.env.local', 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()])
);
const ExcelJS = createRequire(`${process.cwd()}/package.json`)('exceljs');

const dev = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

class Session {
  constructor() {
    this.jar = {};
  }
  cookie() {
    return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ');
  }
  async call(path, body, { raw = false, method } = {}) {
    const res = await fetch(BASE + path, {
      method: method ?? (body !== undefined ? 'POST' : 'GET'),
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), Origin: BASE, Cookie: this.cookie() },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      this.jar[kv.slice(0, i)] = kv.slice(i + 1);
    }
    if (raw) return res;
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { status: res.status, data };
  }
}

const pub = new Session();
const consent = (n, name) => pub.call('/api/public/consent', { participantId: dev(n), name });
const prayer = (n, content, extra = {}) =>
  pub.call('/api/public/prayer', { participantId: dev(n), name: extra.name ?? `악용테스트${n}`, content, namePublic: true, contentPublic: true, clientRequestId: crypto.randomUUID(), ...extra });
const chat = (n, content) => pub.call('/api/public/chat', { participantId: dev(n), name: `악용테스트${n}`, content, namePublic: true, clientRequestId: crypto.randomUUID() });

async function adminSession() {
  const s = new Session();
  const r = await s.call('/api/admin/login', { password: env.ADMIN_PASSWORD });
  if (r.status !== 200) throw new Error(`관리자 로그인 실패 ${r.status} ${r.data?.code} (배포의 ADMIN_PASSWORD가 .env.local과 다를 수 있음)`);
  return s;
}

const tally = (arr) => arr.reduce((m, r) => ((m[r.data?.code ?? `http${r.status}`] = (m[`${r.data?.code ?? `http${r.status}`}`] ?? 0) + 1), m), {});

async function test5() {
  const admin = await adminSession();

  // 5-1 도배: 1초에 10번
  await consent(3001, '도배테스트');
  const pr = [];
  for (let i = 0; i < 10; i++) {
    pr.push(prayer(3001, `도배 기도 ${i}`));
    await sleep(100);
  }
  const prRes = await Promise.all(pr);
  const pt = tally(prRes);
  check('5-1 기도 1초 10회 → 1건만 접수, 나머지 속도 제한', pt.ok === 1 && pt.rate_limited === 9, JSON.stringify(pt));
  const ch = [];
  for (let i = 0; i < 10; i++) {
    ch.push(chat(3001, `도배 채팅 ${i}`));
    await sleep(100);
  }
  const ct = tally(await Promise.all(ch));
  check('5-1 채팅 1초 10회 → 속도 제한(2초 1건)', (ct.ok ?? 0) <= 1 && (ct.rate_limited ?? 0) >= 9, JSON.stringify(ct));
  check('5-1 속도 제한 응답은 앱 JSON 429 (IP 차단 아님)', prRes.filter((r) => r.data?.code === 'rate_limited').every((r) => r.status === 429));

  // 5-2 차단 기기
  await consent(3002, '차단테스트');
  const b = await admin.call('/api/admin/block', { participantId: dev(3002), blocked: true, hideItems: false });
  const bp = await prayer(3002, '차단된 기기의 기도');
  const bc = await chat(3002, '차단된 기기의 채팅');
  check('5-2 차단 기기 기도·채팅 거절 (403 blocked)', b.status === 200 && bp.data?.code === 'blocked' && bp.status === 403 && bc.data?.code === 'blocked', `${bp.status}/${bp.data?.code}, ${bc.status}/${bc.data?.code}`);

  // 5-3 입력값 (기기마다 따로 → 10초 속도 제한 회피)
  const cases = [
    { n: 3003, label: '101자', content: 'ㄱ'.repeat(101), expect: 'invalid_length' },
    { n: 3004, label: '100자', content: 'ㄴ'.repeat(100), expect: 'ok' },
    { n: 3005, label: '빈 글', content: '', expect: 'invalid_length' },
    { n: 3006, label: '공백·줄바꿈만', content: '   \n\n  ', expect: 'invalid_length' },
    { n: 3007, label: '이모지 100개', content: '🙏'.repeat(100), expect: 'ok' },
    { n: 3008, label: '이모지 101개', content: '🙏'.repeat(101), expect: 'invalid_length' },
    { n: 3009, label: '<script>', content: '<script>alert("x")</script><img src=x onerror=alert(1)> 기도', expect: 'ok', name: '<b>굵게</b>' },
    { n: 3010, label: '수식 =SUM()', content: '=SUM(1,2)', expect: 'ok' },
    { n: 3011, label: '수식 +/-/@', content: '+1+2 -3 @SUM(A1)', expect: 'ok' },
  ];
  const seqs = {};
  for (const c of cases) {
    await consent(c.n, c.name ?? `입력테스트${c.n}`);
    const r = await prayer(c.n, c.content, c.name ? { name: c.name } : {});
    const code = r.data?.code ?? `http${r.status}`;
    if (r.data?.seq) seqs[c.label] = r.data.seq;
    check(`5-3 ${c.label} → ${c.expect}`, code === c.expect, `${r.status}/${code}`);
  }
  await consent(3012, '채팅입력테스트');
  const cs = await chat(3012, '<script>alert(1)</script>=SUM(1,2)');
  check('5-3 채팅 <script>·수식 문자열 접수(자동 송출)', cs.data?.code === 'ok', `${cs.status}/${cs.data?.code}`);

  // 승인 → LED 대기열에 원문 그대로(문자열) 나오는지
  const approveSeqs = ['<script>', '수식 =SUM()', '수식 +/-/@', '이모지 500개', '500자'].map((k) => seqs[k]).filter(Boolean);
  const ap = await admin.call('/api/admin/moderate', { kind: 'prayer', action: 'approve', seqs: approveSeqs });
  check('5-3 위험 문자열 기도 승인', ap.data?.changed === approveSeqs.length, JSON.stringify(ap.data));
  const disp = new Session();
  await disp.call(`/api/display/auth?key=${encodeURIComponent(env.DISPLAY_KEY)}`, undefined, { raw: true });
  const items = await admin.call(`/api/admin/items?kind=prayer&participantId=${dev(3009)}`);
  const scriptRow = items.data?.items?.[0];
  if (scriptRow?.approved_seq) {
    const q = await disp.call(`/api/display/queue?kind=prayer&after=${scriptRow.approved_seq - 1}&limit=1`);
    const it = q.data?.items?.[0];
    check('5-3 LED 대기열: <script>가 HTML이 아닌 글자 그대로 (React가 텍스트로 출력)', q.status === 200 && it?.content?.startsWith('<script>') && it?.name === '<b>굵게</b>', `${q.status} name=${it?.name}`);
  } else check('5-3 LED 대기열 확인', false, `display 인증 또는 조회 실패 (${items.status})`);

  // 엑셀·CSV
  const x = await admin.call('/api/admin/export?scope=filtered&format=xlsx&kind=prayer&q=' + encodeURIComponent('SUM('), undefined, { raw: true });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await x.arrayBuffer()));
  const ws = wb.worksheets[0];
  const contents = [];
  ws.eachRow((row, i) => i > 1 && contents.push(row.getCell(3)));
  check(
    '5-3 엑셀: 수식 문자열이 수식이 아닌 텍스트로 저장',
    contents.length >= 2 && contents.every((cell) => typeof cell.value === 'string' && cell.type === ExcelJS.ValueType.String),
    contents.map((c) => `${JSON.stringify(c.value)}:${c.type}`).join(' ')
  );
  const csv = await (await admin.call('/api/admin/export?scope=filtered&format=csv&kind=prayer&q=' + encodeURIComponent('SUM('), undefined, { raw: true })).text();
  check("5-3 CSV: 수식 앞에 ' 붙여 방어", csv.includes(`"'=SUM(1,2)"`) && csv.includes(`"'+1+2 -3 @SUM(A1)"`));
  return seqs;
}

async function test6() {
  const s = await Promise.all([adminSession(), adminSession(), adminSession()]);
  const rounds = [
    { from: 3101, hideCount: 5 },
    { from: 3121, hideCount: 10 },
  ];
  const all = [];
  for (const round of rounds) {
    const seqs = [];
    for (let i = 0; i < 20; i++) {
      const n = round.from + i;
      await consent(n, `동시승인${n}`);
      const r = await prayer(n, `가혹6 동시 승인 기도 ${n}`);
      if (r.data?.seq) seqs.push(r.data.seq);
    }
    const hide = seqs.slice(0, round.hideCount);
    // 3개 세션: 둘은 20건 전부 승인, 하나는 앞쪽 일부 숨김 — 동시에
    const [a1, a2, h] = await Promise.all([
      s[0].call('/api/admin/moderate', { kind: 'prayer', action: 'approve', seqs }),
      s[1].call('/api/admin/moderate', { kind: 'prayer', action: 'approve', seqs }),
      s[2].call('/api/admin/moderate', { kind: 'prayer', action: 'hide', seqs: hide }),
    ]);
    results.push(`INFO  6 라운드(${round.from}~): 승인A ${a1.status}/${a1.data?.changed}, 승인B ${a2.status}/${a2.data?.changed}, 숨김 ${h.status}/${h.data?.changed} (숨김 대상 ${hide.length}건)`);
    all.push({ seqs, hide });
  }
  results.push(`SEQS6 ${JSON.stringify(all)}`);
}

if (WHICH === '5' || WHICH === 'all') await test5();
if (WHICH === '6' || WHICH === 'all') await test6();
console.log(results.join('\n'));
