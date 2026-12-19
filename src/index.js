const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

const MAX_PROMPT_LENGTH = 2048;

const DEFAULT_WIDTH = 1024;
const DEFAULT_HEIGHT = 576;

function json(data, status = 200) {
return new Response(JSON.stringify(data), {
status,
headers: {
"content-type": "application/json; charset=utf-8",
"cache-control": "no-store"
}
});
}

function getErrorStatus(message) {
const lower = message.toLowerCase();

if (/limit|quota|rate|too many|capacity|overloaded|throttl/.test(lower)) {
return 429;
}

return 502;
}

export default {
async fetch(request, env) {
const url = new URL(request.url);

if (request.method === "GET" && url.pathname === "/api/health") {
  return json({
    ok: true,
    provider: "Cloudflare Workers AI",
    model: MODEL,
    resolution: "1024x576",
    aspectRatio: "16:9"
  });
}

if (request.method !== "POST" || url.pathname !== "/api/generate") {
  return new Response("Not found", { status: 404 });
}

if (!env.AI) {
  return json({
    error: "Workers AI binding is missing. Check wrangler.jsonc."
  }, 503);
}

let body;

try {
  body = await request.json();
} catch {
  return json({ error: "Invalid JSON request." }, 400);
}

const prompt = typeof body.prompt === "string"
  ? body.prompt.trim()
  : "";

if (!prompt) {
  return json({ error: "An image prompt is required." }, 400);
}

if (prompt.length > MAX_PROMPT_LENGTH) {
  return json({
    error: `Prompt exceeds ${MAX_PROMPT_LENGTH} characters.`
  }, 400);
}

try {
  const form = new FormData();

  form.append("prompt", prompt);
  form.append("width", String(DEFAULT_WIDTH));
  form.append("height", String(DEFAULT_HEIGHT));

  const formResponse = new Response(form);

  const contentType = formResponse.headers.get("content-type");

  if (!formResponse.body || !contentType) {
    throw new Error("Could not prepare image-generation request.");
  }

  const result = await env.AI.run(MODEL, {
    multipart: {
      body: formResponse.body,
      contentType
    }
  });

  if (
    !result ||
    typeof result.image !== "string" ||
    result.image.length < 1000
  ) {
    throw new Error("The image engine returned invalid image data.");
  }

  return json({
    image: result.image,
    mimeType: "image/jpeg",
    model: MODEL,
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
    aspectRatio: "16:9"
  });

} catch (error) {
  const message = String(
    error?.message || error || "Image generation failed."
  ).slice(0, 500);

  const status = getErrorStatus(message);

  return json({
    error: message,
    code: status === 429
      ? "FREE_QUOTA_OR_RATE_LIMIT"
      : "GENERATION_FAILED",
    model: MODEL
  }, status);
}

}
};
