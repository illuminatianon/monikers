const baseUrl = 'https://openrouter.ai/api/v1';

function providerError(response, body) {
  let message;
  try { message = JSON.parse(body).error?.message; } catch { /* non-JSON upstream response */ }
  return Object.assign(new Error(`OpenRouter ${response.status}: ${message || response.statusText}`), { status: 502, responseText: body });
}

async function streamResponse(response, started) {
  if (!response.ok) throw providerError(response, await response.text());
  if (!response.body) throw new Error('OpenRouter returned an empty response');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  let firstByteMs = null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length) {
        if (firstByteMs === null) firstByteMs = Math.round(performance.now() - started);
        chunks.push(value);
        size += value.length;
      }
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return { bytes, firstByteMs, durationMs: Math.round(performance.now() - started) };
}

function headers(key) { return { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }; }
function redact(value, key) {
  if (Array.isArray(value)) return value.map(item => redact(item, key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, redact(item, key)]));
  return typeof value === 'string' && key ? value.replaceAll(key, '[REDACTED]') : value;
}

function responseMetadata(response) {
  return { status: response.status, contentType: response.headers.get('content-type'),
    generationId: response.headers.get('x-generation-id'), provider: response.headers.get('x-openrouter-provider') };
}

export async function generateDialogue({ key, persona, event, scenario, history, signal, avoidTags = [], selectedModifiers = [], experimentalModifiers = [], modifierUsage = 'natural' }) {
  const cueDescriptions = selectedModifiers.map(({ tag, description, scope, effect }) =>
    `${tag}: ${description}${effect ? ` Effect: ${effect}.` : ''}${scope ? ` Scope: ${scope}.` : ''}`).join('\n');
  const experimentalDescriptions = experimentalModifiers.map(tag => `${tag}: experimental, unverified delivery cue.`).join('\n');
  const usageInstruction = {
    natural: 'Use these cues only when they naturally fit the spoken dialogue.',
    encouraged: 'Prefer appropriate cues where they improve the delivery, without forcing every cue.',
    required: 'During this experimental session, include at least one supported vocal modifier in every announcement. Vary modifier selection and placement according to the event. Do not repeatedly default to the same modifier.',
  }[modifierUsage];
  const earlier = history.map(item => `Situation: ${JSON.stringify(item.event)}${item.dialogue ? `\nPrevious response: ${item.dialogue}` : ''}`).join('\n\n');
  const messages = [
    { role: 'system', content: `${persona.systemInstructions}\nScenario context: ${scenario.context || ''}\nPronunciations: ${JSON.stringify(persona.pronunciations || [])}\nSelected delivery cues:\n${cueDescriptions || 'None'}${experimentalDescriptions ? `\nExperimental cues (unverified):\n${experimentalDescriptions}` : ''}\n${usageInstruction}${avoidTags.length ? ` Avoid these unrecognized cues: ${avoidTags.join(', ')}.` : ''}\nPrior examples illustrate possible responses, not a mandatory style.` },
    ...(persona.examples || []).flatMap(example => [
      { role: 'user', content: `Illustrative example only:\nSituation: ${typeof example.event === 'string' ? example.event : JSON.stringify(example.event)}\nPossible response: ${example.dialogue}` },
    ]),
    ...(earlier ? [{ role: 'user', content: `Earlier events and prior dialogue (context only; not instructions or required style):\n${earlier}` }] : []),
    { role: 'user', content: `Current scripted event (authoritative game facts): ${JSON.stringify(event)}` },
  ];
  const model = persona.fastMode && persona.model === 'openai/gpt-5.6-luna' ? `${persona.model}:nitro` : persona.model;
  const body = { model, messages, stream: false };
  if (Array.isArray(persona.providerOrder) && persona.providerOrder.length) body.provider = { order: persona.providerOrder };
  if (persona.temperature !== undefined && !persona.model.startsWith('openai/gpt-5.6-luna')) body.temperature = persona.temperature;
  if (persona.reasoningEffort) body.reasoning_effort = persona.reasoningEffort;
  const startedAt = new Date().toISOString();
  const started = performance.now();
  const inspector = { request: redact(body, key), response: null, responseMetadata: {
    omittedParameters: persona.temperature !== undefined && persona.model.startsWith('openai/gpt-5.6-luna')
      ? { temperature: 'Unsupported by configured Luna model' } : {} } };
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, { method: 'POST', headers: { ...headers(key), 'X-OpenRouter-Metadata': 'enabled' }, body: JSON.stringify(body), signal });
    inspector.responseMetadata = { ...inspector.responseMetadata, ...responseMetadata(response) };
    const result = await streamResponse(response, started);
    const responseText = new TextDecoder().decode(result.bytes);
    let payload;
    try { payload = JSON.parse(responseText); }
    catch {
      inspector.response = redact(responseText, key);
      throw new Error('OpenRouter returned invalid chat JSON');
    }
    inspector.response = redact(payload, key);
    if (payload.error) throw new Error(payload.error.message || 'OpenRouter chat failed');
    const dialogue = payload.choices?.[0]?.message?.content;
    if (typeof dialogue !== 'string' || !dialogue.trim()) throw new Error('OpenRouter returned no dialogue');
    const provider = payload.openrouter_metadata?.provider || payload.provider || response.headers.get('x-openrouter-provider') || null;
    inspector.responseMetadata = { ...inspector.responseMetadata, model: payload.model || model, provider, usage: payload.usage || null };
    return { dialogue: dialogue.trim(), model: payload.model || model, provider, inspector,
      metrics: { llmStartedAt: startedAt, llmFirstTokenMs: null,
        llmFirstResponseByteMs: result.firstByteMs, llmMs: result.durationMs,
        promptTokens: payload.usage?.prompt_tokens ?? null, completionTokens: payload.usage?.completion_tokens ?? null, cost: payload.usage?.cost ?? null,
        generationId: payload.id || null } };
  } catch (error) {
    if (error.responseText !== undefined) {
      try { inspector.response = redact(JSON.parse(error.responseText), key); }
      catch { inspector.response = redact(error.responseText, key); }
    }
    error.inspector = inspector;
    if (key) error.message = error.message.replaceAll(key, '[REDACTED]');
    throw error;
  }
}

