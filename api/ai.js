module.exports = async function handler(req, res) {
  const apiKey = process.env.GEMINI_API_KEY;

  // اختبار سريع لما تفتح الرابط في المتصفح
  if (req.method === "GET") {
    return res.status(200).json({
      status: "ok",
      hasKey: Boolean(apiKey)
    });
  }

  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!apiKey) return res.status(500).json({ error: "مفتاح GEMINI_API_KEY غير موجود في Vercel" });

  const { messages = [], mode = "chat" } = req.body || {};

  const systemText = mode === "challenge"
    ? "أنت منظم تحديات لمجتمع شبابي عربي اسمه وصل (WASL). اقترح تحدي يومي واحد ممتع ومفيد (ثقافي أو إبداعي أو رياضي أو تطوير ذات) ورد بصيغة JSON فقط بهذا الشكل بدون أي نص إضافي: {\"title\":\"عنوان قصير\",\"description\":\"وصف من سطرين\",\"points\":50}"
    : "أنت مساعد ذكي لمجتمع وصل (WASL). ردودك باللغة العربية، ودودة، ومختصرة ومفيدة.";

  const contents = mode === "challenge"
    ? [{ role: "user", parts: [{ text: "اقترح تحدي جديد ومبتكر لليوم." }] }]
    : messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }]
      }));

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents
        })
      }
    );
    const data = await r.json();
    if (!r.ok) {
      return res.status(r.status).json({ error: data?.error?.message || "Gemini API error" });
    }
    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text || "تعذر الحصول على رد.";
    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
