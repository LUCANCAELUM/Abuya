import React, { useState, useEffect, useMemo } from "react";
import {
  GraduationCap,
  BookOpen,
  Play,
  FileCode2,
  CheckCircle2,
  Circle,
  Sparkles,
  ChevronRight,
  ChevronDown,
  Search,
  Smartphone,
  Globe,
  Database,
  Brain,
  Layers,
  Award,
  RotateCcw,
} from "lucide-react";

export interface TutorialLesson {
  id: string;
  category: "chakruok" | "kido" | "kinde" | "teko";
  categoryLabel: string;
  dholuoConcept: string;
  title: string;
  summary: string;
  explanation: string;
  syntaxPattern: string;
  codeSnippet: string;
  quiz: {
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  };
}

export const TUTORIAL_LESSONS: TutorialLesson[] = [
  {
    id: "nyis_tich",
    category: "chakruok",
    categoryLabel: "Chakruok (Basics)",
    dholuoConcept: "tich & nyis",
    title: "1. Tich gi Nyiso (Functions & Output)",
    summary: "Los tich (function) kendo nyis weche e wang kwan (output).",
    explanation:
      "E dhok mar Abuya, 'tich' e wach mitiyogo kolos function duto. Keyword mar 'nyis' e ma golo weche e wang kwan (standard output). Function duto nyalo bedo gi effect annotation kaka '!{ler}' (pure) kata '!{nyis}' ka en gi weche ma ogolo oko.",
    syntaxPattern: `tich nying_tich(kido: Namba64) -> Namba64 !{ler, nyis} {
    nyis "Weche:", kido;
    dok kido * 2;
}`,
    codeSnippet: `// Puonjruok 1: Tich gi Nyis
tich __main__() -> Namba64 !{ler, nyis} {
    nyis "Ber, Joma Abuya! Tich ochako maber.";
    ket duoko: Namba64 = 42;
    nyis "Namba maber mar Abuya:", duoko;
    dok duoko;
}
`,
    quiz: {
      question: "Ang'o mitiyogo e lando weche e wang kwan (output) e Abuya?",
      options: ["print", "nyis", "echo", "wach"],
      correctIndex: 1,
      explanation: "'nyis' e wach mowinjore mar Dholuo mitiyogo e golo weche e console e Abuya.",
    },
  },
  {
    id: "chwech_ket",
    category: "chakruok",
    categoryLabel: "Chakruok (Basics)",
    dholuoConcept: "chwech, ket & chik",
    title: "2. Chwech, Ket & Chik (Variables & Ownership)",
    summary: "Mwandu mag kwan: 'chik' (constant), 'ket' (mutable), gi 'chwech' (owned).",
    explanation:
      "'chik' keto gi ma ok lokre ngang' (constant). 'ket' keto gi ma nyalo lokre mochele (mutable variable). 'chwech ^mwandu' keto kwan ma en gi wuon-gi kende (exclusive ownership transfer), ma ok keth memory kata kawo GC.",
    syntaxPattern: `chik PI: Ratong64 = 3.14159;
ket namba: Namba64 = 10;
namba = namba + 5;
chwech ^mwandu: Wach = ^input;`,
    codeSnippet: `// Puonjruok 2: Chwech, Ket & Chik
tich __main__() -> Namba64 !{ler, nyis} {
    chik DUONG = 100;
    ket kwan: Namba64 = 5;
    kwan = kwan + 15;
    
    chwech ^wach_lilo: Wach = "Mwandu mar luo";
    nyis "Kwan mogik:", kwan, "Wach:", ^wach_lilo;
    dok kwan;
}
`,
    quiz: {
      question: "Wach mane mitiyogo ka idwaro keto variable ma nyalo lokre (mutable)?",
      options: ["let", "chik", "ket", "var"],
      correctIndex: 2,
      explanation: "'ket' e keyword mar Abuya mitiyogo keto mutable variable.",
    },
  },
  {
    id: "kit_namba",
    category: "kido",
    categoryLabel: "Kido (Data Types)",
    dholuoConcept: "Namba64, Ratong64, Wach, AdierMiriambo",
    title: "3. Kit Namba gi Weche (Authentic Types)",
    summary: "Kit types duto e Abuya tiyo gi Dholuo molony, ok gi dhok ma woko.",
    explanation:
      "Abuya ok oyie kido mag English kaka 'I64', 'String', kata 'Bool'. Iriyogo gi: 'Namba64' (64-bit integer), 'Ratong64' (floating-point), 'Wach' (UTF-8 string), 'AdierMiriambo' (boolean), kendo 'Onge' (unit/void).",
    syntaxPattern: `ket a: Namba64 = 100;
ket b: Ratong64 = 2.718;
ket c: Wach = "Dholuo molony";
ket d: AdierMiriambo = adiera; // kata miriambo`,
    codeSnippet: `// Puonjruok 3: Kit Namba gi Weche
tich __main__() -> Namba64 !{ler, nyis} {
    ket k: Namba64 = 50;
    ket r: Ratong64 = 9.81;
    ket w: Wach = "Kido mar Abuya";
    ket adier_be: AdierMiriambo = adiera;
    
    nyis "Wach:", w, "Namba:", k, "Ratong:", r, "Adier:", adier_be;
    dok k;
}
`,
    quiz: {
      question: "En kido mane mar Abuya mitiyogo kuom boolean (true/false)?",
      options: ["Bool", "AdierMiriambo", "YieKetho", "Adiera"],
      correctIndex: 1,
      explanation: "'AdierMiriambo' e kido mar canonical boolean e Abuya.",
    },
  },
  {
    id: "duoko_yiero",
    category: "kido",
    categoryLabel: "Kido (Data Types)",
    dholuoConcept: "Duoko & Yiero",
    title: "4. Duoko gi Yiero (Algebraic Results & Options)",
    summary: "Duoko<T, E> = Yie(T) | Ketho(E), Yiero<T> = Nitie(T) | Onge.",
    explanation:
      "Abuya ok nigi 'null' kata exceptions ma hinyo golo ketho ma sigan. Kar mano, itiyo gi 'Duoko' (Result) ma nigi 'Yie(v)' ka otuo maber, kata 'Ketho(err)' ka ketho nitie. Kendo itiyo gi 'Yiero' (Option) ma nigi 'Nitie(v)' kata 'Onge'.",
    syntaxPattern: `tich pogo(a: Namba64, b: Namba64) -> Duoko !{ler} {
    ka b == 0 { dok Ketho("Ok nyal pog gi zero"); }
    to { dok Yie(a / b); }
}`,
    codeSnippet: `// Puonjruok 4: Duoko gi Yiero
tich pogo_namba(a: Namba64, b: Namba64) -> Duoko !{ler, nyis} {
    ka b == 0 {
        dok Ketho("Ok nyal pog gi zero!");
    } to {
        dok Yie(a / b);
    }
}

tich __main__() -> Namba64 !{ler, nyis} {
    ket d1: Duoko = pogo_namba(100, 5);
    ket d2: Duoko = pogo_namba(100, 0);
    
    nyiso d1 {
        Yie(v) => nyis "Maber:", v,
        Ketho(e) => nyis "Ketho:", e,
    }
    nyiso d2 {
        Yie(v) => nyis "Maber:", v,
        Ketho(e) => nyis "Ketho:", e,
    }
    dok 0;
}
`,
    quiz: {
      question: "Constructor mane mar Duoko manyiso ni tich odhi maber (success)?",
      options: ["Ok", "Yie", "Nitie", "Adiera"],
      correctIndex: 1,
      explanation: "'Yie(value)' e constructor mar Duoko<T, E> e dholuo.",
    },
  },
  {
    id: "nyiso_branches",
    category: "kinde",
    categoryLabel: "Kinde (Control Flow)",
    dholuoConcept: "nyiso, to_ka & to",
    title: "5. Nyiso gi To_ka (Branching & Matching)",
    summary: "Pimo weche gi nyiso, to_ka, to kendo matching arms.",
    explanation:
      "Kar 'if / else if / else', Abuya tiyo gi 'ka ... to_ka ... to'. Kendo 'nyiso' bende tiyo kaka pattern match expression ma pimo variants mag ADT duto maonge ma owito.",
    syntaxPattern: `ka n moloyo 100 {
    nyis "Madwang";
} to_ka n moloyo 50 {
    nyis "Diere";
} to {
    nyis "Matin";
}`,
    codeSnippet: `// Puonjruok 5: Nyiso gi To_ka
tich __main__() -> Namba64 !{ler, nyis} {
    ket kar_kwan: Namba64 = 75;
    
    ka kar_kwan moloyo 100 {
        nyis "Oloyo 100";
    } to_ka kar_kwan moloyo 50 {
        nyis "Oloyo 50: diere makare";
    } to {
        nyis "Otin moloyo 50";
    }
    dok kar_kwan;
}
`,
    quiz: {
      question: "Wach mane mitiyogo ka idwaro 'else if' e Abuya?",
      options: ["elif", "else if", "to_ka", "kendo_ka"],
      correctIndex: 2,
      explanation: "'to_ka' e authentic Dholuo compound keyword mar 'else if' e Abuya.",
    },
  },
  {
    id: "kinde_kuom",
    category: "kinde",
    categoryLabel: "Kinde (Control Flow)",
    dholuoConcept: "kinde & kuom",
    title: "6. Kinde gi Kuom (Loops & Collections)",
    summary: "Kinde (while loop) gi Kuom (for-in loop e Chan).",
    explanation:
      "'kinde <cond> { ... }' en while loop ma dhi nyime ka condition pod en adiera. 'kuom x e chan { ... }' en collection loop ma timo namba moro amora e 'Chan' (array/list).",
    syntaxPattern: `ket i: Namba64 = 0;
kinde i < 5 {
    nyis "Loop:", i;
    i = i + 1;
}
kuom x e [10, 20, 30] {
    nyis "Chan item:", x;
}`,
    codeSnippet: `// Puonjruok 6: Kinde gi Kuom
tich __main__() -> Namba64 !{ler, nyis, lok} {
    ket chan: Chan = [1, 2, 3, 4, 5];
    nyis "Kwan mar chan:", kwan(chan);
    
    kuom n e chan {
        nyis "Namba:", n;
    }
    
    ket sum: Namba64 = 0;
    ket i: Namba64 = 1;
    kinde i <= 5 {
        sum = sum + i;
        i = i + 1;
    }
    nyis "Riw kwan 1 nyaka 5:", sum;
    dok sum;
}
`,
    quiz: {
      question: "Wach mane mitiyogo e for-each loop e iye collection (Chan)?",
      options: ["for", "kinde", "kuom", "luwo"],
      correctIndex: 2,
      explanation: "'kuom x e <collection>' e loop construct e Abuya.",
    },
  },
  {
    id: "miyo_aora",
    category: "kinde",
    categoryLabel: "Kinde (Control Flow)",
    dholuoConcept: "miyo & chiw_achiel",
    title: "7. Miyo gi Aora (Coroutines & Stream)",
    summary: "Coroutines ma chiwo weche mos mos (backpressure streaming).",
    explanation:
      "'miyo' e keyword mar coroutine ma dwoko 'Aora<T>' (Stream). Itiyo gi 'chiw_achiel' kar 'yield' mondo ichiw value achiel ka achiel ka ok oketh memory.",
    syntaxPattern: `miyo kwan_nyime() -> Aora !{ler} {
    chiw_achiel 10;
    chiw_achiel 20;
    chiw_achiel 30;
}`,
    codeSnippet: `// Puonjruok 7: Miyo gi Aora
miyo migao_mar_kwan() -> Aora !{ler} {
    chiw_achiel 100;
    chiw_achiel 200;
    chiw_achiel 300;
}

tich __main__() -> Namba64 !{ler, nyis} {
    ket aora = migao_mar_kwan();
    nyis "Aora stream ochakore:", aora;
    dok 3;
}
`,
    quiz: {
      question: "Wach mane mitiyogo ka idwaro 'yield' value kuom coroutine?",
      options: ["yield", "chiw", "chiw_achiel", "dwoko"],
      correctIndex: 2,
      explanation: "'chiw_achiel' e yield statement e Abuya coroutines.",
    },
  },
  {
    id: "neno_gui",
    category: "teko",
    categoryLabel: "Teko (Multi-Domain)",
    dholuoConcept: "!{neno}",
    title: "8. Neno (Declarative Mobile & Desktop GUI)",
    summary: "Los screens, cards, buttons gi inputs e simu kata desktop.",
    explanation:
      "Abuya nigi capability effect mar '!{neno}'. Itiyogo loso declarative screens (`neno_skirin`), cards (`neno_kad`), text (`neno_wach`), buttons (`neno_baton`), inputs (`neno_input`), gi metrics (`neno_pimo`) ma inyalo neno live e preview simulator!",
    syntaxPattern: `neno_skirin("App Mwandu", "otieno");
neno_wach("Ber, Simu!");
neno_kad("Card", "Body text");
neno_baton("Timo", "click_action");
neno_pimo("Teko", 90);`,
    codeSnippet: `// Puonjruok 8: Neno (Declarative GUI)
tich __main__() -> Namba64 !{ler, nyis, neno} {
    neno_skirin("Abuya Mobile Hub", "otieno");
    neno_wach("Kar romo mar Abuya Studio Mobile");
    neno_kad("System Check", "100% Pure Dholuo Native GUI");
    neno_pimo("Chiro Teko", 85);
    neno_baton("Gwel Joma Manyien", "or_gwelo");
    neno_bach("Active Engine", "ber");
    
    nyis "GUI widgets ochano maber e skirin.";
    dok 85;
}
`,
    quiz: {
      question: "Capability effect mane madwarore mondo ilos GUI screens e Abuya?",
      options: ["!{ui}", "!{gui}", "!{neno}", "!{skirin}"],
      correctIndex: 2,
      explanation: "!{neno} e native capability effect mar GUI screens gi widgets e Abuya.",
    },
  },
  {
    id: "sim_hardware",
    category: "teko",
    categoryLabel: "Teko (Multi-Domain)",
    dholuoConcept: "!{sim}",
    title: "9. Sim (Mobile Hardware & Sensors)",
    summary: "Som betri, GPS, mi simu oyiengni (haptics), kendo or oteno (notifications).",
    explanation:
      "Capability effect mar '!{sim}' miyo kwan mar Abuya loyo simu hardware: 'sim_betri()' somo battery, 'sim_gps()' somo location, 'sim_vibret(ms)' miyo simu oyiengni, kendo 'sim_nyis_ot(title, msg)' oro push notification.",
    syntaxPattern: `ket bat: Namba64 = sim_betri();
ket loc: Wach = sim_gps();
sim_vibret(200);
sim_nyis_ot("Abuya", "Tich orumo");`,
    codeSnippet: `// Puonjruok 9: Sim (Mobile Hardware & Sensors)
tich __main__() -> Namba64 !{ler, nyis, sim} {
    ket bat: Namba64 = sim_betri();
    ket kar_piny: Wach = sim_gps();
    sim_vibret(250);
    sim_nyis_ot("Oteno mar Simu", "Abuya runtime loyo hardware");
    
    nyis "Betri:", bat, "% | GPS:", kar_piny;
    dok bat;
}
`,
    quiz: {
      question: "Builtin mane e Abuya mitiyogo somo kar piny (GPS coordinates)?",
      options: ["sim_gps()", "get_gps()", "kar_piny()", "piny_gps()"],
      correctIndex: 0,
      explanation: "'sim_gps()' e authentic hardware builtin e module 'core.sim'.",
    },
  },
  {
    id: "mbui_kanyo_rieko",
    category: "teko",
    categoryLabel: "Teko (Multi-Domain)",
    dholuoConcept: "!{mbui, kanyo, rieko}",
    title: "10. Mbui, Kanyo & Rieko (Web, Database & AI)",
    summary: "Server routes (!{mbui}), Table store (!{kanyo}), gi Vector AI (!{rieko}).",
    explanation:
      "Abuya en general-purpose language: '!{mbui}' chano web HTTP services (`mbui_yo`), '!{kanyo}' kano persistent tables (`kanyo_ket`, `kanyo_yud`), kendo '!{rieko}' kano AI vector embeddings gi cosine similarity (`rieko_machiegni`, `rieko_softmax`).",
    syntaxPattern: `mbui_yo("GET", "/api/data", "ok");
kanyo_ket("mesa", "key1", "value1");
ket sim: Ratong64 = rieko_machiegni([1, 0], [0, 1]);`,
    codeSnippet: `// Puonjruok 10: Mbui, Kanyo & Rieko
tich __main__() -> Namba64 !{ler, nyis, mbui, kanyo, rieko} {
    // 1. Web Service
    mbui_yo("GET", "/api/kar_chiro", "Status: Active");
    
    // 2. Embedded Database
    kanyo_ket("jopuonj", "id_01", "LuoTech Expert");
    ket jopuonj: Yiero = kanyo_yud("jopuonj", "id_01");
    
    // 3. AI Vector Compute
    ket embeddingA = [0.8, 0.2, 0.5];
    ket embeddingB = [0.7, 0.3, 0.6];
    ket chalo: Ratong64 = rieko_machiegni(embeddingA, embeddingB);
    
    nyis "AI Cosine Similarity:", chalo;
    dok 100;
}
`,
    quiz: {
      question: "Function mane mitiyogo kano data e table store mar Abuya?",
      options: ["db_set", "kanyo_ket", "kan_gi", "store_put"],
      correctIndex: 1,
      explanation: "'kanyo_ket(table, key, val)' e function mar module 'core.kanyo' e Abuya.",
    },
  },
];

