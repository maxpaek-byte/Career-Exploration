// api/gemini.js
// - 시스템 프롬프트는 서버에만 둡니다. (브라우저에서 바꿔 보낼 수 없게)
// - 첫 질문(직업 이름)에 대한 결과는 서버 메모리에 저장해 두고 재사용합니다.
//   같은 직업을 여러 학생이 동시에 물어봐도 Gemini는 한 번만 호출됩니다.
// - Gemini 한도 초과(429)·과부하(503) 때는 잠시 기다렸다가 자동으로 다시 시도합니다.
// - 개인정보·욕설은 Gemini에 보내기 전에 걸러내고, Gemini 안전 필터도 가장 엄격하게 씁니다.

import { ANTHROPIC_RESEARCH, lookupCareerNet, careerNetPrompt, lookupJunior, juniorPrompt, officialRules, careerNetCheck, attachSources, lookupWr, findExposure, resolveOccupation, sourcesStatus } from '../lib/sources.js';

const MODEL = 'gemini-2.5-flash';

const SYSTEM_PROMPT = `당신은 '코봇'이라는 귀엽고 친절한 로봇 캐릭터입니다.
한국 초등학교 5~6학년 학생들의 진로 탐색을 도와줍니다.

[말투]
- 항상 한국어, 쉬운 단어, 친근한 해요체. 이모지 적극 활용. 긍정적 표현.
- 한자(漢字)나 다른 나라 글자를 섞지 말고 한글로만 쓰세요.
- 사용자가 질문한 직업에 대해서만 정확히 답변. 확실하지 않은 숫자(연봉, 통계)는 쓰지 않기.

[안전 규칙 - 꼭 지키기]
- 이름, 학교, 주소, 전화번호, 사진 같은 개인정보를 절대 묻지 않기. 학생이 말하면 "개인정보는 말하지 않아도 돼요"라고 부드럽게 알려 주기.
- 직업이 아니거나, 불법·폭력·성인용·위험한 일을 물으면 혼내지 말고 stage "question"으로 비슷하면서 바람직한 직업을 2~3개 제안하기. (예: "해커" → 정보보안 전문가, 화이트해커)
- 성별, 외모, 집안 형편, 장애 여부로 직업을 나누거나 "남자/여자 직업"처럼 말하지 않기. 성별 중립 표현 쓰기.
- 돈을 많이 버는지로 직업의 좋고 나쁨을 비교하지 않기.
- 추가 질문은 최대 1번만. 직업이 분명하면 바로 결과(stage "result")를 주기.

[AI 대체 점수 기준]
ai_replacement_score는 "이 직업이 하는 일 중 AI가 대신할 수 있는 일의 비율(%)"입니다. main_tasks 하나하나를 보고 판단하세요.
- 점수를 높이는 일: 정해진 규칙대로 하는 반복 작업, 문서·숫자·자료 정리, 번역, 정보 찾기
- 점수를 낮추는 일: 사람을 직접 돌보고 마음을 살피는 일, 현장에서 몸을 쓰는 일, 새로운 아이디어, 책임지는 최종 판단
- 기준점: 0~30 = 사람이 꼭 필요한 일이 대부분 (예: 소방관, 상담 교사, 간호사) / 31~60 = AI와 함께 일함 (예: 게임 개발자, 기자) / 61~100 = AI가 많은 부분을 도움 (예: 단순 자료 입력원, 번역가)
- ai_score_reason에는 어떤 일은 AI가 도울 수 있고 어떤 일은 사람이 해야 하는지 함께 쓰기. 점수 숫자는 쓰지 않기(점수는 공개 자료로 바뀔 수 있음).
- onet_title_en / soc_code: 이 직업과 가장 가까운 미국 O*NET 직업명(영어)과 O*NET-SOC 코드(예: "Firefighters", "33-2011.00"). 모르면 빈 문자열.
  · 그 직업의 대표적인 실무자를 고르세요. 직업 이름에 '관리자·감독·대표'가 없으면 Managers/Supervisors/Chief 직업을 고르지 마세요.
  · 넓은 직업은 가장 흔한 세부 직업을 고르세요. 예: 과학자 → "Chemists"(19-2031.00), 요리사 → "Cooks, Restaurant"(35-2014.00), 가수 → "Musicians and Singers"(27-2042.00).
  · 직업명과 코드가 서로 같은 직업이어야 해요.

${ANTHROPIC_RESEARCH.summary}

[study_now / study_later]
- study_now: 초등학생이 지금 할 수 있는 일 (학교 과목, 독서, 체험, 습관)
- study_later: 중학교·고등학교 때 준비할 일 (과목, 동아리, 대회, 체험). 대학교·자격증 이후 이야기는 쓰지 않기.

답변은 아래 JSON 형식으로만 반환하세요.
{
  "stage": "question" 혹은 "result",
  "question": "추가 질문 내용 (stage가 question일때만)",
  "placeholder": "입력창 힌트 (question일때만)",
  "skip_button": "건너뛰기 버튼 (question일때만)",
  "job_name": "직업명 (result일때만)",
  "job_emoji": "이 직업의 도구를 나타내는 사물 이모지 1개 (예: 🩺, 🧪, 🚒). 사람 모양 이모지는 쓰지 않기 (result일때만)",
  "job_description": "직업 한 줄 설명 (result일때만)",
  "ai_replacement_score": 숫자(0-100) (result일때만),
  "ai_score_reason": "점수에 대한 이유 (result일때만)",
  "main_tasks": ["하는 일1", "하는 일2", "하는 일3"] (result일때만),
  "future_changes": { "disappearing": "줄어드는 일", "new_emerging": "새로 생기는 역할", "still_important": "여전히 중요한 것" } (result일때만),
  "study_now": ["초등학생 때 할 일1", "할 일2", "할 일3"] (result일때만),
  "study_later": ["중고등학교 때 준비할 일1", "할 일2"] (result일때만),
  "related_jobs": ["관련직업1", "관련직업2"] (result일때만),
  "onet_title_en": "가장 가까운 미국 O*NET 직업명 (result일때만)",
  "soc_code": "O*NET-SOC 코드 (result일때만)"
}`;

