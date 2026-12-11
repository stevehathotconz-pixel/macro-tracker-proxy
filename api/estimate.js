import { GoogleGenAI } from "@google/genai";

const ALLOWED_ORIGINS = new Set([
  "https://stevehathotconz-pixel.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5500"
]);

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

export default {
  async fetch(request) {
    const origin = request.headers.get("origin");

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method !== "POST") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders(origin) });
    }

    if (!origin || !ALLOWED_ORIGINS.has(origin)) {
      return Response.json({ error: "Forbidden origin" }, { status: 403 });
    }

    try {
      const { imageBase64, mimeType, grams, notes } = await request.json();

      if (!imageBase64 || !mimeType) {
        return Response.json(
          { error: "Missing imageBase64 or mimeType" },
          { status: 400, headers: corsHeaders(origin) }
        );
      }

      // Reads GEMINI_API_KEY from Vercel environment variables
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

      const prompt = [
        "Estimate the meal's name and macronutrients from the photo.",
        grams ? `Total weighed portion: ${grams}g.` : "",
        notes ? `Extra context: ${notes}` : "",
        "Return realistic macro estimates."
      ].filter(Boolean).join(" ");

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: [
          { inlineData: { data: imageBase64, mimeType } },
          prompt
        ],
        config: {
          responseMimeType: "application/json",
          responseJsonSchema: {
            type: "object",
            properties: {
              name: { type: "string" },
              kcal: { type: "number" },
              protein: { type: "number" },
              fat: { type: "number" },
              carbs: { type: "number" }
            },
            required: ["name", "kcal", "protein", "fat", "carbs"]
          }
        }
      });

      const data = JSON.parse(response.text);
      return Response.json(data, { status: 200, headers: corsHeaders(origin) });
    } catch (err) {
      return Response.json(
        { error: "Failed to estimate meal", detail: err?.message || "Unknown error" },
        { status: 500, headers: corsHeaders(origin) }
      );
    }
  }
};
