function buildPrompt({ mode, context, memory, sceneStage, instruction, selectedText, sourceText, previousSource, previousTarget, translationBrief, chapterKind, retrieved }) {
  const parts = [];
  if (memory?.trim()) parts.push(`[STORY MEMORY / STYLE NOTES]\n${memory.trim()}`);
  if (sceneStage?.trim()) parts.push(`[CURRENT SCENE STAGE]\n${sceneStage.trim()}`);
  if (retrieved?.trim() && mode !== "translate") {
    parts.push(`[RELEVANT PASSAGES FROM THE AUTHOR'S BOOK AND RESEARCH NOTES — facts to stay consistent with; use them silently, never copy them into the text]\n${retrieved.trim()}`);
  }
  if (instruction?.trim()) parts.push(`[INSTRUCTION]\n${instruction.trim()}`);

  if (mode === "translate") {
    if (previousSource && previousTarget) {
      parts.push(
        `[PREVIOUS PASSAGE — ITALIAN (already translated, for continuity only)]\n${previousSource}`,
        `[PREVIOUS PASSAGE — ENGLISH (your translation, for continuity only)]\n${previousTarget}`
      );
    }
    if (translationBrief?.trim()) parts.push(`[TRANSLATION BRIEF FROM THE AUTHOR — follow it]\n${translationBrief.trim()}`);
    if (chapterKind?.trim()) parts.push(`[THIS CHAPTER]\n${chapterKind.trim()}`);
    parts.push(`[ITALIAN TEXT]\n${sourceText ?? ""}`);
    parts.push(
      "[TASK]\nTranslate ONLY the text marked [ITALIAN TEXT] into American English. Be as literal and faithful as possible: keep the sentence structure, rhythm, punctuation choices, paragraph breaks and every detail; add nothing, omit nothing, do not summarize, do not explain. Keep markdown exactly: *italic* stays *italic*, **bold** stays **bold**, lines starting with # stay headings. Use curly quotes “ ” (and ‘ ’ nested) with American punctuation inside the quotes. Keep names and fixed terms exactly as in the story memory (for example Böögg, Sechseläuten, Praz-Sèche). Leave lines in other languages (Swiss German, French, patois) unchanged. Output only the English translation, no commentary, no notes."
    );
  } else if (mode === "rewrite") {
    parts.push(`[SURROUNDING CONTEXT]\n${context}`);
    parts.push(`[PASSAGE TO REWRITE]\n${selectedText ?? ""}`);
    parts.push(
      "[TASK]\nRewrite ONLY the passage above marked [PASSAGE TO REWRITE], applying the instruction if given. Match the established voice, register, and scene stage exactly. Output only the rewritten passage, no commentary, no quotation marks."
    );
  } else {
    parts.push(`[MANUSCRIPT SO FAR — already written, do not repeat any of it]\n${context}`);
    parts.push(
      "[TASK]\nContinue the manuscript directly from where it left off. Match the established voice and register exactly. Start with new text only — do NOT repeat or echo the last sentence(s) above. Output only the continuation, no commentary."
    );
  }
  return parts.join("\n\n");
}

/** fetch() to Ollama with a readable error when the server isn't running. */
async function ollamaFetch(url, init) {
  try {
    return await fetch(url, init);
  } catch {
    throw new Error(
      `Can't reach Ollama at ${new URL(url).origin}. Start the Ollama app (or run 'ollama serve') and try again.`
    );
  }
}

/** POST to Ollama with thinking switched off (models like Gemma 4 or Qwen 3 would otherwise reason first,
    which is slow and eats the answer-length budget). Models without a thinking switch that reject the
    field get the same request again without it. */
async function ollamaPost(url, body) {
  const send = (b) => ollamaFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  let res = await send({ ...body, think: false });
  if (res.status === 400) {
    const txt = await res.clone().text().catch(() => "");
    if (/think/i.test(txt)) res = await send(body);
  }
  return res;
}
/** Removes reasoning a model may still print inline. */
function stripThinking(t) {
  return String(t || "").replace(/<think(ing)?>[\s\S]*?<\/think(ing)?>/gi, "").replace(/^[\s\S]*?<\/think(ing)?>/i, "").trim();
}

async function ollamaGenerate({ baseUrl, model, ...opts }) {
  const prompt = buildPrompt(opts);
  const res = await ollamaPost(`${baseUrl}/api/generate`, {
    model,
    prompt,
    stream: false,
    options: { num_predict: opts.maxTokens || 400, num_ctx: 8192 }, // room for lorebook + scene text
  });
  if (res.status === 404) throw new Error(`Model '${model}' not found in Ollama. Check the name with 'ollama list'.`);
  if (!res.ok) {
    throw new Error(
      `Ollama request failed (${res.status}). Is 'ollama serve' running and is '${model}' pulled?`
    );
  }
  const data = await res.json();
  return stripThinking(data.response);
}