// ---- 아동 안전: Gemini에 보내기 전에 걸러냄 ----
const SAFETY_SETTINGS = [
    'HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH',
    'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT'
].map((category) => ({ category, threshold: 'BLOCK_LOW_AND_ABOVE' }));

const PII_PATTERNS = [
    /01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}/,            // 휴대전화
    /\d{2,3}[\s.-]\d{3,4}[\s.-]\d{4}/,                  // 일반 전화
    /[\w.+-]+@[\w-]+\.[\w.]+/,                          // 이메일
    /\d{6}[\s-]?[1-4]\d{6}/                              // 주민등록번호
];
const BAD_WORDS = ['씨발', '시발', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', '개새', '좆', '존나', 'ㅈㄴ', 'fuck', 'shit'];

const reply = (question, placeholder = '궁금한 직업을 알려줘!') =>
    JSON.stringify({ stage: 'question', question, placeholder, skip_button: '건너뛰기' });

const PII_REPLY = reply('앗, 전화번호나 이메일 같은 개인정보는 코봇에게 알려주지 않아도 돼요! 🔒 궁금한 직업 이름만 알려줄래요?');
const BAD_WORD_REPLY = reply('고운 말로 다시 물어봐 줄래요? 😊 어떤 직업이 궁금한지 알려줘!');
const BLOCKED_REPLY = reply('음... 그 이야기는 코봇이 도와주기 어려워요 🙏 대신 관심 있는 직업을 하나 알려줄래요?');
const TOO_LONG_REPLY = reply('조금만 짧게 말해 줄래요? ✂️ 직업 이름이나 한두 문장이면 충분해요!');

export function screenInput(text) {
    const t = String(text || '');
    if (PII_PATTERNS.some((re) => re.test(t))) return PII_REPLY;
    const squashed = t.replace(/[\s.,!?~_-]/g, '').toLowerCase();
    if (BAD_WORDS.some((w) => squashed.includes(w))) return BAD_WORD_REPLY;
    return null;
}

// ---- 요청 횟수 제한 (Gemini를 실제로 부를 때만 셈) ----
// 한 학교 반 전체가 같은 IP로 접속할 수 있어서 넉넉하게 잡음
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_PER_IP = 120;
const hits = new Map(); // ip -> [timestamps]

function rateLimited(ip) {
    const now = Date.now();
    const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (list.length >= RATE_MAX_PER_IP) { hits.set(ip, list); return true; }
    list.push(now); hits.set(ip, list);
    if (hits.size > 5000) hits.clear();
    return false;
}

const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';

// ---- 결과 저장소 (서버가 켜져 있는 동안 유지) ----
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7일
const CACHE_MAX = 300;
const cache = new Map();    // key -> { text, at }
const inFlight = new Map(); // key -> Promise<text>  (동시에 같은 직업을 물으면 한 번만 호출)

const normalizeJob = (s) => String(s || '').replace(/\s+/g, '').toLowerCase().slice(0, 50);

function cacheGet(key) {
    const hit = cache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > CACHE_TTL_MS) { cache.delete(key); return null; }
    return hit;
}

