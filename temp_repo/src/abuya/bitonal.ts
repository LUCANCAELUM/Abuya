export type ToneClass = "high" | "low" | "neutral" | "clash";
export type AtrClass = "+ATR" | "-ATR" | "neutral" | "clash";
export type MutabilityMode = "immutable_owned" | "mutable_shared" | "neutral";
export type EffectScope = "pure" | "effectful" | "neutral";
export type Phase1AtrClass = "Positive" | "Negative" | null;
export type Phase1TonePattern = "High" | "Low" | "Contour" | null;

export interface BiTonalProfile {
  name: string;
  nfcName: string;
  tone: ToneClass;
  atr: AtrClass;
  atrClass: Phase1AtrClass;
  toneMetadata: Phase1TonePattern;
  mutability: MutabilityMode;
  effect: EffectScope;
  markers: string[];
  linguisticNote: string;
}

/**
 * Phase 1 linguistic morphology inspector.
 *
 * Per ABUYA Phase 1 Specification (Section 2 & 3.4):
 * - Tone and ATR vowel harmony are genuine Dholuo linguistic metadata.
 * - Tone and ATR MUST NOT silently change mutability, ownership, or effect scopes.
 * - Ownership (^, &, &!) and effects (!{...}) must be explicitly marked in syntax.
 */
export function analyzeBiTonal(name: string): BiTonalProfile {
  const nfcName = name.normalize("NFC");
  const nfd = name.normalize("NFD");
  const hasHigh = /\u0301/.test(nfd);
  const hasLow = /\u0300/.test(nfd);
  const hasPlusAtr = /[\u0302\u0304]/.test(nfd);
  const hasMinusAtr = /[\u0308\u025B\u0254\u0269\u028B\u0190\u0186]/.test(nfd);

  const markers: string[] = [];
  if (hasHigh) markers.push("high-tone(\u0301)");
  if (hasLow) markers.push("low-tone(\u0300)");
  if (hasPlusAtr) markers.push("+ATR(close)");
  if (hasMinusAtr) markers.push("-ATR(open)");

  let tone: ToneClass = "neutral";
  let toneMetadata: Phase1TonePattern = null;
  if (hasHigh && hasLow) {
    tone = "clash";
    toneMetadata = "Contour";
  } else if (hasHigh) {
    tone = "high";
    toneMetadata = "High";
  } else if (hasLow) {
    tone = "low";
    toneMetadata = "Low";
  }

  let atr: AtrClass = "neutral";
  let atrClass: Phase1AtrClass = null;
  if (hasPlusAtr && hasMinusAtr) {
    atr = "clash";
  } else if (hasPlusAtr) {
    atr = "+ATR";
    atrClass = "Positive";
  } else if (hasMinusAtr) {
    atr = "-ATR";
    atrClass = "Negative";
  }

  return {
    name,
    nfcName,
    tone,
    atr,
    atrClass,
    toneMetadata,
    mutability: "neutral",
    effect: "neutral",
    markers,
    linguisticNote:
      "Linguistic metadata only: Phase 1 resolves ATR allomorphs identically and requires explicit ^, &, &! and !{...} markers for ownership and effects.",
  };
}