interface EducationalHubProps {
  onLoadSnippet: (title: string, code: string) => void;
  onRunSnippet: (code: string) => void;
}

export const EducationalHub: React.FC<EducationalHubProps> = ({
  onLoadSnippet,
  onRunSnippet,
}) => {
  const [selectedId, setSelectedId] = useState<string>("nyis_tich");
  const [filterCategory, setFilterCategory] = useState<string>("duto");
  const [searchQuery, setSearchQuery] = useState("");
  const [completedLessons, setCompletedLessons] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem("abuya_education_progress");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const [selectedQuizAnswers, setSelectedQuizAnswers] = useState<Record<string, number>>({});
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    chakruok: true,
    kido: true,
    kinde: true,
    teko: true,
  });

  useEffect(() => {
    try {
      localStorage.setItem("abuya_education_progress", JSON.stringify(completedLessons));
    } catch {
      // Ignore localStorage errors
    }
  }, [completedLessons]);

  const activeLesson = useMemo(
    () => TUTORIAL_LESSONS.find((l) => l.id === selectedId) ?? TUTORIAL_LESSONS[0],
    [selectedId],
  );

  const filteredLessons = useMemo(() => {
    return TUTORIAL_LESSONS.filter((l) => {
      const matchCat = filterCategory === "duto" || l.category === filterCategory;
      const matchQuery =
        !searchQuery ||
        l.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        l.dholuoConcept.toLowerCase().includes(searchQuery.toLowerCase()) ||
        l.summary.toLowerCase().includes(searchQuery.toLowerCase());
      return matchCat && matchQuery;
    });
  }, [filterCategory, searchQuery]);

  const progressCount = Object.values(completedLessons).filter(Boolean).length;
  const progressPercent = Math.round((progressCount / TUTORIAL_LESSONS.length) * 100);

  const toggleComplete = (id: string) => {
    setCompletedLessons((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSelectQuizOption = (lessonId: string, optIdx: number) => {
    setSelectedQuizAnswers((prev) => ({ ...prev, [lessonId]: optIdx }));
    const lesson = TUTORIAL_LESSONS.find((l) => l.id === lessonId);
    if (lesson && optIdx === lesson.quiz.correctIndex) {
      setCompletedLessons((prev) => ({ ...prev, [lessonId]: true }));
    }
  };

  const resetAllProgress = () => {
    setCompletedLessons({});
    setSelectedQuizAnswers({});
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 select-none bg-[var(--bg-surface-1)] text-[var(--text-primary)]">
      {/* Header Banner */}
      <div className="p-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-2)] shrink-0">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded bg-[var(--accent-subtle)] text-[var(--accent-primary)] flex items-center justify-center">
              <GraduationCap className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)] font-mono-code">
                Puonjruok Abuya
              </h2>
              <p className="text-[10px] text-[var(--text-muted)]">Educational Hub</p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAllProgress}
            title="Reset progress"
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors p-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] font-mono-code">
            <span>Dhi Nyime (Progress)</span>
            <span className="font-semibold text-[var(--accent-primary)]">
              {progressCount}/{TUTORIAL_LESSONS.length} ({progressPercent}%)
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[var(--accent-primary)] to-emerald-400 transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </div>

      {/* Search & Category Filter */}
      <div className="p-2 border-b border-[var(--border-hairline)] space-y-2 bg-[var(--bg-surface-1)] shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2 top-2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Many puonjruok (Search syntax)..."
            className="w-full text-xs pl-7 pr-2 py-1.5 rounded bg-[var(--bg-surface-2)] border border-[var(--border-hairline)] focus:outline-none focus:border-[var(--accent-primary)] placeholder-[var(--text-muted)]"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar text-[10px]">
          {[
            { id: "duto", label: "Duto (All)" },
            { id: "chakruok", label: "Chakruok" },
            { id: "kido", label: "Kido" },
            { id: "kinde", label: "Kinde" },
            { id: "teko", label: "Teko" },
          ].map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilterCategory(cat.id)}
              className={`px-2 py-0.5 rounded transition-colors whitespace-nowrap cursor-pointer ${
                filterCategory === cat.id
                  ? "bg-[var(--accent-primary)] text-slate-950 font-semibold"
                  : "bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content Area: Split List & Detail */}
      <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
        {/* Lesson Navigation List */}
        <div className="divide-y divide-[var(--border-hairline)] border-b border-[var(--border-hairline)] shrink-0">
          {filteredLessons.map((lesson) => {
            const isSelected = lesson.id === activeLesson.id;
            const isDone = completedLessons[lesson.id];
            return (
              <button
                key={lesson.id}
                type="button"
                onClick={() => setSelectedId(lesson.id)}
                className={`w-full text-left p-2.5 flex items-start gap-2.5 transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-[var(--accent-subtle)] text-[var(--text-primary)]"
                    : "hover:bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <div
                  className="mt-0.5 shrink-0"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleComplete(lesson.id);
                  }}
                  title={isDone ? "Maruok: Otimo (Completed)" : "Maruok: Podi (Incomplete)"}
                >
                  {isDone ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Circle className="w-4 h-4 text-[var(--text-muted)]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="text-xs font-semibold truncate text-[var(--text-primary)]">
                      {lesson.title}
                    </span>
                    <span className="text-[9px] px-1 py-0.2 rounded font-mono-code bg-[var(--bg-surface-3)] text-[var(--accent-primary)] shrink-0">
                      {lesson.dholuoConcept}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] line-clamp-1">{lesson.summary}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Lesson Interactive Viewer */}
        {activeLesson && (
          <div className="p-3 space-y-3 bg-[var(--bg-surface-1)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono-code font-semibold uppercase text-[var(--accent-primary)] bg-[var(--accent-subtle)] px-1.5 py-0.5 rounded">
                {activeLesson.categoryLabel}
              </span>
              <button
                type="button"
                onClick={() => toggleComplete(activeLesson.id)}
                className={`text-[10px] px-2 py-0.5 rounded font-medium flex items-center gap-1 transition-colors ${
                  completedLessons[activeLesson.id]
                    ? "bg-emerald-950/60 text-emerald-300 border border-emerald-800"
                    : "bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {completedLessons[activeLesson.id] ? (
                  <>
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    Otimo (Completed)
                  </>
                ) : (
                  <>
                    <Circle className="w-3 h-3" />
                    Mar ka Otimo
                  </>
                )}
              </button>
            </div>

            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] mb-1">{activeLesson.title}</h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">{activeLesson.explanation}</p>
            </div>

            {/* Syntax Pattern Box */}
            <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-2)] p-2">
              <div className="text-[10px] uppercase font-mono-code font-bold text-[var(--text-muted)] mb-1 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-[var(--accent-primary)]" />
                Kido mar Syntax (Pattern)
              </div>
              <pre className="text-[11px] font-mono-code text-amber-300/90 whitespace-pre-wrap leading-relaxed overflow-x-auto">
                {activeLesson.syntaxPattern}
              </pre>
            </div>

            {/* Interactive Code Actions */}
            <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2 space-y-2">
              <div className="flex items-center justify-between gap-1 text-[10px] font-mono-code text-[var(--text-muted)]">
                <span>Ranyisi mar Kod (Example)</span>
                <span className="text-[var(--accent-primary)] font-semibold">.aby Native</span>
              </div>
              <pre className="text-[11px] font-mono-code text-[var(--text-primary)] bg-[var(--bg-surface-1)] p-2 rounded max-h-40 overflow-y-auto overflow-x-auto">
                {activeLesson.codeSnippet}
              </pre>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onLoadSnippet(activeLesson.title, activeLesson.codeSnippet)}
                  className="flex-1 py-1.5 px-2 rounded text-xs font-medium bg-[var(--bg-surface-3)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] hover:text-[var(--accent-primary)] border border-[var(--border-hairline)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  Somi e Editor
                </button>
                <button
                  type="button"
                  onClick={() => onRunSnippet(activeLesson.codeSnippet)}
                  className="flex-1 py-1.5 px-2 rounded text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-slate-950 flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Ringi Sani (Run)
                </button>
              </div>
            </div>

            {/* Mini Quiz / Knowledge Check */}
            <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-2)] p-2.5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                <Award className="w-3.5 h-3.5 text-amber-400" />
                <span>Pim Nyinge (Quick Quiz)</span>
              </div>
              <p className="text-xs text-[var(--text-primary)]">{activeLesson.quiz.question}</p>
              <div className="space-y-1">
                {activeLesson.quiz.options.map((opt, idx) => {
                  const hasAnswered = selectedQuizAnswers[activeLesson.id] !== undefined;
                  const isUserPick = selectedQuizAnswers[activeLesson.id] === idx;
                  const isCorrect = idx === activeLesson.quiz.correctIndex;

                  let optClass = "bg-[var(--bg-surface-1)] text-[var(--text-muted)] hover:text-[var(--text-primary)]";
                  if (hasAnswered) {
                    if (isCorrect) {
                      optClass = "bg-emerald-950/70 text-emerald-300 border-emerald-600 font-semibold";
                    } else if (isUserPick) {
                      optClass = "bg-rose-950/70 text-rose-300 border-rose-600";
                    }
                  }

                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={hasAnswered}
                      onClick={() => handleSelectQuizOption(activeLesson.id, idx)}
                      className={`w-full text-left text-xs px-2.5 py-1.5 rounded border border-[var(--border-hairline)] transition-all flex items-center justify-between ${optClass}`}
                    >
                      <span>{opt}</span>
                      {hasAnswered && isCorrect && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
              {selectedQuizAnswers[activeLesson.id] !== undefined && (
                <div
                  className={`text-[11px] p-2 rounded mt-2 ${
                    selectedQuizAnswers[activeLesson.id] === activeLesson.quiz.correctIndex
                      ? "bg-emerald-950/40 text-emerald-200 border border-emerald-800"
                      : "bg-rose-950/40 text-rose-200 border border-rose-800"
                  }`}
                >
                  <p className="font-semibold mb-0.5">
                    {selectedQuizAnswers[activeLesson.id] === activeLesson.quiz.correctIndex
                      ? "Otuo Maler! (Correct!)"
                      : "Ok Kare (Try Again):"}
                  </p>
                  <p>{activeLesson.quiz.explanation}</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
