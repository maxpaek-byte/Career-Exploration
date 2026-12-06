// api/job-image.js
// 미리 준비한 그림이 없는 직업의 그림을 Gemini 이미지 모델로 만들어 돌려줍니다.
// - 사람은 그리지 않고 그 직업의 도구·사물만 그려요. (성별 고정관념, 얼굴 관련 안전 문제를 피하기 위해)
// - 한 번 만든 그림은 서버 메모리와 Vercel CDN에 저장되어 같은 직업은 다시 만들지 않아요.
//   (새로 배포하면 CDN 저장분이 비워질 수 있어요. 오래 보관하려면 Vercel Blob 연결이 필요해요.)
// - 끄려면 Vercel 환경 변수 JOB_IMAGE_GEN=off
// - 하루 최대 생성 수: JOB_IMAGE_DAILY_MAX (기본 100장)

import { screenInput } from './gemini.js';

export const config = { maxDuration: 60 };

const MODELS = [process.env.JOB_IMAGE_MODEL, 'gemini-3.1-flash-image', 'gemini-2.5-flash-image'].filter(Boolean);
let workingModel = null;
let lastError = null; // { at, job, message }  — /api/job-image?status 로 확인

const DAILY_MAX = Number(process.env.JOB_IMAGE_DAILY_MAX || 100);
let day = '', madeToday = 0;

const store = new Map();     // key -> { buf, type }
const inFlight = new Map();  // key -> Promise
const STORE_MAX = 150;

const ipHits = new Map();
function ipLimited(ip) {
    const now = Date.now();
    const list = (ipHits.get(ip) || []).filter((t) => now - t < 60_000);
    if (list.length >= 20) return true;
    list.push(now); ipHits.set(ip, list);
    if (ipHits.size > 5000) ipHits.clear();
    return false;
}

export function jobKey(job) {
    const t = String(job || '').normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 20) return null;
    if (!/^[가-힣a-zA-Z0-9 ]+$/.test(t)) return null;     // 직업 이름에 쓰이는 글자만
    if (screenInput(t)) return null;                     // 욕설·개인정보
    return t;
}

export function imagePrompt(job) {
    return `A single cute 3D icon in a soft, glossy, rounded style (like Microsoft Fluent 3D emoji) that represents the job "${job}" (a Korean job name).
Show only the main tools, equipment, or objects used in this job, arranged together as one neat group in the center.
Strict rules: no people, no faces, no hands, no body parts, no animals unless the job is about animals, no text, no letters, no numbers, no logos, nothing scary or violent.
Plain solid very light blue-gray background (#E4ECF4), soft studio lighting, friendly for elementary school children.`;
}

async function generate(apiKey, job) {
    const tryModels = workingModel ? [workingModel] : MODELS;
    let lastErr = null;
    for (const model of tryModels) {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: imagePrompt(job) }] }],
                generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1' } }
            })
        });
        if (!r.ok) {
            let detail = ''; try { detail = (await r.json())?.error?.message || ''; } catch {}
            const err = new Error(`${model}: HTTP ${r.status} ${detail}`.slice(0, 1200));
            if ([400, 403, 404, 429].includes(r.status)) { lastErr = lastErr ? new Error(lastErr.message + ' | ' + err.message) : err; continue; } // 다음 모델로
            throw err;
        }
        const data = await r.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const img = parts.find((p) => p.inlineData && /^image\//.test(p.inlineData.mimeType || ''));
        if (!img) throw new Error(`${model}: 그림 없음 (${data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || 'unknown'})`);
        workingModel = model;
        return { buf: Buffer.from(img.inlineData.data, 'base64'), type: img.inlineData.mimeType };
    }
    throw lastErr || new Error('사용할 수 있는 이미지 모델 없음');
}

export default async function handler(req, res) {
    if (req.method !== 'GET') return res.status(405).end();
    // 상태 확인: 그림 만들기가 왜 실패했는지 (비밀 정보는 내보내지 않음)
    if (req.query && req.query.status !== undefined) {
        // ?status&test : 그 자리에서 한 장 만들어 보고 성공/실패 이유를 알려 줌 (서버가 여러 대라 lastError가 비어 있을 수 있어서)
        let test;
        if (req.query.test !== undefined && process.env.GEMINI_API_KEY && madeToday < DAILY_MAX) {
            madeToday++;
            try { const img = await generate(process.env.GEMINI_API_KEY, '탐험가'); test = { ok: true, model: workingModel, bytes: img.buf.length }; }
            catch (e) { test = { ok: false, message: String(e.message || e).replace(/key=[^&\s]+/g, 'key=***').slice(0, 1200) }; }
        }
        return res.status(200).json({ test,
            enabled: String(process.env.JOB_IMAGE_GEN || '').toLowerCase() !== 'off',
            apiKeySet: !!process.env.GEMINI_API_KEY,
            models: MODELS, workingModel, madeToday, dailyMax: DAILY_MAX, lastError
        });
    }
    if (String(process.env.JOB_IMAGE_GEN || '').toLowerCase() === 'off') return res.status(404).end();
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(404).end();

    // 이 사이트 화면에서 부른 것만 (다른 사이트가 비용을 쓰지 못하게)
    const ref = req.headers.referer || req.headers.origin;
    if (ref) { let h = ''; try { h = new URL(ref).host; } catch {} if (h !== req.headers.host) return res.status(403).end(); }

    const key = jobKey(req.query?.job);
    if (!key) return res.status(400).end();

    const send = ({ buf, type }) => {
        res.setHeader('Content-Type', type || 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=604800, s-maxage=31536000, immutable');
        return res.status(200).send(buf);
    };
    const saved = store.get(key);
    if (saved) return send(saved);

    let pending = inFlight.get(key);
    if (!pending) {
        const today = new Date().toISOString().slice(0, 10);
        if (today !== day) { day = today; madeToday = 0; }
        if (madeToday >= DAILY_MAX) return res.status(429).end();
        const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
        if (ipLimited(ip)) return res.status(429).end();
        madeToday++;
        pending = generate(apiKey, key)
            .then((img) => { if (store.size >= STORE_MAX) store.delete(store.keys().next().value); store.set(key, img); return img; })
            .finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
    }
    try { return send(await pending); }
    catch (e) {
        console.error('job image failed:', e.message);
        lastError = { at: new Date().toISOString(), job: key, message: String(e.message || e).replace(/key=[^&\s]+/g, 'key=***').slice(0, 1200) };
        res.setHeader('Cache-Control', 'no-store');
        return res.status(404).end();
    }
}
