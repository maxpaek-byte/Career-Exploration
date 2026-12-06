// lib/sources.js
// 답변의 근거가 되는 외부 정보처를 모아 둔 곳입니다.
//
// 1) 커리어넷 직업백과 Open API (한국직업능력연구원, 공공누리 제1유형: 출처표시)
//    - 환경 변수 CAREERNET_API_KEY 가 있을 때만 사용합니다. 키는 커리어넷 Open API 센터에서 신청합니다.
//    - 하는 일·준비 방법·전망·관련 학과를 Gemini에 "공식 자료"로 넘겨 답변의 근거로 씁니다.
//    - 상담 사례(relSolList)는 개인 이야기라 아이들에게 보여 주지 않도록 쓰지 않습니다.
//    - 같은 키로 주니어 직업정보(초등학생용)도 불러와, 아이 눈높이 설명의 1순위 근거로 씁니다.
// 2) Will Robots Take My Job? (O*NET·BLS 기반 자동화 위험도, 출처 링크 표시 조건으로 무료 사용)
//    - 미국 직업 기준 점수라, 한국 직업과 다를 수 있다고 화면에 함께 안내합니다.
// 3) Anthropic, "Labor market impacts of AI: A new measure and early evidence" (2026-03-05)
//    - 연구의 핵심 결과는 프롬프트 배경 지식으로 넣고,
//    - 함께 공개된 직업별 "실제 AI 사용 비율"(observed exposure, CC BY)은 lib/anthropic-exposure.js에 넣어 결과 카드에 보여 줍니다.

import { EXPOSURE, EXPOSURE_DATASET_URL } from './anthropic-exposure.js';
import { WR_STATIC, WR_CHECKED_AT } from './wr-scores.js';

const FETCH_TIMEOUT_MS = 6000;
const DAY_MS = 24 * 60 * 60 * 1000;

async function fetchWithTimeout(url, ms = FETCH_TIMEOUT_MS, headers = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try { return await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; career-exploration-app)', ...headers } }); }
    finally { clearTimeout(timer); }
}

// ---------------------------------------------------------------------------
// Anthropic 연구 (배경 지식으로 프롬프트에 넣음)
// ---------------------------------------------------------------------------
export const ANTHROPIC_RESEARCH = {
    name: 'Anthropic 연구: AI가 일자리에 미치는 영향 (2026)',
    url: 'https://www.anthropic.com/research/labor-market-impacts',
    summary: `[참고 연구: Anthropic, "Labor market impacts of AI: A new measure and early evidence" (2026년 3월, 미국 자료)]
- '실제 AI 사용 비율'은 AI가 이론적으로 할 수 있는 일 중, 실제 일터에서 AI가 쓰이고 있는 일의 비율이에요.
- AI는 아직 할 수 있는 만큼 쓰이지 않아요. 예: 컴퓨터·수학 직업은 일의 94%를 AI가 이론적으로 도울 수 있지만, 실제로 쓰이는 건 33%예요.
- 실제 사용이 많은 직업: 컴퓨터 프로그래머 75%, 고객 상담원 70%, 자료 입력원 67%, 의료 기록 전문가 67%, 시장 조사원 65%.
- 미국 노동자의 30%는 AI가 거의 쓰이지 않는 직업이에요. 예: 요리사, 오토바이 정비사, 인명 구조원, 바텐더, 설거지 담당.
- 농사(나무 가지치기, 농기계 운전)나 법정에서 사람을 변호하는 일처럼 AI가 할 수 없는 일도 많아요.
- AI 사용이 많은 직업일수록 2034년까지 일자리가 조금 덜 늘어날 것으로 예상돼요(사용 비율 10%p당 성장 전망 0.6%p 낮음).
- 2022년 말 이후 이런 직업에서 실업이 뚜렷하게 늘지는 않았어요. 다만 22~25세 신입이 이런 직업에 새로 들어가는 비율은 약 14% 줄었어요(확실하지 않은 초기 신호).
future_changes를 쓸 때 이 결과와 어긋나지 않게 쓰고, "모두 사라진다"처럼 겁주는 말은 쓰지 마세요. 숫자를 지어내지 마세요.`
};

