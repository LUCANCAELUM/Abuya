export type ToneClass = "high" | "low" | "neutral" | "clash";
export type AtrClass = "+ATR" | "-ATR" | "neutral" | "clash";
export type MutabilityMode = "immutable_owned" | "mutable_shared" | "neutral";
export type EffectScope = "pure" | "effectful" | "neutral";

export interface BiTonalProfile {
  name: string;
  tone: ToneClass;
  atr: AtrClass;
  mutability: MutabilityMode;
  effect: EffectScope;
  markers: string[];
}

export function analyzeBiTonal(name: string): BiTonalProfile {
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
  if (hasHigh && hasLow) tone = "clash";
  else if (hasHigh) tone = "high";
  else if (hasLow) tone = "low";

  let atr: AtrClass = "neutral";
  if (hasPlusAtr && hasMinusAtr) atr = "clash";
  else if (hasPlusAtr) atr = "+ATR";
  else if (hasMinusAtr) atr = "-ATR";

  let mutability: MutabilityMode = "neutral";
  if (tone === "high" || atr === "+ATR") {
    mutability = "immutable_owned";
  } else if (tone === "low" || atr === "-ATR") {
    mutability = "mutable_shared";
  }

  let effect: EffectScope = "neutral";
  if (tone === "high" || atr === "+ATR") {
    effect = "pure";
  }
  if (tone === "low" || atr === "-ATR") {
    effect = "effectful";
  }

  return {
    name,
    tone,
    atr,
    mutability,
    effect,
    markers,
  };
}
