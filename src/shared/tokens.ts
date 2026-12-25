/**
 * Roughly how many tokens an LLM will count. Every model counts differently, so this only gives the
 * size: about four characters to a token in English, and nearer one in scripts such as Chinese.
 */
export function estimateTokens(text: string): number {
  const dense = text.match(/[\u0900-\u0dff\u0e00-\u0eff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0;
  const tokens = dense + (text.length - dense) / 4;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, tokens))) - 1);
  return Math.round(tokens / step) * step;
}
