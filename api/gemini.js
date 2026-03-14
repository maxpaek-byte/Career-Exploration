// api/gemini.js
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
        const { messages, systemPrompt } = req.body;

        // Gemini API가 이해할 수 있는 형태로 메시지 변환
        const geminiContents = messages.map(msg => ({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: msg.content }]
        }));

        // 서버에서 구글 Gemini API 호출 (브라우저에는 절대 노출 안 됨!)
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents: geminiContents,
                generationConfig: { temperature: 0.7, responseMimeType: "application/json" }
            })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error?.message || 'Gemini API 통신 에러');
        }

        // 결과 텍스트만 추출해서 프론트엔드로 전달
        const rawText = data.candidates[0].content.parts[0].text;
        res.status(200).json({ result: rawText });

    } catch (error) {
        console.error('Server Error:', error);
        res.status(500).json({ error: error.message });
    }
}
