import { GoogleGenAI } from "@google/genai";

const ALLOWED_ORIGINS = new Set([
  "https://stevehathotconz-pixel.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5500"
]);

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp"
]);

// ~1.5M base64 chars ≈ ~1.1 MB decoded image (plenty for 1024px @ 0.8 JPEG)
const MAX_BASE64_LENGTH = 1_500_000;
const MAX_NOTES_LENGTH = 150;
const MIN_GRAMS = 1;
const MAX_GRAMS = 5000;

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

function validateRequestBody(body) {
  if (!body || typeof body !== "object") {
    return { error: "Invalid JSON body" };
  }

  const { imageBase64, mimeType, grams, notes } = body;

  if (typeof mimeType !== "string" || !ALLOWED_MIME_TYPES.has(mimeType)) {
    return { error: "Unsupported image type. Use JPEG, PNG, or WebP." };
  }

  if (typeof imageBase64 !== "string" || imageBase64.length === 0) {
    return { error: "Missing image data" };
  }

  if (imageBase64.length > MAX_BASE64_LENGTH) {
    return { error: "Image payload too large. Please use a smaller photo." };
  }

  let cleanGrams = null;
  if (grams !== undefined && grams !== null && grams !== "") {
    const parsedGrams = Number(grams);
    if (!Number.isFinite(parsedGrams) || parsedGrams < MIN_GRAMS || parsedGrams > MAX_GRAMS) {
      return { error: `Weight must be a number between ${MIN_GRAMS} and ${MAX_GRAMS}g.` };
    }
    cleanGrams = Math.round(parsedGrams * 10) / 10;
  }

  let cleanNotes = "";
  if (notes !== undefined && notes !== null) {
    if (typeof notes !== "string") {
      return { error: "Notes must be text." };
    }
    cleanNotes = notes.trim().slice(0, MAX_NOTES_LENGTH);
  }

  return {
    value: {
      imageBase64,
      mimeType,
      grams: cleanGrams,
      notes: cleanNotes
    }
  };
}

export default {
  async fetch(request) {
    const origin = request.headers.get("origin");

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method !== "POST") {
      return Response.json(
        { error: "Method not allowed" },
        { status: 405, headers: corsHeaders(origin) }
      );
    }

    if (!origin || !ALLOWED_ORIGINS.has(origin)) {
      return Response.json({ error: "Forbidden origin" }, { status: 403 });
    }

    try {
      const rawBody = await request.json().catch(() => null);
      const checked = validateRequestBody(rawBody);

      if (checked.error) {
        return Response.json(
          { error: checked.error },
          { status: 400, headers: corsHeaders(origin) }
        );
      }

      const { imageBase64, mimeType, grams, notes } = checked.value;

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

      const prompt = [
        "Estimate the meal's name and macronutrients from the photo.",
        grams !== null ? `Total weighed portion: ${grams}g.` : "",
        notes ? `Extra context: ${notes}` : "",
        "Return realistic macro estimates."
      ]
        .filter(Boolean)
        .join(" ");

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: [
          { inlineData: { data: imageBase64, mimeType } },
          prompt
        ],
        config: {
          maxOutputTokens: 256,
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
