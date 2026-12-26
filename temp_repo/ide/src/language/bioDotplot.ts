export interface DotplotPoint {
  x: number;
  y: number;
  matches: number;
  windowSize: number;
  strand: "forward" | "reverse";
}

export interface DotplotDiagonalMismatch {
  pos: number;
  baseX: string;
  baseY: string;
}

export interface GenomicDotplotResult {
  lenX: number;
  lenY: number;
  windowSize: number;
  threshold: number;
  forwardPoints: DotplotPoint[];
  reversePoints: DotplotPoint[];
  diagonalMismatches: DotplotDiagonalMismatch[];
  identityPercent: number;
  longestForwardRun: number;
}

export interface GenomicDotplotOptions {
  windowSize?: number;
  threshold?: number;
  includeReverseComplement?: boolean;
}

const COMP_MAP: Record<string, string> = {
  A: "T",
  T: "A",
  U: "A",
  C: "G",
  G: "C",
  N: "N",
  "-": "-",
};

export function reverseComplementSeq(seq: string): string {
  const upper = seq.toUpperCase();
  let out = "";
  for (let i = upper.length - 1; i >= 0; i--) {
    out += COMP_MAP[upper[i]] ?? "N";
  }
  return out;
}

export function computeGenomicDotplot(
  rawSeqX: string,
  rawSeqY: string,
  options: GenomicDotplotOptions = {},
): GenomicDotplotResult {
  const seqX = rawSeqX.trim().toUpperCase();
  const seqY = rawSeqY.trim().toUpperCase();
  const lenX = seqX.length;
  const lenY = seqY.length;

  const rawWin = Math.max(1, Math.min(21, Math.floor(options.windowSize ?? 3)));
  const windowSize = Math.min(rawWin, Math.max(1, Math.min(lenX, lenY)));
  const threshold = Math.max(
    1,
    Math.min(windowSize, Math.floor(options.threshold ?? windowSize)),
  );
  const includeRev = Boolean(options.includeReverseComplement);

  const forwardPoints: DotplotPoint[] = [];
  const reversePoints: DotplotPoint[] = [];
  const diagonalMismatches: DotplotDiagonalMismatch[] = [];

  if (lenX === 0 || lenY === 0) {
    return {
      lenX,
      lenY,
      windowSize,
      threshold,
      forwardPoints,
      reversePoints,
      diagonalMismatches,
      identityPercent: 0,
      longestForwardRun: 0,
    };
  }

  // Main diagonal base-by-base identity and mismatch positions
  const diagLen = Math.min(lenX, lenY);
  let exactDiagMatches = 0;
  let validDiagPositions = 0;
  let curRun = 0;
  let longestForwardRun = 0;

  for (let i = 0; i < diagLen; i++) {
    const bx = seqX[i];
    const by = seqY[i];
    if (bx !== "-" && by !== "-") {
      validDiagPositions++;
      if (bx === by) {
        exactDiagMatches++;
        curRun++;
        if (curRun > longestForwardRun) longestForwardRun = curRun;
      } else {
        curRun = 0;
        diagonalMismatches.push({ pos: i + 1, baseX: bx, baseY: by });
      }
    } else {
      curRun = 0;
      diagonalMismatches.push({ pos: i + 1, baseX: bx, baseY: by });
    }
  }

  const identityPercent =
    validDiagPositions > 0
      ? Number(((exactDiagMatches / validDiagPositions) * 100).toFixed(2))
      : 0;

  // Cap grid steps gracefully for very long sequences while preserving precision
  const maxDim = Math.max(lenX, lenY);
  const stride = maxDim > 300 ? Math.ceil(maxDim / 300) : 1;

  for (let x = 0; x <= lenX - windowSize; x += stride) {
    for (let y = 0; y <= lenY - windowSize; y += stride) {
      let matches = 0;
      for (let k = 0; k < windowSize; k++) {
        const bx = seqX[x + k];
        const by = seqY[y + k];
        if (bx === by && bx !== "-" && bx !== "N") {
          matches++;
        }
      }
      if (matches >= threshold) {
        forwardPoints.push({ x, y, matches, windowSize, strand: "forward" });
      }

      if (includeRev) {
        let revMatches = 0;
        for (let k = 0; k < windowSize; k++) {
          const bx = seqX[x + k];
          const byComp = COMP_MAP[seqY[y + windowSize - 1 - k]] ?? "N";
          if (bx === byComp && bx !== "-" && bx !== "N") {
            revMatches++;
          }
        }
        if (revMatches >= threshold) {
          reversePoints.push({
            x,
            y,
            matches: revMatches,
            windowSize,
            strand: "reverse",
          });
        }
      }
    }
  }

  return {
    lenX,
    lenY,
    windowSize,
    threshold,
    forwardPoints,
    reversePoints,
    diagonalMismatches,
    identityPercent,
    longestForwardRun,
  };
}
