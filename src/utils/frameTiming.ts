export const targetFps = 120;
export const budgetMs = 1000 / targetFps;
export const longFrameMs = 1.5 * budgetMs;

export function distribution(values: number[]) {
  if (!values.length) return null;
  const ordered = values.sort((a, b) => a - b);
  const percentile = (p: number) => ordered[Math.ceil(p * ordered.length) - 1];
  return {
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    max: percentile(1),
  };
}