// 자주 고르는 한국 직업 → 미국 직업(O*NET-SOC). Gemini가 엉뚱한 코드를 고르는 것을 막음.
export const KNOWN_OCCUPATIONS = {
    '과학자': ['19-2031.00', 'Chemists'],
    '소방관': ['33-2011.00', 'Firefighters'],
    '요리사': ['35-2014.00', 'Cooks, Restaurant'],
    '셰프': ['35-1011.00', 'Chefs and Head Cooks'],
    '스마트팜농부': ['11-9013.00', 'Farmers, Ranchers, and Other Agricultural Managers'],
    '농부': ['11-9013.00', 'Farmers, Ranchers, and Other Agricultural Managers'],
    '경찰관': ['33-3051.00', "Police and Sheriff's Patrol Officers"],
    '경찰': ['33-3051.00', "Police and Sheriff's Patrol Officers"],
    '간호사': ['29-1141.00', 'Registered Nurses'],
    '약사': ['29-1051.00', 'Pharmacists'],
    '수의사': ['29-1131.00', 'Veterinarians'],
    '변호사': ['23-1011.00', 'Lawyers'],
    '판사': ['23-1023.00', 'Judges, Magistrate Judges, and Magistrates'],
    '화가': ['27-1013.00', 'Fine Artists, Including Painters, Sculptors, and Illustrators'],
    '가수': ['27-2042.00', 'Musicians and Singers'],
    '기자': ['27-3023.00', 'News Analysts, Reporters, and Journalists'],
    '작가': ['27-3043.00', 'Writers and Authors'],
    '건축가': ['17-1011.00', 'Architects, Except Landscape and Naval'],
    '프로그래머': ['15-1251.00', 'Computer Programmers'],
    '소프트웨어개발자': ['15-1252.00', 'Software Developers'],
    '그래픽디자이너': ['27-1024.00', 'Graphic Designers'],
    '조종사': ['53-2011.00', 'Airline Pilots, Copilots, and Flight Engineers'],
    '비행기조종사': ['53-2011.00', 'Airline Pilots, Copilots, and Flight Engineers'],
    '파일럿': ['53-2011.00', 'Airline Pilots, Copilots, and Flight Engineers'],
    '자동차정비사': ['49-3023.00', 'Automotive Service Technicians and Mechanics'],
    '미용사': ['39-5012.00', 'Hairdressers, Hairstylists, and Cosmetologists'],
    '제빵사': ['51-3011.00', 'Bakers'],
    '운동선수': ['27-2021.00', 'Athletes and Sports Competitors'],
    '통역사': ['27-3091.00', 'Interpreters and Translators'],
    '번역가': ['27-3091.00', 'Interpreters and Translators']
};

const STOP = new Set(['and', 'except', 'other', 'all', 'the', 'of', 'workers', 'including', 'specialists', 'occupations', 'related']);
const words = (t) => normEn(t).split(' ').filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/s$/, ''));
const titlesAgree = (a, b) => { const A = new Set(words(a)); return words(b).some((w) => A.has(w)); };

// Gemini가 준 코드와 직업명이 서로 맞는지 확인해서 믿을 만한 코드만 돌려줌
export function resolveOccupation(soc, titleEn, jobNameKo) {
    const ko = String(jobNameKo || '').replace(/\s/g, '');
    if (KNOWN_OCCUPATIONS[ko]) { const [c, t] = KNOWN_OCCUPATIONS[ko]; return { soc: c, title: t }; }
    const code = String(soc || '').trim();
    const c6 = code.slice(0, 7);
    const t = String(titleEn || '').trim();
    const ex = /^\d{2}-\d{4}$/.test(c6) ? EXPOSURE[c6] : null;
    if (ex && (!t || titlesAgree(ex[0], t))) return { soc: code, title: t || ex[0] };
    if (t) {
        const nt = normEn(t);
        const byTitle = Object.entries(EXPOSURE).find(([, [title]]) => normEn(title) === nt);
        if (byTitle) return { soc: byTitle[0], title: byTitle[1][0] };
        if (!ex) return { soc: code, title: t };   // 6자리 표에 없는 세부 직업명일 수 있음 → WR 검색에 맡김
    }
    return { soc: '', title: '' };                 // 코드와 직업명이 서로 달라 믿기 어려움
}

// 직업별 실제 AI 사용 비율 (Anthropic Economic Index, observed exposure)
export const EXPOSURE_SOURCE = { name: 'Anthropic Economic Index 직업별 데이터 (CC BY)', url: EXPOSURE_DATASET_URL };

