// lib/sources.js
// 답변의 근거가 되는 외부 정보처를 모아 둔 곳입니다.
//
// 1) 커리어넷 직업백과 Open API (한국직업능력연구원, 공공누리 제1유형: 출처표시)
//    - 환경 변수 CAREERNET_API_KEY 가 있을 때만 사용합니다. 키는 커리어넷 Open API 센터에서 신청합니다.
//    - 하는 일·준비 방법·전망·관련 학과를 Gemini에 "공식 자료"로 넘겨 답변의 근거로 씁니다.
//    - 상담 사례(relSolList)는 개인 이야기라 아이들에게 보여 주지 않도록 쓰지 않습니다.
// 2) Will Robots Take My Job? (O*NET·BLS 기반 자동화 위험도, 출처 링크 표시 조건으로 무료 사용)
//    - 미국 직업 기준 점수라, 한국 직업과 다를 수 있다고 화면에 함께 안내합니다.
// 3) Anthropic, "Labor market impacts of AI: A new measure and early evidence" (2026)
//    - 데이터 파일 공개는 확인되지 않아, 연구의 핵심 결과를 배경 지식으로만 씁니다.

const FETCH_TIMEOUT_MS = 6000;
const DAY_MS = 24 * 60 * 60 * 1000;

async function fetchWithTimeout(url, ms = FETCH_TIMEOUT_MS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try { return await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'career-exploration-app' } }); }
    finally { clearTimeout(timer); }
}

// ---------------------------------------------------------------------------
// Anthropic 연구 (배경 지식으로 프롬프트에 넣음)
// ---------------------------------------------------------------------------
export const ANTHROPIC_RESEARCH = {
    name: 'Anthropic 연구: AI가 일자리에 미치는 영향 (2026)',
    url: 'https://www.anthropic.com/research/labor-market-impacts',
    summary: `[참고 연구: Anthropic, "Labor market impacts of AI" (2026, 미국 자료)]
- AI가 실제로 쓰이는 정도는 이론적으로 가능한 수준보다 훨씬 낮아요.
- AI가 많이 쓰이는 직업: 컴퓨터 프로그래머(업무의 약 75%), 고객 상담원, 자료 입력원(약 67%).
- 미국 노동자의 약 30%는 AI가 거의 쓰이지 않는 직업이에요. (예: 요리사, 바텐더, 인명 구조원)
- AI가 많이 쓰이는 직업일수록 2034년까지 일자리가 덜 늘어날 것으로 예상돼요.
- 아직 실업이 눈에 띄게 늘지는 않았지만, 젊은 신입의 채용은 조금 줄어든 신호가 있어요.
future_changes를 쓸 때 이 결과와 어긋나지 않게 쓰세요. 숫자를 지어내지 마세요.`
};

// ---------------------------------------------------------------------------
// Will Robots Take My Job? CSV
// 열: "SOC Code","Name","Url","Calculated Risk %","Voted Risk %","Votes","Is Group","Group SOC Codes"
// ---------------------------------------------------------------------------
const WR_CSV_URL = 'https://willrobotstakemyjob.com/data/occupations-csv';
let wrCache = null;      // { at, rows, bySoc, bySoc6 }
let wrLoading = null;
let wrFailedAt = 0;   // 실패하면 10분 동안은 다시 받지 않음 (요청마다 기다리지 않게)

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
    if (Date.now() - wrFailedAt < 10 * 60 * 1000) return wrCache;
    if (!wrLoading) {
        wrLoading = (async () => {
            try {
                const r = await fetchWithTimeout(WR_CSV_URL);
                if (!r.ok) throw new Error('HTTP ' + r.status);
                wrCache = { at: Date.now(), ...buildWrIndex(await r.text()) };
            } catch (e) {
                wrFailedAt = Date.now();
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

export async function lookupWr(soc, titleEn) {
    return findWr(await loadWr(), soc, titleEn);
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

const clip = (arr, n) => [...new Set(arr)].join(' / ').slice(0, n);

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
        const q = name.replace(/\s/g, '');
        const nm = (j) => String(j.job_nm || '').replace(/\s/g, '');
        // 정확히 같은 이름 우선, 없으면 이름이 서로 포함되는 것만 (엉뚱한 직업을 근거로 쓰지 않게)
        const pick = jobs.find((j) => nm(j) === q) || jobs.find((j) => nm(j) && (nm(j).includes(q) || q.includes(nm(j))));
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
위 공식 자료를 바탕으로 main_tasks, future_changes, study_now, study_later를 초등학생이 이해하기 쉽게 바꿔 쓰세요. 자료에 없는 내용을 지어내지 마세요. 대학 이후 이야기는 study_later에 넣지 마세요.`;
}

export const CAREERNET_SOURCE = (cn) => ({ name: `커리어넷 직업백과 '${cn.jobName}'`, url: 'https://www.career.go.kr/' });

// ---------------------------------------------------------------------------
// Gemini 결과(JSON 문자열)에 출처와 점수를 붙임
// ---------------------------------------------------------------------------
export async function attachSources(text, { careerNet } = {}) {
    let obj;
    try { obj = JSON.parse(text); } catch { return text; }
    if (!obj || !(obj.stage === 'result' || obj.job_name)) return text;

    const sources = [];
    if (careerNet) sources.push(CAREERNET_SOURCE(careerNet));

    const wr = await lookupWr(obj.soc_code, obj.onet_title_en).catch(() => null);
    if (wr) {
        obj.ai_replacement_score = Math.round(wr.risk);
        obj.ai_score_source = { name: 'Will Robots Take My Job?', occupation: wr.name, url: wr.url };
        sources.push({ name: `Will Robots Take My Job? '${wr.name}' (미국 직업 기준)`, url: wr.url });
    }
    sources.push({ name: ANTHROPIC_RESEARCH.name, url: ANTHROPIC_RESEARCH.url });
    obj.sources = sources;
    return JSON.stringify(obj);
}
