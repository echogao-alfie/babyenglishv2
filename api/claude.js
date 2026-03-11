export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method Not Allowed" });

  const apiKey = process.env.MINIMAX_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: { message: "Missing MINIMAX_API_KEY in Vercel environment variables." }
    });
  }

  try {
    const incoming = typeof req.body === "string" ? JSON.parse(req.body) : req.body;

    const systemPrompt = incoming.system || "";
    const userMessage = incoming.messages?.[0];

    let textContent = "";
    let imageBase64 = null;
    let imageMediaType = "image/jpeg";

    if (Array.isArray(userMessage?.content)) {
      userMessage.content.forEach(block => {
        if (block.type === "text") textContent = block.text;
        if (block.type === "image") {
          imageBase64 = block.source?.data;
          imageMediaType = block.source?.media_type || "image/jpeg";
        }
      });
    } else if (typeof userMessage?.content === "string") {
      textContent = userMessage.content;
    }

    let userContent;
    if (imageBase64) {
      userContent = [
        { type: "image_url", image_url: { url: `data:${imageMediaType};base64,${imageBase64}` } },
        { type: "text", text: textContent }
      ];
    } else {
      userContent = textContent;
    }

    const minimaxBody = {
      model: "abab6.5s-chat",
      messages: [
        ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
        { role: "user", content: userContent }
      ],
      max_tokens: incoming.max_tokens || 2000,
      temperature: 0.7
    };

    const response = await fetch("https://api.minimax.io/v1/text/chatcompletion_v2", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      },
      body: JSON.stringify(minimaxBody)
    });

    const rawText = await response.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch(e) {
      return res.status(500).json({
        error: { message: `MiniMax non-JSON response: ${rawText.slice(0, 500)}` }
      });
    }

    if (data.base_resp && data.base_resp.status_code !== 0) {
      return res.status(200).json({
        error: { message: `MiniMax error ${data.base_resp.status_code}: ${data.base_resp.status_msg}` }
      });
    }

    if (!response.ok) {
      return res.status(200).json({
        error: { message: `HTTP ${response.status}: ${JSON.stringify(data).slice(0, 400)}` }
      });
    }

    const text = data.choices?.[0]?.message?.content || data.reply || "";

    if (!text) {
      return res.status(200).json({
        error: { message: `Empty MiniMax response: ${JSON.stringify(data).slice(0, 400)}` }
      });
    }

    return res.status(200).json({
      content: [{ type: "text", text }]
    });

  } catch (err) {
    return res.status(500).json({ error: { message: `Server error: ${err.message}` } });
  }
}