export function findExposure(soc, titleEn) {
    const code = String(soc || '').trim().slice(0, 7);
    if (/^\d{2}-\d{4}$/.test(code) && EXPOSURE[code]) {
        const [title, v] = EXPOSURE[code];
        return { soc: code, occupation: title, percent: Math.round(v * 100) };
    }
    const t = normEn(titleEn);
    if (t) {
        for (const [k, [title, v]] of Object.entries(EXPOSURE)) {
            if (normEn(title) === t) return { soc: k, occupation: title, percent: Math.round(v * 100) };
        }
    }
    return null;
}

// ---------------------------------------------------------------------------
// Will Robots Take My Job? CSV
// 열: "SOC Code","Name","Url","Calculated Risk %","Voted Risk %","Votes","Is Group","Group SOC Codes"
// ---------------------------------------------------------------------------
const WR_CSV_URL = 'https://willrobotstakemyjob.com/data/occupations-csv';
let wrCache = null;      // { at, rows, bySoc, bySoc6 }
let wrLoading = null;
let wrFailedAt = 0;
let wrLastError = '';
const WR_TIMEOUT_MS = 5000;  // 실서버에서는 응답 없이 끊기는 경우가 많아 오래 기다리지 않음

export function parseCsv(text) {
    const rows = []; let row = []; let field = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) {
            if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
            else field += c;
        } else if (c === '"') q = true;
        else if (c === ',') { row.push(field); field = ''; }
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(field); field = '';
            if (row.length > 1 || row[0] !== '') rows.push(row);
            row = [];
        } else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
}

