import { generateDialogue, synthesize } from './providers.js';
import { clientTiming, historyFor, measurementFlagsFor, missingModifiers, policy, stripTags, unsupported, usage } from './index.js';

function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }

export async function generateEntry(session, index, options, signal, { getKey, modifierCatalog, saveSpeech, saveSession }) {
  if (signal.aborted) throw Object.assign(new Error('Request canceled'), { status: 499 });
  const entry = session.entries[index];
  if (!entry) fail('Event index not found', 404);
  const stage = options.stage || 'all';
  if (!['all', 'llm', 'tts'].includes(stage)) fail('stage must be all, llm, or tts');
  const modifierPolicy = policy(options.modifierPolicy || session.config.modifierPolicy || 'flag');
  const modifierUsage = usage(options.modifierUsage || session.config.modifierUsage || session.config.persona.modifierUsage || 'natural');
  const persona = session.config.persona;
  const key = await getKey();
  if (!key) fail('Set an OpenRouter API key first');
  const catalog = session.config.modifierCatalog || await modifierCatalog();
  const eventTriggeredAt = new Date().toISOString();
  const orchestrationStart = performance.now();
  if (options.clientDispatchAt !== undefined && (typeof options.clientDispatchAt !== 'string' || !Number.isFinite(Date.parse(options.clientDispatchAt))))
    fail('clientDispatchAt must be an ISO date string');
  const initialTiming = options.clientTiming === undefined ? undefined : clientTiming(options.clientTiming);
  const firstNewVariant = entry.variants.length;
  async function speechToFile(variant) {
    const generated = await synthesize({ key, text: variant.ttsInput, model: persona.ttsModel, voice: persona.voice, instructions: persona.ttsInstructions, signal });
    variant.audioUrl = await saveSpeech({ bytes: generated.bytes, sessionId: session.id, index });
    variant.metrics = { ...variant.metrics, ...generated.metrics };
    variant.requestInspector = { ...(variant.requestInspector || {}), tts: generated.inspector,
      transformations: variant.requestInspector?.transformations || [] };
  }
  if (stage === 'tts') {
    const source = [...entry.variants].reverse().find(v => v.dialogue);
    if (!source) fail('Generate dialogue before retrying TTS');
    const sourceUnsupported = unsupported(source.dialogue, catalog);
    if (modifierPolicy === 'regenerate' && sourceUnsupported.length) fail('Retry LLM to regenerate unsupported cues before TTS');
    const ttsInput = modifierPolicy === 'strip' ? stripTags(source.dialogue, sourceUnsupported) : source.dialogue;
    const transformations = modifierPolicy === 'strip' && sourceUnsupported.length
      ? [{ type: 'strip-unsupported-tags', tags: sourceUnsupported,
        before: source.dialogue.replaceAll(key, '[REDACTED]'), after: ttsInput.replaceAll(key, '[REDACTED]') }] : [];
    const { llmStartedAt, llmFirstTokenMs, llmFirstResponseByteMs, llmMs, promptTokens,
      completionTokens, cost, generationId } = source.metrics || {};
    const variant = { ...source, metrics: { llmStartedAt, llmFirstTokenMs, llmFirstResponseByteMs, llmMs,
      promptTokens, completionTokens, cost, generationId, eventTriggeredAt, measurementFlags: [],
      ...(initialTiming ? { clientTiming: initialTiming } : {}) },
      audioUrl: null, playbacks: [], error: null, createdAt: eventTriggeredAt, clientDispatchAt: options.clientDispatchAt || null,
      requestInspector: { ...(source.requestInspector?.llm ? { llm: source.requestInspector.llm } : {}), transformations }, modifierCatalog: catalog,
      unsupportedTags: sourceUnsupported, ttsInput,
      modifierWarnings: sourceUnsupported.length ? [`Unrecognized cues passed through: ${sourceUnsupported.join(', ')}`] : [] };
    entry.variants.push(variant);
    if (!ttsInput) {
      variant.error = { stage: 'modifiers', message: 'No spoken dialogue after removing unrecognized cues' };
      entry.status = 'error';
    } else {
      try { await speechToFile(variant); entry.status = 'complete'; }
      catch (error) {
        if (error.inspector) variant.requestInspector = { ...variant.requestInspector, tts: error.inspector };
        variant.error = { stage: error.name === 'AbortError' ? 'canceled' : 'tts', message: error.message };
        entry.status = error.name === 'AbortError' ? 'canceled' : 'error';
      }
    }
  } else {
    let avoidTags = [];
    for (let attempt = 0; attempt < (modifierPolicy === 'regenerate' ? 3 : 1); attempt++) {
      const variant = { dialogue: '', ttsInput: '', unsupportedTags: [], missingModifiers: [], modifierWarnings: [],
        audioUrl: null, metrics: { eventTriggeredAt, measurementFlags: [], ...(initialTiming ? { clientTiming: initialTiming } : {}) }, error: null,
        model: persona.model, provider: null, voice: persona.voice, modifierCatalog: catalog,
        clientDispatchAt: options.clientDispatchAt || null, createdAt: new Date().toISOString() };
      entry.variants.push(variant);
      try {
        const selectedModifiers = catalog.filter(item => (!item.status || item.status === 'byteplus-documented' || item.openRouterStatus === 'verified') &&
          (persona.modifiers || []).some(selected => selected.toLowerCase() === item.tag.toLowerCase()));
        const documented = new Set(selectedModifiers.map(item => item.tag.toLowerCase()));
        const experimentalModifiers = (persona.modifiers || []).filter(tag => !documented.has(tag.toLowerCase()));
        const generated = await generateDialogue({ key, persona, event: entry.event, scenario: session.config.scenario,
          history: historyFor(session, index), signal, avoidTags, selectedModifiers, experimentalModifiers, modifierUsage });
        variant.dialogue = generated.dialogue;
        variant.model = generated.model;
        variant.provider = generated.provider;
        variant.requestInspector = { llm: generated.inspector, transformations: [] };
        variant.metrics = { ...variant.metrics, ...generated.metrics };
        variant.unsupportedTags = unsupported(variant.dialogue, catalog);
        if (variant.unsupportedTags.length && modifierPolicy === 'regenerate') {
          variant.error = { stage: 'modifiers', message: `Unrecognized cues: ${variant.unsupportedTags.join(', ')}` };
          avoidTags = [...new Set([...avoidTags, ...variant.unsupportedTags])];
          entry.status = 'error';
          continue;
        }
        if (variant.unsupportedTags.length && modifierPolicy === 'flag')
          variant.modifierWarnings.push(`Unrecognized cues passed through: ${variant.unsupportedTags.join(', ')}`);
        variant.missingModifiers = missingModifiers(variant.dialogue, selectedModifiers, modifierUsage);
        if (variant.missingModifiers.length)
          variant.modifierWarnings.push('Required: at least one selected modifier was not used');
        variant.ttsInput = modifierPolicy === 'strip' ? stripTags(variant.dialogue, variant.unsupportedTags) : variant.dialogue;
        if (modifierPolicy === 'strip' && variant.unsupportedTags.length) variant.requestInspector.transformations.push({
          type: 'strip-unsupported-tags', tags: variant.unsupportedTags,
          before: variant.dialogue.replaceAll(key, '[REDACTED]'), after: variant.ttsInput.replaceAll(key, '[REDACTED]') });
        if (!variant.ttsInput) throw new Error('No spoken dialogue after removing unrecognized cues');
        if (stage === 'all') await speechToFile(variant);
        entry.status = stage === 'all' ? 'complete' : 'dialogue';
        break;
      } catch (error) {
        if (error.inspector) variant.requestInspector = { ...variant.requestInspector,
          [variant.dialogue && stage === 'all' ? 'tts' : 'llm']: error.inspector,
          transformations: variant.requestInspector?.transformations || [] };
        variant.error = { stage: error.name === 'AbortError' ? 'canceled' : variant.dialogue && stage === 'all' ? 'tts' : 'llm', message: error.message };
        entry.status = error.name === 'AbortError' ? 'canceled' : 'error';
        break;
      }
    }
  }
  const latest = entry.variants.at(-1);
  if (latest) {
    const backendTotalMs = Math.round(performance.now() - orchestrationStart);
    const providerMs = entry.variants.slice(firstNewVariant).reduce((total, variant) =>
      total + (stage === 'tts' ? 0 : variant.metrics.llmMs || 0) + (variant.metrics.ttsMs || 0), 0);
    latest.metrics = { ...latest.metrics, backendTotalMs,
      orchestrationOverheadMs: Math.max(0, backendTotalMs - providerMs),
      measurementFlags: measurementFlagsFor(latest.metrics.clientTiming, latest.metrics) };
  }
  await saveSession(session);
  return session;
}