async function ollamaChat({ baseUrl, model, systemPrompt, messages }) {
  const res = await ollamaPost(`${baseUrl}/api/chat`, {
    model,
    stream: false,
    options: { num_ctx: 8192 },
    messages: [
      ...(systemPrompt?.trim() ? [{ role: "system", content: systemPrompt }] : []),
      ...messages,
    ],
  });
  if (res.status === 404) throw new Error(`Model '${model}' not found in Ollama. Check the name with 'ollama list'.`);
  if (!res.ok) throw new Error(`Ollama chat request failed (${res.status}).`);
  const data = await res.json();
  return stripThinking(data.message?.content);
}

async function anthropicGenerate({ apiKey, model, ...opts }) {
  const prompt = buildPrompt(opts);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: opts.maxTokens || 400,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic request failed (${res.status}).`);
  const data = await res.json();
  return (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
}

async function anthropicChat({ apiKey, model, systemPrompt, messages }) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({ model, max_tokens: 1000, system: systemPrompt || undefined, messages }),
  });
  if (!res.ok) throw new Error(`Anthropic chat failed (${res.status}).`);
  const data = await res.json();
  return (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
}

async function openAiShapedGenerate(url, { apiKey, model, ...opts }) {
  const prompt = buildPrompt(opts);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      max_tokens: opts.maxTokens || 400,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`Request failed (${res.status}).`);
  const data = await res.json();
  return (data.choices?.[0]?.message?.content || "").trim();
}

async function openAiShapedChat(url, { apiKey, model, systemPrompt, messages }) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      max_tokens: 1000,
      messages: [
        ...(systemPrompt?.trim() ? [{ role: "system", content: systemPrompt }] : []),
        ...messages,
      ],
    }),
  });
  if (!res.ok) throw new Error(`Chat request failed (${res.status}).`);
  const data = await res.json();
  return (data.choices?.[0]?.message?.content || "").trim();
}

const DEFAULT_MODELS = {
  local: "rocinante-fixed",
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-4o",
  grok: "grok-4",
};

async function generate(provider, opts, apiKey) {
  const model = opts.model || DEFAULT_MODELS[provider];
  switch (provider) {
    case "local":
      return ollamaGenerate({ baseUrl: opts.ollamaUrl || "http://localhost:11434", model, ...opts });
    case "anthropic":
      return anthropicGenerate({ apiKey, model, ...opts });
    case "openai":
      return openAiShapedGenerate("https://api.openai.com/v1/chat/completions", { apiKey, model, ...opts });
    case "grok":
      return openAiShapedGenerate("https://api.x.ai/v1/chat/completions", { apiKey, model, ...opts });
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}

async function chat(provider, { model, systemPrompt, messages, ollamaUrl }, apiKey) {
  const resolvedModel = model || DEFAULT_MODELS[provider];
  switch (provider) {
    case "local":
      return ollamaChat({ baseUrl: ollamaUrl || "http://localhost:11434", model: resolvedModel, systemPrompt, messages });
    case "anthropic":
      return anthropicChat({ apiKey, model: resolvedModel, systemPrompt, messages });
    case "openai":
      return openAiShapedChat("https://api.openai.com/v1/chat/completions", { apiKey, model: resolvedModel, systemPrompt, messages });
    case "grok":
      return openAiShapedChat("https://api.x.ai/v1/chat/completions", { apiKey, model: resolvedModel, systemPrompt, messages });
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}

/** Live list of models offered by a provider, so the dropdown stays current
    when new models are released. Returns [{id, label}] (newest first where
    the provider sorts that way). */
async function listModels(provider, apiKey, ollamaUrl) {
  if (provider === "local") {
    const res = await ollamaFetch(`${ollamaUrl || "http://localhost:11434"}/api/tags`);
    if (!res.ok) throw new Error(`Ollama not reachable (${res.status}).`);
    const d = await res.json();
    return (d.models || []).map((m) => ({ id: m.name, label: m.name }));
  }
  if (provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/models?limit=1000", {
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    });
    if (!res.ok) throw new Error(`Model list failed (${res.status}).`);
    const d = await res.json();
    return (d.data || []).map((m) => ({ id: m.id, label: m.display_name || m.id }));
  }
  const url = provider === "openai" ? "https://api.openai.com/v1/models" : "https://api.x.ai/v1/models";
  const res = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) throw new Error(`Model list failed (${res.status}).`);
  const d = await res.json();
  let ids = (d.data || []).map((m) => m.id);
  if (provider === "openai") {
    ids = ids.filter((id) => /^(gpt|o\d|chatgpt)/.test(id) &&
      !/(embed|whisper|tts|audio|realtime|transcribe|image|moderation|search|instruct)/.test(id));
  } else {
    ids = ids.filter((id) => !/(image|imagine|video|embed)/.test(id));
  }
  return ids.sort().reverse().map((id) => ({ id, label: id }));
}

module.exports = { generate, chat, listModels, DEFAULT_MODELS };
