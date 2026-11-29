export const list = (value) => Array.isArray(value) ? value : [];
export const variantId = (variant, index) => variant?.id || `legacy-${index}`;
export const latest = (entry) => list(entry?.variants).at(-1);
export const canonical = (entry) => {
  const variants = list(entry?.variants);
  if (entry?.canonicalVariantId) return variants.find((variant, index) => variantId(variant, index) === entry.canonicalVariantId) || null;
  return [...variants].reverse().find((variant) => variant.dialogue) || latest(entry);
};
export const mergeEntry = (session, update) => {
  if (!session || session.id !== update.sessionId || !session.entries[update.index]) return session;
  const entries = [...session.entries];
  entries[update.index] = update.entry;
  return { ...session, entries };
};
export const mergeMetrics = (session, update) => {
  if (!session || session.id !== update.sessionId || !session.entries[update.index]) return session;
  const entries = [...session.entries];
  const entry = { ...entries[update.index], variants: [...entries[update.index].variants] };
  const index = entry.variants.findIndex((variant, i) => variantId(variant, i) === update.variantId);
  if (index < 0) return session;
  const variant = { ...entry.variants[index], metrics: { ...entry.variants[index].metrics, ...update.metrics } };
  if (update.playback) variant.playbacks = [...list(variant.playbacks), update.playback];
  entry.variants[index] = variant;
  entries[update.index] = entry;
  return { ...session, entries };
};
export const alignedEntries = (left, right) => {
  const available = new Map();
  for (const entry of list(right?.entries)) {
    const key = JSON.stringify(entry.event);
    if (!available.has(key)) available.set(key, []);
    available.get(key).push(entry);
  }
  return list(left?.entries).flatMap((entry) => {
    const matching = available.get(JSON.stringify(entry.event))?.shift();
    return matching ? [[entry, matching]] : [];
  });
};