export function buildWrIndex(csvText) {
    const [header, ...data] = parseCsv(csvText);
    const col = (name) => header.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
    const iSoc = col('SOC Code'), iName = col('Name'), iUrl = col('Url'), iRisk = col('Calculated Risk %'), iGroup = col('Is Group');
    if ([iSoc, iName, iUrl, iRisk].some((i) => i < 0)) throw new Error('예상과 다른 CSV 형식');
    const rows = data.map((r) => ({
        soc: (r[iSoc] || '').trim(), name: (r[iName] || '').trim(), url: (r[iUrl] || '').trim(),
        risk: parseFloat(String(r[iRisk] || '').replace(/,/g, '')), isGroup: String(r[iGroup]) === 'true'
    })).filter((r) => r.soc && Number.isFinite(r.risk) && /^https:\/\/willrobotstakemyjob\.com\//.test(r.url));
    const bySoc = new Map(); const bySoc6 = new Map();
    for (const r of rows) {
        if (!bySoc.has(r.soc)) bySoc.set(r.soc, r);
        const k6 = r.soc.slice(0, 7); // 예: 29-1215
        if (!bySoc6.has(k6) || r.soc.endsWith('.00')) bySoc6.set(k6, r);
    }
    return { rows, bySoc, bySoc6 };
}

async function loadWr() {
    if (wrCache && Date.now() - wrCache.at < DAY_MS) return wrCache;
    if (Date.now() - wrFailedAt < 30 * 60 * 1000) return wrCache; // 실패하면 30분 동안 다시 시도하지 않음
    if (!wrLoading) {
        wrLoading = (async () => {
            try {
                const r = await fetchWithTimeout(WR_CSV_URL, WR_TIMEOUT_MS, { Accept: 'text/csv,text/plain,*/*' });
                if (!r.ok) throw new Error('HTTP ' + r.status);
                const idx = buildWrIndex(await r.text());
                if (!idx.rows.length) throw new Error('CSV에 직업이 없음');
                wrCache = { at: Date.now(), ...idx }; wrLastError = '';
            } catch (e) {
                wrFailedAt = Date.now(); wrLastError = String(e && e.message || e).slice(0, 200);
                console.error('Will Robots CSV load failed:', e.message);
            } finally { wrLoading = null; }
            return wrCache;
        })();
    }
    return wrLoading;
}

const normEn = (s) => String(s || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

export function findWr(index, soc, titleEn) {
    if (!index) return null;
    const code = String(soc || '').trim();
    if (/^\d{2}-\d{4}(\.\d{2})?$/.test(code)) {
        const hit = index.bySoc.get(code.length === 7 ? code + '.00' : code) || index.bySoc6.get(code.slice(0, 7));
        if (hit) return hit;
    }
    const t = normEn(titleEn);
    if (t) {
        const exact = index.rows.find((r) => normEn(r.name) === t);
        if (exact) return exact;
        const partial = index.rows.find((r) => !r.isGroup && (normEn(r.name).startsWith(t) || t.startsWith(normEn(r.name))));
        if (partial) return partial;
    }
    return null;
}

// 1순위: 적어 둔 표(WR_STATIC), 2순위: 사이트에서 받아 온 CSV (받아지면)
export function findWrStatic(soc, titleEn) {
    const code = String(soc || '').trim();
    const keys = /^\d{2}-\d{4}$/.test(code) ? [code + '.00'] : [code, code.slice(0, 7) + '.00'];
    for (const k of keys) {
        const hit = WR_STATIC[k];
        if (hit) return { soc: k, name: hit[0], url: 'https://willrobotstakemyjob.com/' + hit[1], risk: hit[2] };
    }
    const t = normEn(titleEn);
    if (t) {
        const e = Object.entries(WR_STATIC).find(([, v]) => normEn(v[0]) === t);
        if (e) return { soc: e[0], name: e[1][0], url: 'https://willrobotstakemyjob.com/' + e[1][1], risk: e[1][2] };
    }
    return null;
}

export async function lookupWr(soc, titleEn) {
    return findWrStatic(soc, titleEn) || findWr(await loadWr(), soc, titleEn);
}

// 서버가 켜질 때 미리 받아 두기 (첫 학생이 기다리지 않게)
if (typeof process !== 'undefined' && !process.env.SOURCES_NO_WARMUP) loadWr().catch(() => {});

export async function sourcesStatus() {
    await loadWr().catch(() => null);
    return {
        willRobots: { savedOccupations: Object.keys(WR_STATIC).length, savedCheckedAt: WR_CHECKED_AT, loaded: !!wrCache, occupations: wrCache ? wrCache.rows.length : 0, loadedAt: wrCache ? new Date(wrCache.at).toISOString() : null, lastError: wrLastError || null },
        anthropicExposure: { occupations: Object.keys(EXPOSURE).length },
        careerNetKeySet: !!process.env.CAREERNET_API_KEY
    };
}

// ?status&check : 키가 실제로 통하는지 '교사'로 한 번 조회해 봄 (키 값은 내보내지 않음)
export async function careerNetCheck(name = '교사') {
    const apiKey = process.env.CAREERNET_API_KEY;
    if (!apiKey) return { keySet: false };
    const probe = async (url, pickList, want = name) => {
        try {
            const r = await fetchWithTimeout(url);
            const body = await r.text();
            let list = [];
            try { list = pickList(JSON.parse(body)); } catch { return { ok: false, http: r.status, error: 'JSON이 아닌 응답: ' + body.replace(/\s+/g, ' ').slice(0, 120) }; }
            return { ok: r.ok && list.length > 0, http: r.status, found: list.length, first: list[0] ? (lc(list[0]).job_nm || null) : null, names: list.slice(0, 15).map((j) => lc(j).job_nm), picked: pickJob(list.map(lc), want)?.job_nm || null };
        } catch (e) { return { ok: false, error: e.message }; }
    };
    const q = `apiKey=${encodeURIComponent(apiKey)}&searchJobNm=${encodeURIComponent(name)}`;
    const [jobs, junior] = await Promise.all([
        probe(`${CN_BASE}/jobs.json?${q}`, (d) => arr(d.jobs), CN_ALIAS[squash(name)] || name),
        probe(`${CN_BASE}/juniorjobs.json?${q}`, (d) => arr(d.jobs || d.JOBS))
    ]);
    return { keySet: true, query: name, jobs, junior };
}

// ---------------------------------------------------------------------------
// 커리어넷 직업백과 Open API
// 목록: /cnet/front/openapi/jobs.json?apiKey=&searchJobNm=   상세: /cnet/front/openapi/job.json?apiKey=&seq=
// ---------------------------------------------------------------------------
const CN_BASE = 'https://www.career.go.kr/cnet/front/openapi';
const cnCache = new Map(); // 직업명 -> { at, data }

// 응답 모양이 조금 달라도 글자만 뽑아냄
function texts(node, keys, out = [], depth = 0) {
    if (node == null || depth > 4 || out.length > 12) return out;
    if (typeof node === 'string') { const t = node.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); if (t.length > 1) out.push(t); return out; }
    if (Array.isArray(node)) { node.forEach((n) => texts(n, keys, out, depth + 1)); return out; }
    if (typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) {
            if (/seq|_cd$|_id$|code|dt$|views|likes|rnum|url|img|link/i.test(k)) continue;
            if (!keys || keys.some((x) => k.toLowerCase().includes(x))) texts(v, null, out, depth + 1);
        }
    }
    return out;
}

