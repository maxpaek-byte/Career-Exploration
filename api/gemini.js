// api/gemini.js
// - 시스템 프롬프트는 서버에만 둡니다. (브라우저에서 바꿔 보낼 수 없게)
// - 첫 질문(직업 이름)에 대한 결과는 서버 메모리에 저장해 두고 재사용합니다.
//   같은 직업을 여러 학생이 동시에 물어봐도 Gemini는 한 번만 호출됩니다.
// - Gemini 한도 초과(429)·과부하(503) 때는 잠시 기다렸다가 자동으로 다시 시도합니다.

const MODEL = 'gemini-2.5-flash';

const SYSTEM_PROMPT = `당신은 '코봇이'라는 귀엽고 친절한 로봇 캐릭터입니다.
한국 초등학교 5~6학년 학생들의 진로 탐색을 도와줍니다.
규칙: 항상 한국어로, 쉬운 단어, 친근한 해요체 사용. 이모지 적극 활용. 긍정적 표현 사용. 사용자가 질문한 직업에 대해서만 정확히 답변.
답변은 아래 JSON 형식으로만 반환하세요.
{
  "stage": "question" 혹은 "result",
  "question": "추가 질문 내용 (stage가 question일때만)",
  "placeholder": "입력창 힌트 (question일때만)",
  "skip_button": "건너뛰기 버튼 (question일때만)",
  "job_name": "직업명 (result일때만)",
  "job_emoji": "관련 이모지 (result일때만)",
  "job_description": "직업 한 줄 설명 (result일때만)",
  "ai_replacement_score": 숫자(0-100) (result일때만),
  "ai_score_reason": "점수에 대한 이유 (result일때만)",
  "main_tasks": ["하는 일1", "하는 일2", "하는 일3"] (result일때만),
  "future_changes": { "disappearing": "줄어드는 일", "new_emerging": "새로 생기는 역할", "still_important": "여전히 중요한 것" } (result일때만),
  "study_now": ["초등학생 때 할 일1", "할 일2", "할 일3"] (result일때만),
  "study_later": ["중고등학교 때 준비할 일1", "할 일2"] (result일때만),
  "related_jobs": ["관련직업1", "관련직업2"] (result일때만)
}`;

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
    return hit.text;
}

function cacheSet(key, text) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value); // 가장 오래된 것부터 정리
    cache.set(key, { text, at: Date.now() });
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

async function callGemini(apiKey, contents) {
    let waited = 0;
    for (let attempt = 1; ; attempt++) {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
                contents,
                generationConfig: { temperature: 0.7, responseMimeType: 'application/json' }
            })
        });
        const data = await response.json().catch(() => ({}));

        if (response.ok) {
            const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!text) throw new Error('Gemini 응답이 비어 있어요.');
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

const isResult = (text) => {
    try { const o = JSON.parse(text); return o && (o.stage === 'result' || o.job_name); } catch { return false; }
};

export default async function handler(req, res) {
    // POST 요청만 허용
    if (req.method !== 'POST') {
        return res.status(405).json({ error: '허용되지 않는 접근입니다.' });
    }

    // Vercel 환경 변수에서 안전하게 보관된 API 키를 꺼냄
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.status(500).json({ error: '서버에 API 키가 설정되지 않았습니다.' });
    }

    try {
        const { job, messages } = req.body || {};

        // 1) 첫 질문(직업 이름만): 저장된 결과가 있으면 바로 돌려줌
        if (typeof job === 'string' && job.trim()) {
            const key = normalizeJob(job);
            const saved = cacheGet(key);
            if (saved) return res.status(200).json({ result: saved, cached: true });

            let pending = inFlight.get(key);
            if (!pending) {
                pending = callGemini(apiKey, [{ role: 'user', parts: [{ text: job.trim().slice(0, 100) }] }])
                    .then((text) => { if (isResult(text)) cacheSet(key, text); return text; }) // 추가 질문은 저장하지 않음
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
        const geminiContents = messages.slice(-10).map((msg) => ({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: String(msg.content || '').slice(0, 4000) }]
        }));
        const text = await callGemini(apiKey, geminiContents);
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