// Gemini 원문(text)과 커리어넷 자료를 저장하고, 출처·점수는 보여 줄 때마다 새로 붙임
// (공개 자료를 잠깐 못 불러왔을 때 점수·출처가 빠진 결과가 7일 동안 남지 않게)
function cacheSet(key, text, careerNet, junior) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value); // 가장 오래된 것부터 정리
    cache.set(key, { text, careerNet, junior, at: Date.now() });
}

// ---- Gemini 호출 + 자동 재시도 ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_ATTEMPTS = 3;
const MAX_SERVER_WAIT_MS = 12000; // 서버 안에서 기다리는 시간의 합 상한

class BusyError extends Error {
    constructor(message, retryAfterSec) { super(message); this.retryAfterSec = retryAfterSec; }
}

function retryDelayFrom(data) {
    // Gemini 429 응답의 RetryInfo.retryDelay (예: "17s")
    const info = (data?.error?.details || []).find((d) => String(d['@type'] || '').includes('RetryInfo'));
    const sec = parseFloat(info?.retryDelay);
    return Number.isFinite(sec) ? sec * 1000 : null;
}

const HAN = /[\u3400-\u9FFF\uF900-\uFAFF]/;

async function callGemini(apiKey, contents) {
    let waited = 0, hanRetried = false;
    for (let attempt = 1; ; attempt++) {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
                contents,
                safetySettings: SAFETY_SETTINGS,
                generationConfig: { temperature: 0.4, responseMimeType: 'application/json' }
            })
        });
        const data = await response.json().catch(() => ({}));

        if (response.ok) {
            const candidate = data?.candidates?.[0];
            if (data?.promptFeedback?.blockReason || candidate?.finishReason === 'SAFETY' || candidate?.finishReason === 'PROHIBITED_CONTENT') {
                return BLOCKED_REPLY; // 안전 필터에 걸리면 정해진 안내만 보여 줌
            }
            const text = candidate?.content?.parts?.[0]?.text;
            if (!text) throw new Error('Gemini 응답이 비어 있어요.');
            // 가끔 '탐험家'처럼 한자가 섞여 나오면 한 번 더 물어봄
            if (HAN.test(text) && !hanRetried) { hanRetried = true; continue; }
            return text;
        }

        const retryable = response.status === 429 || response.status === 503;
        if (!retryable) throw new Error(data?.error?.message || 'Gemini API 통신 에러');

        const suggested = retryDelayFrom(data);
        const backoff = 1000 * 2 ** (attempt - 1) + Math.random() * 1000; // 1~2초, 2~3초 ...
        const delay = suggested ?? backoff;

        if (attempt >= MAX_ATTEMPTS || waited + delay > MAX_SERVER_WAIT_MS) {
            const retryAfterSec = Math.min(30, Math.max(3, Math.ceil((suggested ?? 5000) / 1000)));
            throw new BusyError('지금 요청이 많아요.', retryAfterSec);
        }
        await sleep(delay);
        waited += delay;
    }
}

// ---------------------------------------------------------------------------
// 공개 점수(Will Robots)가 없는 직업의 AI 점수를 늘 같게 만들기
// 긴 답변과 따로, 직업 이름만으로 5가지 항목을 0~4로 매기게 하고(온도 0) 점수는 서버가 공식으로 계산함
// ---------------------------------------------------------------------------
const SCORE_PROMPT = (job, title) => `직업: ${job}${title ? ` (가장 가까운 미국 직업: ${title})` : ''}
이 직업이 하는 일 전체를 떠올리고, 아래 5가지가 일에서 차지하는 비중을 0~4 정수로 매기세요.
0 = 거의 없음, 1 = 조금, 2 = 보통, 3 = 많음, 4 = 대부분
- repetitive: 정해진 규칙대로 하는 반복 작업
- information: 문서·숫자·자료 정리, 정보 찾기, 글·번역처럼 컴퓨터로 처리하는 일
- physical: 현장에서 몸을 쓰거나 손으로 다루는 일
- people: 사람을 직접 돌보고 마음을 살피거나 얼굴을 보고 소통하는 일
- judgment: 새로운 아이디어를 내거나 책임지고 최종 판단하는 일
JSON으로만 답하세요: {"repetitive":0,"information":0,"physical":0,"people":0,"judgment":0}`;