const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
// 주니어 API 예시는 키가 대문자(JOB_NM)라서, 소문자로 맞춰 읽음
const lc = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.toLowerCase(), v]));
// 검색 결과에서 같은 직업만 고름 (엉뚱한 직업을 근거로 쓰지 않게)
// 1) 이름이 정확히 같음  2) 이름을 나눈 낱말 중 하나와 같음 ('제과사 및 제빵사', '학예사(큐레이터)')
// 3) 아래 참고. (다른 이름 rel_job_nm은 쓰지 않음: 실서버에서 '의사'가 '수의사'로 연결됐음)
// '의사'가 '수의사'에 들어 있는 것처럼 글자만 겹치는 경우는 고르지 않음
const squash = (s) => String(s || '').replace(/\s/g, '');
const nameWords = (s) => String(s || '').replace(/\s및\s/g, ',').split(/[\s,·/()]+/).map(squash).filter(Boolean);
export function pickJob(jobs, name) {
    const q = squash(name);
    if (!q) return null;
    return jobs.find((j) => squash(j.job_nm) === q)
        || jobs.find((j) => nameWords(j.job_nm).includes(q))
        // 3) 앞에 꾸미는 말만 붙은 이름 ('공인회계사', '제과제빵사', '컴퓨터프로그래머'). 짧은 이름(의사 등)은 제외
        || (q.length >= 3 ? jobs.find((j) => { const n = squash(j.job_nm); return n.endsWith(q) && n.length - q.length >= 2; }) : null)
        || null;
}

const clip = (arr, n) => [...new Set(arr)].join(' / ').slice(0, n);

// 아이들이 부르는 이름과 직업백과 이름이 다른 경우 (직업백과에는 '의사' 대신 '전문의사'가 있음)
const CN_ALIAS = { '의사': '전문의사' };

export async function lookupCareerNet(jobName) {
    const apiKey = process.env.CAREERNET_API_KEY;
    const name = String(jobName || '').trim();
    if (!apiKey || !name) return null;
    const hit = cnCache.get(name);
    if (hit && Date.now() - hit.at < DAY_MS) return hit.data;

    let data = null;
    try {
        const listRes = await fetchWithTimeout(`${CN_BASE}/jobs.json?apiKey=${encodeURIComponent(apiKey)}&searchJobNm=${encodeURIComponent(name)}`);
        if (!listRes.ok) throw new Error('HTTP ' + listRes.status);
        const list = await listRes.json();
        const jobs = list.jobs || list.data || list.result || (Array.isArray(list) ? list : []);
        // 목록에서도 상세와 같은 기준으로 고름 ('의사'를 찾다가 '수의사'를 먼저 집으면 아무 자료도 못 쓰게 됨)
        const target = CN_ALIAS[name.replace(/\s/g, '')] || name;
        const pick = pickJob(jobs.map(lc), target);
        if (pick && pick.job_cd) {
            const detailRes = await fetchWithTimeout(`${CN_BASE}/job.json?apiKey=${encodeURIComponent(apiKey)}&seq=${encodeURIComponent(pick.job_cd)}`);
            const d = detailRes.ok ? await detailRes.json() : {};
            data = {
                jobName: d.baseInfo?.job_nm || pick.job_nm,
                work: clip(texts(d.workList || pick.work, null), 600),
                ready: clip(texts(d.jobReadyList, null), 500),
                forecast: clip(texts(d.forecastList, null), 400),
                majors: clip(texts(d.departList, ['depart_name']), 150),
                aptitude: clip(texts(d.aptitudeList, null), 200)
            };
            if (!data.work && !data.ready) data = null;
            // 상세 자료의 직업 이름도 다시 확인 (다른 직업 자료가 붙지 않게)
            if (data && !pickJob([{ job_nm: data.jobName }], target)) { console.error('CareerNet name mismatch:', name, '->', data.jobName); data = null; }
        }
    } catch (e) {
        console.error('CareerNet lookup failed:', e.message);
        data = null;
    }
    cnCache.set(name, { at: Date.now(), data });
    if (cnCache.size > 500) cnCache.delete(cnCache.keys().next().value);
    return data;
}

