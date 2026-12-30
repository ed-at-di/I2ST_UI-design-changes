import { EMOTIONS, EmotionScores, emptyEmotionScores } from '@/core/scenario/case-emotion';

export const OUTWARD_PETAL_SCALE = .9;

export function emotionPeak(scores: EmotionScores | null): number {
  return scores ? Math.max(...EMOTIONS.map(({ key }) => scores[key])) : 0;
}

// Display-only values; labels and editing retain the original strengths.
export function relativeEmotionShape(scores: EmotionScores | null): EmotionScores {
  const peak = emotionPeak(scores);
  if (!scores || peak === 0) return emptyEmotionScores();
  return Object.fromEntries(EMOTIONS.map(({ key }) => [key, scores[key] / peak * OUTWARD_PETAL_SCALE])) as EmotionScores;
}

export function fixedEmotionShape(scores: EmotionScores | null): EmotionScores {
  return Object.fromEntries(EMOTIONS.map(({ key }) => [key, (scores?.[key] ?? 0) * OUTWARD_PETAL_SCALE])) as EmotionScores;
}

export function emotionPoint(radius: number, index: number) {
  const angle = (index * 45 - 90) * Math.PI / 180;
  return { x: 140 + radius * Math.cos(angle), y: 140 + radius * Math.sin(angle) };
}

export function emotionPetal(score: number, index: number): string {
  const radius = score * 82;
  const tip = emotionPoint(radius, index);
  const left = emotionPoint(radius * .74, index - .37);
  const right = emotionPoint(radius * .74, index + .37);
  return `M 140 140 Q ${left.x} ${left.y} ${tip.x} ${tip.y} Q ${right.x} ${right.y} 140 140 Z`;
}
