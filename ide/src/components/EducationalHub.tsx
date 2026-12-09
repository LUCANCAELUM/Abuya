import React, { useState } from "react";
import {
  BookOpen,
  Code2,
  Compass,
  FileCode2,
  GraduationCap,
  Layers,
  Palette,
  Play,
  Sparkles,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import { Puonjruok } from "./Puonjruok";

export type EducationalHubTab = "puonjruok" | "examples" | "lolwe_theme" | "quickstart";

interface EducationalHubProps {
  open?: boolean;
  onClose?: () => void;
  onOpenFile?: (path: string) => void;
  onInsertCode?: (snippet: string) => void;
  initialTab?: EducationalHubTab;
}

const CURATED_EXAMPLES = [
  {
    title: "100% Pure Dholuo Architecture",
    path: "examples/abuya_independent.aby",
    dholuoCategory: "Chenro Maduong'",
    description: "Full self-contained program utilizing 'tich', 'nyiso', '!{ler, lok, nyis}', and region memory handling.",
    snippet: `// examples/abuya_independent.aby
tich dupl_ler(n: Namba64) -> Namba64 !{ler} {
    dwoko n * 2;
}

tich __main__() -> Namba64 !{ler, lok, nyis} {
    chwech x: Namba64 = dupl_ler(21);
    nyiso x moloyo 10 {
        x = x + 5;
    } to {
        x = x + 1;
    }
    nyis "Duoko mar Abuya:", x;
    dwoko x;
}`,
  },
  {
    title: "Bioinformatics & Genomic Phylogenetics",
    path: "examples/yath_nech.aby",
    dholuoCategory: "Yath & Nonro",
    description: "FASTA sequence extraction, GC content calculation, reverse-complement, and Neighbor-Joining phylogenetic tree.",
    snippet: `// examples/yath_nech.aby
tich __main__() -> Namba64 !{ler, lok, nyis, yath} {
    chwech fasta: Wach = ">kidi1\\nATGCATGC";
    chwech seq: Wach = yath_som_fasta(fasta);
    chwech gc: Ratong64 = yath_gc(seq);
    nyis "GC Content:", gc;
    dwoko 0;
}`,
  },
  {
    title: "UI/UX Design Tokens & Accessibility",
    path: "examples/neno_ui_ux.aby",
    dholuoCategory: "Neno & Rangi",
    description: "Design tokens with WCAG 2.1 AA/AAA automated contrast calculation and responsive typography scaling.",
    snippet: `// examples/neno_ui_ux.aby
tich __main__() -> Namba64 !{ler, lok, nyis, neno} {
    ui_rangi_kit("#090E17", "#E0E7FF", "#38BDF8");
    chwech ratio: Ratong64 = ui_contrast("#38BDF8", "#090E17");
    nyis "WCAG Contrast Ratio:", ratio;
    dwoko 0;
}`,
  },
];

const LOLWE_PALETTE_TOKENS = [
  {
    token: "keyword.dholuo.function",
    keyword: "tich, dok, dwoko",
    english: "Functions & Returns",
    colorHex: "#F43F5E",
    bgClass: "bg-[#F43F5E]",
    textClass: "text-[#F43F5E]",
    desc: "Sunset Coral — represents active computation and life breath in Dholuo culture.",
  },
  {
    token: "keyword.dholuo.yield",
    keyword: "miyo, chiw, chiw_achiel",
    english: "Yield & Coroutine Streaming",
    colorHex: "#F59E0B",
    bgClass: "bg-[#F59E0B]",
    textClass: "text-[#F59E0B]",
    desc: "Radiant Sunset Gold — streams continuous energy like dusk over Lake Victoria.",
  },
  {
    token: "keyword.dholuo.control",
    keyword: "ka, to, to_ka, nyis, pimo",
    english: "Branching & Control Flow",
    colorHex: "#C084FC",
    bgClass: "bg-[#C084FC]",
    textClass: "text-[#C084FC]",
    desc: "Twilight Amethyst — navigation through conditions and decisions.",
  },
  {
    token: "keyword.dholuo.binding",
    keyword: "ket, chik, chwech",
    english: "Variable & Constant Binding",
    colorHex: "#2DD4BF",
    bgClass: "bg-[#2DD4BF]",
    textClass: "text-[#2DD4BF]",
    desc: "Lake Turquoise — represents freshwater stability and persistent memory.",
  },
  {
    token: "keyword.dholuo.structure",
    keyword: "kido, kido_kit, chik_tich, tem",
    english: "Data Structs & Protection",
    colorHex: "#38BDF8",
    bgClass: "bg-[#38BDF8]",
    textClass: "text-[#38BDF8]",
    desc: "Luminous Sky Blue — structural integrity and overarching type safety.",
  },
];

export const EducationalHub: React.FC<EducationalHubProps> = ({
  open = true,
  onClose,
  onOpenFile,
  onInsertCode,
  initialTab = "puonjruok",
}) => {
  const [activeTab, setActiveTab] = useState<EducationalHubTab>(initialTab);

  if (!open) return null;

  return (
    <div
      data-testid="educational-hub-container"
      className="flex h-full w-full flex-col overflow-hidden bg-[#090E17] text-slate-200"
    >
      {/* Educational Hub Navigation Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-[#1E293B] bg-[#0A0E18] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#38BDF8] to-[#2DD4BF] text-slate-950 shadow-sm">
            <GraduationCap size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm tracking-tight text-white">Kar Puonjruok</span>
              <span className="text-xs text-slate-400 font-mono">/ Educational Hub</span>
            </div>
            <p className="text-[10px] text-slate-400">
              Interactive learning center, Dholuo syntax documentation, example programs &amp; Lolwe theme guide
            </p>
          </div>
        </div>

        {/* Tab buttons */}
        <div className="flex items-center gap-1">
          <div className="flex rounded-lg border border-[#1E293B] bg-[#070A10] p-0.5 text-xs">
            <button
              type="button"
              data-testid="hub-tab-puonjruok"
              onClick={() => setActiveTab("puonjruok")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                activeTab === "puonjruok"
                  ? "bg-[#1E293B] text-[#38BDF8] shadow-sm font-semibold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <BookOpen size={13} />
              <span>Puonjruok (Docs &amp; Grammar)</span>
            </button>

            <button
              type="button"
              data-testid="hub-tab-examples"
              onClick={() => setActiveTab("examples")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                activeTab === "examples"
                  ? "bg-[#1E293B] text-[#2DD4BF] shadow-sm font-semibold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Code2 size={13} />
              <span>Ranyisi (Examples)</span>
            </button>

            <button
              type="button"
              data-testid="hub-tab-lolwe"
              onClick={() => setActiveTab("lolwe_theme")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                activeTab === "lolwe_theme"
                  ? "bg-[#1E293B] text-[#F43F5E] shadow-sm font-semibold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Palette size={13} />
              <span>Lolwe-Dusk Theme</span>
            </button>

            <button
              type="button"
              data-testid="hub-tab-quickstart"
              onClick={() => setActiveTab("quickstart")}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                activeTab === "quickstart"
                  ? "bg-[#1E293B] text-amber-300 shadow-sm font-semibold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Compass size={13} />
              <span>Chakruok (Quickstart)</span>
            </button>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close Educational Hub"
              className="ml-2 rounded-lg p-1.5 text-slate-400 hover:bg-[#1E293B] hover:text-white"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Tab Contents */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {activeTab === "puonjruok" && (
          <Puonjruok onInsertCode={onInsertCode} onOpenFile={onOpenFile} />
        )}

        {activeTab === "examples" && (
          <div className="h-full overflow-y-auto p-6 bg-[#090E17]">
            <div className="max-w-4xl mx-auto space-y-6">
              <div>
                <h2 className="text-xl font-bold text-white">Ranyisi mag Chenro (Example Programs)</h2>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                  Browse complete, runnable Abuya programs written in pure Dholuo syntax. Each example demonstrates
                  the integration of compiler features, capability annotations, and domain modules.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {CURATED_EXAMPLES.map((ex, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[#1E293B] bg-[#0E1524] p-4 space-y-3 shadow-lg"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileCode2 size={16} className="text-[#38BDF8]" />
                        <h3 className="font-bold text-sm text-white">{ex.title}</h3>
                        <span className="rounded bg-[#1E293B] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                          {ex.path}
                        </span>
                        <span className="rounded bg-[#2DD4BF]/20 border border-[#2DD4BF]/40 px-2 py-0.5 text-[10px] font-semibold text-[#2DD4BF]">
                          {ex.dholuoCategory}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {onInsertCode && (
                          <button
                            type="button"
                            onClick={() => onInsertCode(ex.snippet)}
                            className="flex items-center gap-1 rounded bg-[#2DD4BF]/20 border border-[#2DD4BF]/50 px-2.5 py-1 text-xs font-semibold text-[#2DD4BF] hover:bg-[#2DD4BF]/30 transition"
                          >
                            <Zap size={11} />
                            <span>Insert in Editor</span>
                          </button>
                        )}
                        {onOpenFile && (
                          <button
                            type="button"
                            onClick={() => onOpenFile(ex.path)}
                            className="flex items-center gap-1 rounded bg-[#38BDF8] px-2.5 py-1 text-xs font-bold text-[#090E17] hover:bg-sky-300 transition"
                          >
                            <Play size={11} />
                            <span>Open &amp; Run File</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-slate-300">{ex.description}</p>

                    <pre className="rounded-lg border border-[#1E293B]/70 bg-[#070A11] p-3 font-mono text-xs text-sky-200 overflow-x-auto whitespace-pre-wrap">
                      {ex.snippet}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === "lolwe_theme" && (
          <div className="h-full overflow-y-auto p-6 bg-[#090E17]">
            <div className="max-w-4xl mx-auto space-y-6">
              <div className="flex items-center justify-between border-b border-[#1E293B] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-bold text-white">Nam Lolwe-Dusk Theme Architecture</h2>
                    <span className="rounded-full bg-[#F43F5E]/20 border border-[#F43F5E]/40 px-2 py-0.5 text-xs font-semibold text-[#F43F5E]">
                      abuya-lolwe-dusk
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Specifically designed to celebrate and visually distinguish Dholuo keywords using colors inspired by
                    dusk over Nam Lolwe (Lake Victoria).
                  </p>
                </div>
              </div>

              {/* Color Swatch & Syntax Token Grid */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Dholuo Syntax Color Token Map
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {LOLWE_PALETTE_TOKENS.map((token, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#1E293B] bg-[#0E1524] p-4 space-y-2 flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className={`font-mono text-sm font-bold ${token.textClass}`}>
                            {token.keyword}
                          </span>
                          <span
                            className="h-4 w-4 rounded-full border border-white/20"
                            style={{ backgroundColor: token.colorHex }}
                          />
                        </div>
                        <div className="mt-1 text-xs font-semibold text-white">{token.english}</div>
                        <div className="font-mono text-[10px] text-slate-400">{token.token} · {token.colorHex}</div>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">{token.desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Sample Code Under Lolwe-Dusk */}
              <div className="rounded-xl border border-[#1E293B] bg-[#070A11] p-5 space-y-3 font-mono text-xs">
                <div className="flex items-center justify-between text-slate-400 text-[11px]">
                  <span>Visual Preview: Lolwe-Dusk Token Palette</span>
                  <span className="text-[#38BDF8]">Nam Lolwe Abyss (#090E17)</span>
                </div>
                <div className="space-y-1 text-slate-200">
                  <div>
                    <span className="text-[#F43F5E] font-bold">tich</span>{" "}
                    <span className="text-sky-300 font-bold">dupl_ler</span>
                    (n: <span className="text-amber-400 font-bold">Namba64</span>) -&gt;{" "}
                    <span className="text-amber-400 font-bold">Namba64</span>{" "}
                    <span className="text-sky-400 font-bold">!&#123;ler&#125;</span> &#123;
                  </div>
                  <div className="pl-4">
                    <span className="text-[#F43F5E] font-bold">dwoko</span> n * 2;
                  </div>
                  <div>&#125;</div>
                  <br />
                  <div>
                    <span className="text-[#F59E0B] font-bold">miyo</span>{" "}
                    <span className="text-sky-300 font-bold">riw_stream</span>() -&gt;{" "}
                    <span className="text-amber-400 font-bold">Namba64</span> &#123;
                  </div>
                  <div className="pl-4">
                    <span className="text-[#2DD4BF] font-bold">ket</span> i:{" "}
                    <span className="text-amber-400 font-bold">Namba64</span> = 0;
                  </div>
                  <div className="pl-4">
                    <span className="text-[#C084FC] font-bold">kinde</span> i &lt; 10 &#123;
                  </div>
                  <div className="pl-8">
                    <span className="text-[#F59E0B] font-bold">miyo</span> i;
                  </div>
                  <div className="pl-8">i = i + 1;</div>
                  <div className="pl-4">&#125;</div>
                  <div>&#125;</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === "quickstart" && (
          <div className="h-full overflow-y-auto p-6 bg-[#090E17]">
            <div className="max-w-4xl mx-auto space-y-6">
              <div>
                <h2 className="text-xl font-bold text-white">Chakruok mar Abuya (Interactive Quickstart)</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Step-by-step introduction to writing African-language programs in Dholuo on the Abuya compiler.
                </p>
              </div>

              <div className="space-y-4">
                {[
                  {
                    step: 1,
                    title: "Kwongo: Tich Kwongo (Your First Function)",
                    desc: "In Abuya, every entry point is '__main__', declared with 'tich'. Print output using 'nyis' and return status with 'dwoko' or 'dok'.",
                    code: `tich __main__() -> Namba64 !{ler, nyis} {
    nyis "Ber, piny! Asedonjo e chenro mar Abuya.";
    dwoko 0;
}`,
                  },
                  {
                    step: 2,
                    title: "Kendo: Mwandu & Ket (Variable Bindings & Types)",
                    desc: "Use 'ket' for mutable variables and 'chik' for immutable constants. Primitive types include Namba64, Ratong64, Wach, and AdierMiriambo.",
                    code: `chik TARO: Wach = "Lolwe";
ket kwano: Namba64 = 10;
kwano = kwano + 5;
nyis TARO, kwano;`,
                  },
                  {
                    step: 3,
                    title: "Mar Adek: Thuolo mag Timo (Effect System)",
                    desc: "Abuya enforces strict effect capabilities in !{...}. Functions can only perform actions permitted by their effect signature (e.g. !{ler} for pure, !{nyis} for print, !{yath} for genomics).",
                    code: `tich medo(a: Namba64, b: Namba64) -> Namba64 !{ler} {
    dwoko a + b; // Mathematically pure, no external side effects
}`,
                  },
                  {
                    step: 4,
                    title: "Mar Ang'wen: Kido Structs & Pimo (Pattern Matching)",
                    desc: "Define custom types with 'kido', and deconstruct algebraic sum types like Duoko<T, E> using 'pimo ... kaka_ni'.",
                    code: `kido Jatich {
    nying: Wach,
    higni: Namba64,
}

tich pimo_duoko(d: Duoko<Namba64, Wach>) -> Wach !{ler} {
    pimo d {
        kaka_ni Yie(val) => "Osekalo!",
        kaka_ni Ketho(err) => "Ketho: " + err,
        to => "Ok ong'ere"
    }
}`,
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="rounded-xl border border-[#1E293B] bg-[#0E1524] p-4 space-y-2 shadow-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#38BDF8] text-xs font-bold text-[#090E17]">
                        {item.step}
                      </span>
                      <h3 className="font-bold text-sm text-white">{item.title}</h3>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{item.desc}</p>
                    <pre className="rounded-lg bg-[#070A11] p-3 font-mono text-xs text-amber-200 overflow-x-auto whitespace-pre-wrap">
                      {item.code}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