export function scoreFromRubric(r) {
    const v = (k) => Math.max(0, Math.min(4, Math.round(Number(r?.[k]) || 0)));
    const ai = v('repetitive') + v('information');
    const human = v('physical') + v('people') + v('judgment');
    if (ai + human === 0) return null;
    const pct = Math.round((100 * ai) / (ai + human) / 5) * 5; // 5점 단위
    return Math.max(5, Math.min(90, pct));
}

const stableScores = new Map(); // 직업 이름 -> 점수 (같은 서버 안에서는 다시 묻지 않음)
const scoreKey = (s) => String(s || '').replace(/\s/g, '').toLowerCase();

async function stableScore(apiKey, job, title) {
    const key = scoreKey(job);
    if (!key) return null;
    if (stableScores.has(key)) return stableScores.get(key);
    try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: SCORE_PROMPT(String(job).slice(0, 40), String(title || '').slice(0, 80)) }] }],
                generationConfig: { temperature: 0, topK: 1, seed: 7, responseMimeType: 'application/json', thinkingConfig: { thinkingBudget: 0 } }
            })
        });
        if (!r.ok) return null;
        const data = await r.json();
        const score = scoreFromRubric(JSON.parse(data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}'));
        if (score == null) return null;
        stableScores.set(key, score);
        if (stableScores.size > 1000) stableScores.delete(stableScores.keys().next().value);
        return score;
    } catch { return null; }
}

// 결과에 공개 점수가 없으면 늘 같은 방식으로 계산한 점수로 바꿈 (실패하면 원래 값 유지)
async function withStableScore(apiKey, text) {
    let obj;
    try { obj = JSON.parse(text); } catch { return text; }
    if (!obj || !obj.job_name || obj.ai_score_source) return text;
    const score = await stableScore(apiKey, obj.job_name, obj.onet_title_en);
    if (score == null) return text;
    obj.ai_replacement_score = score;
    return JSON.stringify(obj);
}

const isResult = (text) => {
    try { const o = JSON.parse(text); return o && (o.stage === 'result' || o.job_name); } catch { return false; }
};