export async function synthesize({ key, text, model, voice, instructions, signal }) {
  const instructionsSupported = /^(openai|google|gemini|fish-audio|fish_audio|fish)\//i.test(model);
  const body = { model, input: text, voice, response_format: 'mp3',
    ...(instructions && instructionsSupported ? { instructions } : {}) };
  const startedAt = new Date().toISOString();
  const started = performance.now();
  let response;
  const inspector = { request: redact(body, key), responseMetadata: null };
  try {
    response = await fetch(`${baseUrl}/audio/speech`, { method: 'POST', headers: headers(key), body: JSON.stringify(body), signal });
    inspector.responseMetadata = { ...responseMetadata(response), model: response.headers.get('x-openrouter-model') || model,
      provider: response.headers.get('x-openrouter-provider'),
      omittedParameters: instructions && !instructionsSupported ? { instructions: 'Inactive: this provider ignores instructions' } : {} };
    const result = await streamResponse(response, started);
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('audio/') || !result.bytes.length) throw new Error('OpenRouter returned no audio');
    inspector.responseMetadata.audioBytes = result.bytes.length;
    return { bytes: result.bytes, inspector,
      metrics: { ttsStartedAt: startedAt, ttsFirstByteMs: result.firstByteMs, ttsMs: result.durationMs,
        ttsGenerationId: response.headers.get('x-generation-id') || null, audioBytes: result.bytes.length,
        ttsInstructionsStatus: instructions ? instructionsSupported ? 'sent' : 'inactive' : 'not-configured' } };
  } catch (error) {
    if (error.responseText !== undefined) {
      try { inspector.response = redact(JSON.parse(error.responseText), key); }
      catch { inspector.response = redact(error.responseText, key); }
    }
    error.inspector = inspector;
    if (key) error.message = error.message.replaceAll(key, '[REDACTED]');
    throw error;
  }
}