export function careerNetPrompt(cn) {
    if (!cn) return '';
    return `\n\n[커리어넷 직업백과 공식 자료: ${cn.jobName}]
- 하는 일: ${cn.work}
- 준비 방법: ${cn.ready}
- 직업 전망: ${cn.forecast}
- 관련 학과: ${cn.majors}
- 필요한 적성: ${cn.aptitude}
위 자료는 main_tasks, future_changes의 사실 근거로 참고하세요. 대학·자격증 이야기는 study_later에 넣지 마세요.`;
}

// 공식 자료가 하나라도 있으면 아이 눈높이 규칙을 덧붙임
export const officialRules = (...items) => (items.some(Boolean) ? `

[공식 자료를 쓸 때 꼭 지킬 것]
- 자료의 문장을 그대로 옮기지 말고, 초등학교 5~6학년이 한 번에 이해하는 쉬운 말과 해요체로 바꿔 쓰세요.
- 어려운 말(예: 감사, 재무, 번식, 처방, 경영, 투여, 훼손, 진단, 보존)은 쉬운 말로 바꾸세요. 꼭 필요한 낱말이면 괄호로 풀어 쓰세요. (예: '약을 투여해요' → '약을 놓아 줘요', '진단해요' → '어떤 병인지 알아내요', '보존(오래 잘 지키기)')
- 한자(漢字)는 쓰지 마세요.
- main_tasks와 study_now는 꼭 3개, study_later는 꼭 2개로 쓰세요.
- future_changes의 disappearing에는 실제로 줄어들 일을, new_emerging에는 새로 생길 일을 쓰세요.
- 자료는 사실 확인에만 쓰고, 자료에 없는 내용을 지어내지 마세요.` : '');

// ---------------------------------------------------------------------------
// 커리어넷 주니어 직업정보 Open API (초등학생 눈높이로 쓰인 자료)
// 목록: /juniorjobs.json?apiKey=&searchJobNm=   상세: /juniorjob.json?apiKey=&juniorSeq=
// ---------------------------------------------------------------------------
const jrCache = new Map();
const JR_PAGE = (seq) => (seq ? `https://www.career.go.kr/cloud/j/job/view?seq=${encodeURIComponent(seq)}` : 'https://www.career.go.kr/jr');