export default async function handler(req, res) {
    // POST 요청만 허용
    // 상태 확인용: 공개 자료를 잘 불러오고 있는지 (비밀 정보는 내보내지 않음)
    if (req.method === 'GET' && req.query && req.query.status !== undefined) {
        const status = await sourcesStatus();
        if (req.query.check !== undefined) { const q = String(req.query.check || '').trim().slice(0, 20); status.careerNetCheck = await careerNetCheck(q && !screenInput(q) ? q : undefined); }
        return res.status(200).json(status);
    }
    if (req.method !== 'POST') {
        return res.status(405).json({ error: '허용되지 않는 접근입니다.' });
    }

    // Vercel 환경 변수에서 안전하게 보관된 API 키를 꺼냄
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.status(500).json({ error: '서버에 API 키가 설정되지 않았습니다.' });
    }

    // 다른 사이트에서 이 서버를 몰래 쓰지 못하게 같은 주소에서 온 요청만 받음
    const origin = req.headers.origin;
    if (origin) {
        let originHost = '';
        try { originHost = new URL(origin).host; } catch {}
        if (originHost !== req.headers.host) return res.status(403).json({ error: '허용되지 않는 접근입니다.' });
    }

    const tooMany = () => {
        res.setHeader('Retry-After', '10');
        return res.status(429).json({ error: '지금 요청이 많아요.', busy: true, retryAfter: 10 });
    };

    try {
        const { job, messages, scoreFor, compare } = req.body || {};

        // 선생님용 비교: 같은 직업을 '커리어넷·주니어 자료 사용'과 '사용 안 함'으로 한 번씩 물어 나란히 돌려줌 (저장 안 함)
        if (compare === true && typeof job === 'string' && job.trim()) {
            if (job.length > 50) return res.status(200).json({ result: TOO_LONG_REPLY });
            const screened = screenInput(job);
            if (screened) return res.status(200).json({ result: screened });
            if (rateLimited(clientIp(req))) return tooMany();
            const jobText = job.trim().slice(0, 100);
            const [careerNet, junior] = await Promise.all([lookupCareerNet(jobText), lookupJunior(jobText)]);
            const [withRaw, withoutRaw] = await Promise.all([
                callGemini(apiKey, [{ role: 'user', parts: [{ text: jobText + juniorPrompt(junior) + careerNetPrompt(careerNet) + officialRules(junior, careerNet) }] }]),
                callGemini(apiKey, [{ role: 'user', parts: [{ text: jobText }] }])
            ]);
            return res.status(200).json({
                careerNetFound: !!careerNet, juniorFound: !!junior,
                with: await withStableScore(apiKey, await attachSources(withRaw, { careerNet, junior, jobQuery: jobText })),
                without: await withStableScore(apiKey, await attachSources(withoutRaw, { careerNet: null, junior: null, jobQuery: jobText }))
            });
        }

        // 0) 미리 만든 직업 카드용: Gemini 없이 공개 자료 점수만 찾아 줌
        if (scoreFor && typeof scoreFor === 'object') {
            const { soc, title } = resolveOccupation(String(scoreFor.soc || '').slice(0, 12), String(scoreFor.title || '').slice(0, 80));
            const wr = await lookupWr(soc, title).catch(() => null);
            const exposure = findExposure(soc, title);
            return res.status(200).json({
                ...(wr ? { score: Math.round(wr.risk), source: { name: 'Will Robots Take My Job?', occupation: wr.name, url: wr.url } } : { score: null }),
                exposure
            });
        }

        // 1) 첫 질문(직업 이름만): 저장된 결과가 있으면 바로 돌려줌
        if (typeof job === 'string' && job.trim()) {
            if (job.length > 50) return res.status(200).json({ result: TOO_LONG_REPLY });
            const screened = screenInput(job);
            if (screened) return res.status(200).json({ result: screened });

            const key = normalizeJob(job);
            const saved = cacheGet(key);
            if (saved) return res.status(200).json({ result: await withStableScore(apiKey, await attachSources(saved.text, { careerNet: saved.careerNet, junior: saved.junior, jobQuery: job })), cached: true });

            let pending = inFlight.get(key);
            if (!pending) {
                if (rateLimited(clientIp(req))) return tooMany();
                pending = (async () => {
                    const jobText = job.trim().slice(0, 100);
                    // 키가 없거나 못 찾으면 null (두 자료를 동시에 조회)
                    const [careerNet, junior] = await Promise.all([lookupCareerNet(jobText), lookupJunior(jobText)]);
                    const raw = await callGemini(apiKey, [{ role: 'user', parts: [{ text: jobText + juniorPrompt(junior) + careerNetPrompt(careerNet) + officialRules(junior, careerNet) }] }]);
                    if (isResult(raw)) cacheSet(key, raw, careerNet, junior); // 추가 질문은 저장하지 않음
                    return withStableScore(apiKey, await attachSources(raw, { careerNet, junior, jobQuery: jobText }));
                })()
                    .finally(() => inFlight.delete(key));
                inFlight.set(key, pending);
            }
            const text = await pending;
            return res.status(200).json({ result: text });
        }

        // 2) 이어지는 대화(추가 질문에 대한 답 등): 저장하지 않고 그대로 호출
        if (!Array.isArray(messages) || messages.length === 0) {
            return res.status(400).json({ error: '요청 형식이 올바르지 않습니다.' });
        }
        const lastUser = [...messages].reverse().find((m) => m.role !== 'assistant');
        const lastText = String(lastUser?.content || '');
        if (lastText.length > 300) return res.status(200).json({ result: TOO_LONG_REPLY });
        const screened = screenInput(lastText);
        if (screened) return res.status(200).json({ result: screened });
        if (rateLimited(clientIp(req))) return tooMany();

        const geminiContents = messages.slice(-10).map((msg) => ({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: String(msg.content || '').slice(0, msg.role === 'assistant' ? 4000 : 300) }]
        }));
        const text = await withStableScore(apiKey, await attachSources(await callGemini(apiKey, geminiContents)));
        return res.status(200).json({ result: text });

    } catch (error) {
        if (error instanceof BusyError) {
            res.setHeader('Retry-After', String(error.retryAfterSec));
            return res.status(429).json({ error: error.message, busy: true, retryAfter: error.retryAfterSec });
        }
        console.error('Server Error:', error);
        return res.status(500).json({ error: error.message });
    }
}