export async function lookupJunior(jobName) {
    const apiKey = process.env.CAREERNET_API_KEY;
    const name = String(jobName || '').trim();
    if (!apiKey || !name) return null;
    const hit = jrCache.get(name);
    if (hit && Date.now() - hit.at < DAY_MS) return hit.data;

    let data = null;
    try {
        const listRes = await fetchWithTimeout(`${CN_BASE}/juniorjobs.json?apiKey=${encodeURIComponent(apiKey)}&searchJobNm=${encodeURIComponent(name)}`);
        if (!listRes.ok) throw new Error('HTTP ' + listRes.status);
        const list = await listRes.json();
        const jobs = arr(list.jobs || list.JOBS).map(lc);
        const pick = pickJob(jobs, name);
        if (pick && pick.junior_seq) {
            const detailRes = await fetchWithTimeout(`${CN_BASE}/juniorjob.json?apiKey=${encodeURIComponent(apiKey)}&juniorSeq=${encodeURIComponent(pick.junior_seq)}`);
            const raw = detailRes.ok ? await detailRes.json() : {};
            const d = lc(raw);
            const base = lc(d.baseinfo);
            const video = arr(d.video).map(lc).find((v) => /^https?:\/\//.test(String(v.url || '')));
            data = {
                jobName: base.job_nm || pick.job_nm,
                seq: base.junior_seq || pick.junior_seq,
                summary: clip(texts(base.job_summary || pick.job_summary, null), 300),
                what: clip(texts(d.what_job_list, null), 600),
                howto: clip(texts(d.howto_list, null), 500),
                knowledge: clip(texts(d.knowledge_list, null), 250),
                interest: clip(texts(d.itrst_list, null), 250),
                values: clip(texts(d.vals_list, null), 200),
                video: video ? { title: String(video.title || '').slice(0, 80), url: String(video.url) } : null
            };
            if (!data.what && !data.summary) data = null;
            if (data && !pickJob([{ job_nm: data.jobName }], name)) { console.error('Junior name mismatch:', name, '->', data.jobName); data = null; }
        }
    } catch (e) {
        console.error('CareerNet junior lookup failed:', e.message);
        data = null;
    }
    jrCache.set(name, { at: Date.now(), data });
    if (jrCache.size > 500) jrCache.delete(jrCache.keys().next().value);
    return data;
}

export function juniorPrompt(jr) {
    if (!jr) return '';
    const lines = [['한 줄 소개', jr.summary], ['하는 일', jr.what], ['되는 방법', jr.howto], ['필요한 지식', jr.knowledge], ['어울리는 흥미', jr.interest], ['중요한 가치', jr.values]]
        .filter(([, v]) => v).map(([k, v]) => `- ${k}: ${v}`).join('\n');
    return `\n\n[커리어넷 주니어 직업정보(초등학생용 공식 자료): ${jr.jobName}]
${lines}
이 자료는 job_description, main_tasks, study_now의 사실 근거로 가장 먼저 참고하세요.`;
}

export const JUNIOR_SOURCE = (jr) => ({ name: `커리어넷 주니어 직업정보 '${jr.jobName}'`, url: JR_PAGE(jr.seq) });

export const CAREERNET_SOURCE = (cn) => ({ name: `커리어넷 직업백과 '${cn.jobName}'`, url: 'https://www.career.go.kr/' });

// ---------------------------------------------------------------------------
// Gemini 결과(JSON 문자열)에 출처와 점수를 붙임
// ---------------------------------------------------------------------------
export async function attachSources(text, { careerNet, junior, jobQuery } = {}) {
    let obj;
    try { obj = JSON.parse(text); } catch { return text; }
    if (!obj || !(obj.stage === 'result' || obj.job_name)) return text;
    // 직업 이름에 한자가 남아 있으면 아이가 입력한 이름으로 바꿈
    if (/[\u3400-\u9FFF\uF900-\uFAFF]/.test(String(obj.job_name || '')) && jobQuery) obj.job_name = String(jobQuery).trim();

    const sources = [];
    if (junior) {
        sources.push(JUNIOR_SOURCE(junior));
        if (junior.video) obj.junior_video = junior.video;
    }
    if (careerNet) sources.push(CAREERNET_SOURCE(careerNet));

    const knownKey = [jobQuery, obj.job_name].map((x) => String(x || '').replace(/\s/g, '')).find((x) => KNOWN_OCCUPATIONS[x]);
    const occ = resolveOccupation(obj.soc_code, obj.onet_title_en, knownKey);
    obj.soc_code = occ.soc; obj.onet_title_en = occ.title;
    const wr = (occ.soc || occ.title) ? await lookupWr(occ.soc, occ.title).catch(() => null) : null;
    if (wr) {
        obj.ai_replacement_score = Math.round(wr.risk);
        obj.ai_score_source = { name: 'Will Robots Take My Job?', occupation: wr.name, url: wr.url };
        sources.push({ name: `Will Robots Take My Job? '${wr.name}' (미국 직업 기준)`, url: wr.url });
    } else {
        // 점수를 못 찾았어도 어디서 찾아볼 수 있는지는 알려 줌 (점수는 코봇의 예상)
        sources.push({ name: 'Will Robots Take My Job? (이번엔 이 직업 점수를 못 찾아서, 점수는 코봇의 예상이에요)', url: 'https://willrobotstakemyjob.com/' });
    }
    const ex = findExposure(occ.soc, occ.title);
    if (ex) obj.ai_exposure = ex;
    sources.push({ name: ANTHROPIC_RESEARCH.name, url: ANTHROPIC_RESEARCH.url });
    if (ex) sources.push({ name: `${EXPOSURE_SOURCE.name} '${ex.occupation}'`, url: EXPOSURE_SOURCE.url });
    obj.sources = sources;
    return JSON.stringify(obj);
}
