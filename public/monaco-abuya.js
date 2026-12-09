/**
 * Monaco Editor configuration, Dholuo autocomplete, hover docs, and snippets for Abuya (.abu)
 * Aligned with terminology/vocabulary.json.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.AbuyaMonaco = api;
    root.registerAbuyaMonaco = api.registerAbuyaMonaco;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
  var ABUYA_KEYWORDS = [
    'ket',
    'chik',
    'nyis',
    'ka',
    'to',
    'to_ka',
    'kinde',
    'kendo',
    'sa',
    'tich',
    'tich_machiegni',
    'rit_nyaka',
    'dok',
    'wuok',
    'dhi_nyime',
    'kuom',
    'e',
    'tem',
    'kawo',
    'chiw',
    'chiw_achiel',
    'chiw_oko',
    'kel',
    'kaka',
    'gikone',
    'pimo',
    'kaka_ni',
    'kido',
    'kido_kit',
    'kido_gik',
    'chik_tich',
    'chwech',
    'chwêch',
    'chwɛch',
    'nyiso',
    'nyîso',
    'nyïso',
    'dwoko',
    'dwôko',
    'dwɔkɔ',
    'miyo',
    'mîyo',
    'mïyo',
  ];

  var ABUYA_TYPES = [
    'Namba8',
    'Namba16',
    'Namba32',
    'Namba64',
    'Namba128',
    'Kwan8',
    'Kwan16',
    'Kwan32',
    'Kwan64',
    'Kwan128',
    'Ratong32',
    'Ratong64',
    'AdierMiriambo',
    'Nukta',
    'Wach',
    'Onge',
    'OkBi',
    'Chok',
    'Ngado',
    'Chan',
    'KarLoko',
    'Kanyakla',
    'Riw',
    'Yiero',
    'Duoko',
    'Aora',
    'Jatich',
    'KanoGik',
    'Neno',
    'WangNeno',
    'MbuiDuoko',
    'KanyoKar',
    'PimSim',
    'RiekoVekta',
    'namba_lilo',
    'ratong',
    'wach',
    'adier_miriambo',
    'jolist',
    'mep',
    'kanyakla',
  ];

  var ABUYA_CONSTRUCTORS = ['Yie', 'yie', 'Ketho', 'ketho', 'Nitie', 'nitie', 'Onge', 'onge'];

  var ABUYA_EFFECT_KINDS = ['ler', 'lok', 'nyis', 'mbui', 'piny', 'sawa', 'keth', 'neno', 'sim', 'kanyo', 'rieko'];

  var ABUYA_WORD_OPERATORS = ['kod', 'kata', 'ok', 'moloyo'];

  var ABUYA_LITERALS = ['adiera', 'adier', 'miriambo', 'onge'];

  var ABUYA_BUILTINS = [
    'kwan',
    'medi',
    'tong',
    'wach',
    'nigi',
    'kit_gi',
    'lok_wach',
    'lok_namba',
    'lok_ratong',
    'lok_adier',
    'duong_mar',
    'matin_moloyo',
    'maduong_moloyo',
    'riwo_kwan',
    'chan_maber',
    'lok_chien',
    'kwan_achiel',
    'riwo_ariyo',
    'kido_ndiko',
    'namba_ndiko',
    'kanyakla',
    'cwako_tich',
    'riwo_tich',
    'yo_oro',
    'or_e_yo',
    'yud_e_yo',
    'lor_yo',
    'luwo_chik_mar',
    'kiful_tich',
    'chwech',
    'yiero',
    'loko_gi',
    'kaw',
    'chok',
    'ja_tich',
    'or_ni',
    'yud_ka',
    'kit_dwol',
  ];

  var ABUYA_STDLIB_MODULES = [
    '@math',
    '@stats',
    '@string',
    '@json',
    '@bio',
    '@linalg',
    '@ml',
    '@gpu',
    '@node',
    '@arch',
    '@fs',
    '@sqlite',
    '@net',
    '@test',
  ];

  var KEYWORD_DOCS = {
    ket: ['ket — Keto gi manyien (let)', 'Loso gi ma nyalo lokore: ket nying = 10 kata ket x: namba_lilo = 10'],
    chik: ['chik — Chik mosiko (const)', 'Loso chik ma ok nyal loki: chik PI = 3.14159'],
    nyis: ['nyis — Nyiso e skrin (print)', 'Nyiso nengo achiel kata mang’eny: nyis "Ber!", x'],
    ka: ['ka — Ka (if)', 'Timo blok ka pim en adier: ka x moloyo 10:'],
    to: ['to — To / Koso (else)', 'Yo machielo ka pim mar ka en miriambo: to:'],
    kinde: ['kinde — Kinde ma (while)', 'Luoro blok ka pim podi en adier: kinde i < 5:'],
    kendo: ['kendo — Timo kendo (repeat)', 'Luoro blok ndalo N: kendo 3 sa:'],
    sa: ['sa — Ndalo / Sa (times)', 'Tiyo gi kendo N sa: e chak luor'],
    tich: ['tich — Tich (function)', 'Chiko tich manyien: tich medo(a, b): dok a + b'],
    tich_machiegni: ['tich_machiegni — Tich machiegni (async)', 'Chiko tich ma ringo kanyakla gi Task: tich_machiegni tich som():'],
    rit_nyaka: ['rit_nyaka — Rito nyaka (await)', 'Rito duoko mar Task: ket v = rit_nyaka som()'],
    dok: ['dok — Duoko (return)', 'Duoko nengo koa e tich: dok x * 2'],
    wuok: ['wuok — Wuok oko (break)', 'Chungo luor mar kinde, kendo, kata kuom'],
    dhi_nyime: ['dhi_nyime — Dhi nyime (continue)', 'Kalo okang’ masani mi dhi nyime e luor'],
    kuom: ['kuom — Kuom (for)', 'Luor e gik duto e i jolist, wach, kata mep: kuom x e xs:'],
    e: ['e — E i (in)', 'Tiyo gi kuom x e xs:'],
    tem: ['tem — Temo (try)', 'Umbo kod ma nyalo chiwo ketho'],
    kawo: ['kawo — Kawo ketho (catch)', 'Mako ketho mochiw gi tem: kawo err:'],
    chiw: ['chiw — Chiwo ketho (throw)', 'Chiwo ketho manyien: chiw "Ketho"'],
    gikone: ['gikone — Gikone (finally)', 'Blok ma timore kinde duto bang’ tem gi kawo'],
    kel: ['kel — Kelo modul (import)', 'Kelo modul mar standard library kata fayil .abu: kel "@math" kaka math'],
    kaka: ['kaka — Kaka (as)', 'Miyo modul nying’ machuok: kel "@stats" kaka st'],
    pimo: ['pimo — Pimo kit gik (match)', 'Pimo nengo gi kaka_ni mopogore: pimo x:'],
    kaka_ni: ['kaka_ni — Kaka ni (case)', 'Yo achiel e i pimo: kaka_ni 1: kata kaka_ni _:'],
    kido_gik: ['kido_gik — Kido mar gik (class)', 'Loso kit gik manyien gi init gi tiche'],
    chik_tich: ['chik_tich — Chik mar tich (interface)', 'Chiko nyinge gi kwan mar tiche ma kido_gik nyaka luw'],
    kod: ['kod — Kod (and)', 'Pimo ariyo ma nyaka bed adier giduto'],
    kata: ['kata — Kata (or)', 'Pimo ariyo ma achiel kende nyaka bed adier'],
    ok: ['ok — Ok (not)', 'Loko adier obed miriambo kata miriambo obed adier'],
    moloyo: ['moloyo — Moloyo (>)', 'Pimo ka koracham duong’ moloyo korachwich'],
    adier: ['adier — Adier (true)', 'Nengo mar adier (boolean true)'],
    miriambo: ['miriambo — Miriambo (false)', 'Nengo mar miriambo (boolean false)'],
    onge: ['onge — Onge (null)', 'Nengo ma nono (null)'],
    chwech: ['chwech — Sequence block / pipeline (Algorithmic)', 'Loso blok mar chanruok: chwech: ... kata chwech(xs)'],
    nyiso: ['nyiso — Conditional branch (Algorithmic)', 'Pimo gi yiero yo: nyiso x moloyo 0:'],
    dwoko: ['dwoko — Iteration loop (Algorithmic)', 'Luor e gik moko kata streams: dwoko x e xs:'],
    miyo: ['miyo — Coroutine Yield', 'Chiwo nengo achiel achiel koa e stream ma rito backpressure: miyo val'],
  };

  var BUILTIN_DOCS = {
    kwan: ['kwan(col)', 'Kwano bor mar jolist, wach, mep, tuple, kata kanyakla (len)'],
    medi: ['medi(col, item)', 'Medo gi e gik jolist kata kanyakla (push/append)'],
    tong: ['tong(n)', 'Loso jolist mar namba koa 0 nyaka n - 1 (range)'],
    wach: ['wach(map)', 'Duoko jolist mar funguo e mep (keys)'],
    nigi: ['nigi(col, key)', 'Nono ka funguo nitie e mep kata kanyakla (has)'],
    kit_gi: ['kit_gi(val)', 'Duoko nying’ kit nengo (typeof)'],
    lok_wach: ['lok_wach(val)', 'Loko nengo obed wach (string)'],
    lok_namba: ['lok_namba(val)', 'Loko nengo obed namba_lilo (int)'],
    lok_ratong: ['lok_ratong(val)', 'Loko nengo obed ratong (float)'],
    lok_adier: ['lok_adier(val)', 'Loko nengo obed adier/miriambo (bool)'],
    duong_mar: ['duong_mar(x)', 'Duong’ ma ok negative (abs)'],
    matin_moloyo: ['matin_moloyo(xs)', 'Yudo nengo matinie mogik (min)'],
    maduong_moloyo: ['maduong_moloyo(xs)', 'Yudo nengo maduong’ie mogik (max)'],
    riwo_kwan: ['riwo_kwan(xs)', 'Riwo namba duto e jolist (sum)'],
    chan_maber: ['chan_maber(xs)', 'Chano gik koa matin nyaka maduong’ (sorted)'],
    lok_chien: ['lok_chien(xs)', 'Loko chien gik e jolist kata wach (reversed)'],
    kwan_achiel: ['kwan_achiel(xs)', 'Duoko (index, item) kuom gimoro ka gimoro (enumerate)'],
    riwo_ariyo: ['riwo_ariyo(a, b)', 'Riwo jolist ariyo obed tuple (zip)'],
    kido_ndiko: ['kido_ndiko(n)', 'Duoko kido mar Unicode koa namba (chr)'],
    namba_ndiko: ['namba_ndiko(s)', 'Duoko namba mar Unicode koa kido achiel (ord)'],
    kanyakla: ['kanyakla(xs)', 'Loso kanyakla ma onge gik ma nwoyo (set)'],
    cwako_tich: ['cwako_tich(fn, ...args)', 'Chako tich e mbui mar Task (spawn)'],
    riwo_tich: ['riwo_tich(task)', 'Rito nyaka Task otiek mi oduok nengo (join)'],
    yo_oro: ['yo_oro(maxsize)', 'Loso yo mar oro weche e kind Tasks (channel)'],
    or_e_yo: ['or_e_yo(ch, val)', 'Oro nengo e yo mar oro (send)'],
    yud_e_yo: ['yud_e_yo(ch)', 'Kawo nengo koa e yo mar oro (recv)'],
    lor_yo: ['lor_yo(ch)', 'Loro yo mar oro (close)'],
    luwo_chik_mar: ['luwo_chik_mar(obj, Chik)', 'Nono ka gi luwo chik_tich (implements)'],
    kiful_tich: ['kiful_tich()', 'Loso kiful mar geng’o data-race (.lor(), .yaw(), .tiyo_gi(fn))'],
    yiero: ['yiero(seq, fn)', 'Yiero gik ma luwo chik mar fn e stream kata jolist (filter)'],
    loko_gi: ['loko_gi(seq, fn)', 'Loko gi ka gi e stream kata jolist gi fn (map)'],
    kaw: ['kaw(seq, n)', 'Kawo gik n mokwongo koa e stream kata jolist (take)'],
    chok: ['chok(seq)', 'Choko gik duto mag stream obed jolist (collect)'],
    ja_tich: ['ja_tich(handler, cap?)', 'Chako actor ma tiyo gi mailbox (actor)'],
    or_ni: ['or_ni(actor, msg)', 'Oro wach ma ok rito ne actor (tell)'],
    yud_ka: ['yud_ka(actor, msg)', 'Oro wach ni actor mi irito duoko (ask)'],
    kit_dwol: ['kit_dwol(nying)', 'Nono bi-tonal (high/low tone) gi +/-ATR mar nying'],
  };

  var STDLIB_MEMBERS = {
    '@math': [
      { name: 'pi', snippet: 'pi', kind: 'Constant', detail: 'Pi (3.14159...)', doc: 'Nengo mosiko mar pi' },
      { name: 'euler', snippet: 'euler', kind: 'Constant', detail: 'e (2.71828...)', doc: 'Nengo mosiko mar Euler e' },
      { name: 'sqrt', snippet: 'sqrt(${1:x})', kind: 'Method', detail: 'sqrt(x) — Bor mar square', doc: 'Kwano square root mar namba' },
      { name: 'pow', snippet: 'pow(${1:a}, ${2:b})', kind: 'Method', detail: 'pow(a, b) — Teko a^b', doc: 'Kwano a ma oting’ gi b' },
      { name: 'abs', snippet: 'abs(${1:x})', kind: 'Method', detail: 'abs(x) — Duong’ mar x', doc: 'Duoko namba ma onge alama mar -' },
      { name: 'sin', snippet: 'sin(${1:x})', kind: 'Method', detail: 'sin(x)', doc: 'Sine mar radian x' },
      { name: 'cos', snippet: 'cos(${1:x})', kind: 'Method', detail: 'cos(x)', doc: 'Cosine mar radian x' },
      { name: 'exp', snippet: 'exp(${1:x})', kind: 'Method', detail: 'exp(x)', doc: 'e^x' },
      { name: 'log', snippet: 'log(${1:x})', kind: 'Method', detail: 'log(x)', doc: 'Natural logarithm mar x' },
      { name: 'floor', snippet: 'floor(${1:x})', kind: 'Method', detail: 'floor(x)', doc: 'Duoko namba_lilo matin piny' },
      { name: 'ceil', snippet: 'ceil(${1:x})', kind: 'Method', detail: 'ceil(x)', doc: 'Duoko namba_lilo malo' },
    ],
    '@stats': [
      { name: 'sum', snippet: 'sum(${1:xs})', kind: 'Method', detail: 'sum(xs) — Riwo namba', doc: 'Riwo namba duto e jolist' },
      { name: 'mean', snippet: 'mean(${1:xs})', kind: 'Method', detail: 'mean(xs) — Dier mar kwan', doc: 'Kwano dier (average) mar jolist' },
      { name: 'median', snippet: 'median(${1:xs})', kind: 'Method', detail: 'median(xs) — Namba e dier', doc: 'Nengo ma nie dier ka ochani' },
      { name: 'variance', snippet: 'variance(${1:xs})', kind: 'Method', detail: 'variance(xs)', doc: 'Kwano pogruok (sample variance)' },
      { name: 'stdev', snippet: 'stdev(${1:xs})', kind: 'Method', detail: 'stdev(xs)', doc: 'Standard deviation mar jolist' },
      { name: 'min', snippet: 'min(${1:xs})', kind: 'Method', detail: 'min(xs) — Matin mogik', doc: 'Namba matinie mogik' },
      { name: 'max', snippet: 'max(${1:xs})', kind: 'Method', detail: 'max(xs) — Maduong’ mogik', doc: 'Namba maduong’ie mogik' },
    ],
    '@string': [
      { name: 'upper', snippet: 'upper(${1:s})', kind: 'Method', detail: 'upper(s) — Ndiko madongo', doc: 'Loko nyukta duto madongo' },
      { name: 'lower', snippet: 'lower(${1:s})', kind: 'Method', detail: 'lower(s) — Ndiko matindo', doc: 'Loko nyukta duto matindo' },
      { name: 'trim', snippet: 'trim(${1:s})', kind: 'Method', detail: 'trim(s) — Golo thuolo', doc: 'Golo thuolo e chak gi gik wach' },
      { name: 'split', snippet: 'split(${1:s}, ${2:sep})', kind: 'Method', detail: 'split(s, sep) — Pogo wach', doc: 'Pogo wach obed jolist' },
      { name: 'join', snippet: 'join(${1:xs}, ${2:sep})', kind: 'Method', detail: 'join(xs, sep) — Riwo weche', doc: 'Riwo jolist mar weche' },
      { name: 'replace', snippet: 'replace(${1:s}, ${2:old}, ${3:new})', kind: 'Method', detail: 'replace(s, old, new)', doc: 'Loko kar wach machielo' },
      { name: 'contains', snippet: 'contains(${1:s}, ${2:sub})', kind: 'Method', detail: 'contains(s, sub)', doc: 'Nono ka wach nigi wach machielo' },
      { name: 'starts_with', snippet: 'starts_with(${1:s}, ${2:p})', kind: 'Method', detail: 'starts_with(s, p)', doc: 'Nono ka wach chako gi p' },
      { name: 'ends_with', snippet: 'ends_with(${1:s}, ${2:p})', kind: 'Method', detail: 'ends_with(s, p)', doc: 'Nono ka wach rumo gi p' },
      { name: 'to_int', snippet: 'to_int(${1:s})', kind: 'Method', detail: 'to_int(s)', doc: 'Loko wach obed namba_lilo' },
      { name: 'to_str', snippet: 'to_str(${1:v})', kind: 'Method', detail: 'to_str(v)', doc: 'Loko nengo obed wach' },
    ],
    '@json': [
      { name: 'parse', snippet: 'parse(${1:text})', kind: 'Method', detail: 'parse(text) — Somo JSON', doc: 'Loko wach mar JSON obed mep kata jolist' },
      { name: 'dump', snippet: 'dump(${1:val})', kind: 'Method', detail: 'dump(val) — Ndiko JSON', doc: 'Loko gik obed wach mar JSON' },
    ],
    '@bio': [
      { name: 'complement', snippet: 'complement(${1:dna})', kind: 'Method', detail: 'complement(dna)', doc: 'Duoko DNA complement (A<->T, C<->G)' },
      { name: 'revcomp', snippet: 'revcomp(${1:dna})', kind: 'Method', detail: 'revcomp(dna)', doc: 'Reverse complement mar DNA' },
      { name: 'transcribe', snippet: 'transcribe(${1:dna})', kind: 'Method', detail: 'transcribe(dna)', doc: 'Loko DNA obed RNA (T->U)' },
      { name: 'gc_content', snippet: 'gc_content(${1:dna})', kind: 'Method', detail: 'gc_content(dna)', doc: 'Pim mar G gi C e i DNA' },
      { name: 'hamming', snippet: 'hamming(${1:s1}, ${2:s2})', kind: 'Method', detail: 'hamming(s1, s2)', doc: 'Pogruok mar Hamming e kind DNA ariyo' },
      { name: 'translate', snippet: 'translate(${1:seq})', kind: 'Method', detail: 'translate(seq)', doc: 'Loko codons obed amino acids' },
      { name: 'kmers', snippet: 'kmers(${1:seq}, ${2:k})', kind: 'Method', detail: 'kmers(seq, k)', doc: 'Kwano k-mers duto e DNA' },
      { name: 'parse_fasta', snippet: 'parse_fasta(${1:text})', kind: 'Method', detail: 'parse_fasta(text)', doc: 'Somo FASTA records (header, seq)' },
      { name: 'parse_fastq', snippet: 'parse_fastq(${1:text})', kind: 'Method', detail: 'parse_fastq(text) — Somo FASTQ', doc: 'Somo FASTQ records (id, seq, qual)' },
      { name: 'fastq_stats', snippet: 'fastq_stats(${1:fastq})', kind: 'Method', detail: 'fastq_stats(fastq) — Kwan mar FASTQ', doc: 'Kwano reads, total_bases, mean_quality, gi gc_content' },
      { name: 'fastq_filter', snippet: 'fastq_filter(${1:fastq}, ${2:30})', kind: 'Method', detail: 'fastq_filter(fastq, min_q)', doc: 'Yiero FASTQ reads ma nigi mean quality >= min_q' },
      { name: 'align', snippet: 'align(${1:s1}, ${2:s2})', kind: 'Method', detail: 'align(s1, s2) — Chan global DNA/RNA', doc: 'Needleman-Wunsch global alignment -> (score, a1, a2)' },
      { name: 'align_local', snippet: 'align_local(${1:s1}, ${2:s2})', kind: 'Method', detail: 'align_local(s1, s2) — Smith-Waterman', doc: 'Smith-Waterman local alignment -> (score, a1, a2)' },
      { name: 'phylo_distance_matrix', snippet: 'phylo_distance_matrix(${1:seqs})', kind: 'Method', detail: 'phylo_distance_matrix(seqs)', doc: 'Kwano p-distance matrix koa e aligned sequences' },
      { name: 'phylo_upgma', snippet: 'phylo_upgma(${1:labels}, ${2:seqs_or_dist})', kind: 'Method', detail: 'phylo_upgma(labels, data)', doc: 'Loso yath mar anyuola (UPGMA Newick)' },
      { name: 'phylo_nj', snippet: 'phylo_nj(${1:labels}, ${2:seqs_or_dist})', kind: 'Method', detail: 'phylo_nj(labels, data)', doc: 'Loso yath mar Neighbor-Joining (Newick)' },
    ],
    '@linalg': [
      { name: 'dot', snippet: 'dot(${1:u}, ${2:v})', kind: 'Method', detail: 'dot(u, v) — Kwan mar vector', doc: 'Dot product mar vector ariyo' },
      { name: 'transpose', snippet: 'transpose(${1:mat})', kind: 'Method', detail: 'transpose(mat)', doc: 'Loko layn gi kolum mar matrix' },
      { name: 'matmul', snippet: 'matmul(${1:A}, ${2:B})', kind: 'Method', detail: 'matmul(A, B) — Matrix * Matrix', doc: 'Kwano matrix multiplication A x B' },
      { name: 'tensor_zeros', snippet: 'tensor_zeros(${1:[2, 3]})', kind: 'Method', detail: 'tensor_zeros(shape) — Tensor mar 0', doc: 'Loso tensor ma opong’ gi 0.0' },
      { name: 'tensor_ones', snippet: 'tensor_ones(${1:[2, 3]})', kind: 'Method', detail: 'tensor_ones(shape) — Tensor mar 1', doc: 'Loso tensor ma opong’ gi 1.0' },
      { name: 'tensor_shape', snippet: 'tensor_shape(${1:tensor})', kind: 'Method', detail: 'tensor_shape(t) — Kit tensor', doc: 'Duoko bor mar tensor N-D' },
      { name: 'tensor_add', snippet: 'tensor_add(${1:a}, ${2:b})', kind: 'Method', detail: 'tensor_add(a, b) — Medo tensor', doc: 'Medo tensor ariyo element ka element' },
      { name: 'tensor_sub', snippet: 'tensor_sub(${1:a}, ${2:b})', kind: 'Method', detail: 'tensor_sub(a, b) — Golo tensor', doc: 'Golo tensor b koa e a' },
      { name: 'tensor_mul', snippet: 'tensor_mul(${1:a}, ${2:b})', kind: 'Method', detail: 'tensor_mul(a, b) — Nyitho tensor', doc: 'Nyitho tensor ariyo kata namba achiel' },
      { name: 'tensor_scale', snippet: 'tensor_scale(${1:t}, ${2:s})', kind: 'Method', detail: 'tensor_scale(t, s)', doc: 'Nyitho tensor gi scalar s' },
      { name: 'tensor_relu', snippet: 'tensor_relu(${1:t})', kind: 'Method', detail: 'tensor_relu(t)', doc: 'ReLU activation max(0, x) e tensor' },
      { name: 'tensor_sum', snippet: 'tensor_sum(${1:t})', kind: 'Method', detail: 'tensor_sum(t)', doc: 'Riwo namba duto e tensor' },
      { name: 'tensor_mean', snippet: 'tensor_mean(${1:t})', kind: 'Method', detail: 'tensor_mean(t)', doc: 'Kwano dier mar namba duto e tensor' },
      { name: 'tensor_reshape', snippet: 'tensor_reshape(${1:t}, ${2:shape})', kind: 'Method', detail: 'tensor_reshape(t, shape)', doc: 'Loko kit tensor ka bor duto romre' },
      { name: 'norm', snippet: 'norm(${1:vec})', kind: 'Method', detail: 'norm(vec) — Bor mar vector', doc: 'Euclidean L2 norm mar vector' },
      { name: 'solve', snippet: 'solve(${1:A}, ${2:b})', kind: 'Method', detail: 'solve(A, b) — Yudo x e Ax=b', doc: 'Yudo vector x koa e matrix A gi vector b' },
    ],
    '@ml': [
      { name: 'linear_fit', snippet: 'linear_fit(${1:xs}, ${2:ys})', kind: 'Method', detail: 'linear_fit(xs, ys)', doc: 'Loso model mar lain achiel -> (slope, intercept)' },
      { name: 'predict', snippet: 'predict(${1:model}, ${2:x})', kind: 'Method', detail: 'predict(model, x)', doc: 'Koro nengo y koa e linear_fit model' },
      { name: 'mlp_create', snippet: 'mlp_create(${1:[2, 4, 1]}, ${2:0.1})', kind: 'Method', detail: 'mlp_create(layers, lr?) — Ger neural net', doc: 'Loso obongo mar neural network (MLP)' },
      { name: 'mlp_train', snippet: 'mlp_train(${1:net}, ${2:X}, ${3:Y}, ${4:200})', kind: 'Method', detail: 'mlp_train(net, X, Y, ep?, lr?)', doc: 'Puonjo obongo mar neural net gi backpropagation' },
      { name: 'mlp_predict', snippet: 'mlp_predict(${1:net}, ${2:x})', kind: 'Method', detail: 'mlp_predict(net, x)', doc: 'Koro duoko koa e MLP neural network' },
      { name: 'mlp_batch_predict', snippet: 'mlp_batch_predict(${1:net}, ${2:X})', kind: 'Method', detail: 'mlp_batch_predict(net, X)', doc: 'Koro duoko ne rows mang’eny e MLP' },
      { name: 'mlp_accuracy', snippet: 'mlp_accuracy(${1:net}, ${2:X}, ${3:Y})', kind: 'Method', detail: 'mlp_accuracy(net, X, Y)', doc: 'Kwano pim mar adier e MLP' },
      { name: 'kmeans', snippet: 'kmeans(${1:pts}, ${2:k})', kind: 'Method', detail: 'kmeans(pts, k) — Pogo e grube k', doc: 'K-means clustering -> (assignments, centroids)' },
      { name: 'cosine_similarity', snippet: 'cosine_similarity(${1:a}, ${2:b})', kind: 'Method', detail: 'cosine_similarity(a, b)', doc: 'Pimo chalruok mar vector ariyo' },
    ],
    '@gpu': [
      { name: 'info', snippet: 'info()', kind: 'Method', detail: 'gpu.info() — Teko mar GPU/WebGPU', doc: 'Nyiso backend mar GPU, WGSL, gi WebGPU' },
      { name: 'wgsl_shader', snippet: 'wgsl_shader(${1:"matmul"})', kind: 'Method', detail: 'gpu.wgsl_shader(op) — Ndiko WGSL', doc: 'Loso WGSL @compute shader (add, mul, relu, matmul)' },
      { name: 'tensor_add', snippet: 'tensor_add(${1:a}, ${2:b})', kind: 'Method', detail: 'gpu.tensor_add(a, b)', doc: 'Medo tensor e GPU/SIMD Float64Array' },
      { name: 'tensor_mul', snippet: 'tensor_mul(${1:a}, ${2:b})', kind: 'Method', detail: 'gpu.tensor_mul(a, b)', doc: 'Nyitho tensor e GPU/SIMD' },
      { name: 'matmul', snippet: 'matmul(${1:A}, ${2:B})', kind: 'Method', detail: 'gpu.matmul(A, B)', doc: 'Matrix multiplication mar GPU kernel' },
      { name: 'relu', snippet: 'relu(${1:t})', kind: 'Method', detail: 'gpu.relu(t)', doc: 'ReLU activation max(0, x) e GPU' },
      { name: 'softmax', snippet: 'softmax(${1:v})', kind: 'Method', detail: 'gpu.softmax(v)', doc: 'Softmax probabilities e vector' },
      { name: 'run_kernel', snippet: 'run_kernel(${1:wgsl}, ${2:a}, ${3:b})', kind: 'Method', detail: 'gpu.run_kernel(wgsl, a, b?)', doc: 'Ringo WGSL @compute kernel e buffers' },
    ],
    '@node': [
      { name: 'register', snippet: 'register(${1:"worker"}, ${2:actor})', kind: 'Method', detail: 'node.register(name, endpoint)', doc: 'Register local actor or URL endpoint e node registry' },
      { name: 'resolve', snippet: 'resolve(${1:"worker"})', kind: 'Method', detail: 'node.resolve(name)', doc: 'Resolve local or distributed actor endpoint' },
      { name: 'list', snippet: 'list()', kind: 'Method', detail: 'node.list()', doc: 'List registered nodes' },
      { name: 'stop', snippet: 'stop(${1:"worker"})', kind: 'Method', detail: 'node.stop(name)', doc: 'Stop and unregister actor node' },
    ],
    '@arch': [
      { name: 'capabilities', snippet: 'capabilities()', kind: 'Method', detail: 'arch.capabilities()', doc: 'List active sandbox capabilities' },
      { name: 'has_cap', snippet: 'has_cap(${1:"fs"})', kind: 'Method', detail: 'arch.has_cap(cap)', doc: 'Check capability permission' },
      { name: 'require', snippet: 'require(${1:"net"})', kind: 'Method', detail: 'arch.require(cap)', doc: 'Enforce sandbox capability' },
      { name: 'targets', snippet: 'targets()', kind: 'Method', detail: 'arch.targets()', doc: 'Supported compilation targets (wasm, c, llvm, ssa, vm)' },
      { name: 'invariants', snippet: 'invariants()', kind: 'Method', detail: 'arch.invariants()', doc: 'Active runtime memory/data-race invariants' },
      { name: 'bi_tonal', snippet: 'bi_tonal(${1:nying})', kind: 'Method', detail: 'arch.bi_tonal(name)', doc: 'Inspect bi-tonal & ATR morphology' },
    ],
    '@test': [
      { name: 'assert', snippet: 'assert(${1:cond})', kind: 'Method', detail: 'assert(cond) — Pim adier', doc: 'Chuno ni pim obed adier' },
      { name: 'assert_eq', snippet: 'assert_eq(${1:actual}, ${2:expected})', kind: 'Method', detail: 'assert_eq(a, b) — Pim ka romre', doc: 'Chuno ni gik ariyo romre' },
      { name: 'assert_neq', snippet: 'assert_neq(${1:a}, ${2:b})', kind: 'Method', detail: 'assert_neq(a, b) — Ok romre', doc: 'Chuno ni gik ariyo opogore' },
      { name: 'assert_near', snippet: 'assert_near(${1:a}, ${2:b}, ${3:1e-6})', kind: 'Method', detail: 'assert_near(a, b, tol)', doc: 'Chuno ni namba ariyo chiegni romre' },
      { name: 'assert_contains', snippet: 'assert_contains(${1:col}, ${2:item})', kind: 'Method', detail: 'assert_contains(col, x)', doc: 'Chuno ni gi nitie e jolist/mep/wach' },
      { name: 'assert_throws', snippet: 'assert_throws(${1:fn}, "${2:err}")', kind: 'Method', detail: 'assert_throws(fn, msg)', doc: 'Chuno ni tich chiwo ketho' },
      { name: 'case', snippet: 'case("${1:nying}", ${2:fn})', kind: 'Method', detail: 'case(nying, fn)', doc: 'Ringo pim achiel ma nigi nying’' },
      { name: 'fail', snippet: 'fail("${1:otamo}")', kind: 'Method', detail: 'fail(msg)', doc: 'Goyo pim piny goyiem' },
    ],
    '@sqlite': [
      { name: 'open', snippet: 'open(${1:":memory:"})', kind: 'Method', detail: 'open(path) — Yabo SQLite', doc: 'Yabo database mar SQLite' },
      { name: 'exec', snippet: 'exec(${1:db}, ${2:sql}, ${3:[]})', kind: 'Method', detail: 'exec(db, sql, params)', doc: 'Tiyo gi SQL command' },
      { name: 'query', snippet: 'query(${1:db}, ${2:sql}, ${3:[]})', kind: 'Method', detail: 'query(db, sql, params)', doc: 'Penjo weche koa e SQLite' },
    ],
    '@fs': [
      { name: 'read_text', snippet: 'read_text(${1:path})', kind: 'Method', detail: 'read_text(path)', doc: 'Somo wach e fayil (dwaro --allow-fs)' },
      { name: 'write_text', snippet: 'write_text(${1:path}, ${2:text})', kind: 'Method', detail: 'write_text(path, text)', doc: 'Ndiko wach e fayil (dwaro --allow-fs)' },
      { name: 'exists', snippet: 'exists(${1:path})', kind: 'Method', detail: 'exists(path)', doc: 'Nono ka fayil nitie' },
    ],
    '@net': [
      { name: 'get', snippet: 'get(${1:url})', kind: 'Method', detail: 'get(url)', doc: 'Omo wach e HTTP/HTTPS (dwaro --allow-net)' },
    ],
  };

  var ABUYA_LANGUAGE_CONFIGURATION = {
    comments: {
      lineComment: '//',
      blockComment: ['/*', '*/'],
    },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"', notIn: ['string'] },
    ],
    surroundingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
    ],
    indentationRules: {
      increaseIndentPattern: /^.*:\s*(?:(?:#|\/\/).*)?$/,
      decreaseIndentPattern: /^\s*(?:to|kawo|gikone)\b.*:\s*(?:(?:#|\/\/).*)?$/,
    },
    wordPattern: /[\p{L}_][\p{L}\p{M}\p{N}_]*/u,
  };

  var ABUYA_MONARCH_LANGUAGE = {
    defaultToken: '',
    tokenPostfix: '.abuya',
    keywords: ABUYA_KEYWORDS,
    types: ABUYA_TYPES,
    constructors: ABUYA_CONSTRUCTORS,
    effects: ABUYA_EFFECT_KINDS,
    wordOperators: ABUYA_WORD_OPERATORS,
    literals: ABUYA_LITERALS,
    builtins: ABUYA_BUILTINS,
    operators: ['|>', '->', '=>', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '//', '+', '-', '*', '/', '%', '<', '>', '=', '|'],
    symbols: /[=><!~?:&|+\-*\/\^%]+/,
    escapes: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4})/,

    tokenizer: {
      root: [
        [/\/\/.*$/, 'comment'],
        [/#.*$/, 'comment'],
        [/\/\*/, 'comment', '@comment'],
        [/!\{/, { token: 'annotation.effect', bracket: '@open', next: '@effectBlock' }],
        [/(\b(?:tich|miyo)\s+)([\p{L}_][\p{L}\p{M}\p{N}_]*)/u, ['keyword', 'entity.name.function']],
        [
          /(\b(?:kido|kido_kit|kido_gik|chik_tich)\s+)([\p{L}_][\p{L}\p{M}\p{N}_]*)/u,
          ['keyword', 'type.identifier'],
        ],
        [/&!/, 'keyword.ownership'],
        [/[\^&]/, 'keyword.ownership'],
        [/@[a-zA-Z_][a-zA-Z0-9_]*/, 'support.module'],
        [
          /[\p{L}_][\p{L}\p{M}\p{N}_]*/u,
          {
            cases: {
              '@keywords': 'keyword',
              '@types': 'type.identifier',
              '@wordOperators': 'keyword.operator',
              '@constructors': 'type.constructor',
              '@literals': 'constant.language',
              '@builtins': 'support.function',
              '@default': 'identifier',
            },
          },
        ],
        [/[ \t\r\n]+/, 'white'],
        [/\d[\d_]*\.\d[\d_]*/, 'number.float'],
        [/\d[\d_]*/, 'number'],
        [/"([^"\\]|\\.)*$/, 'string.invalid'],
        [/"/, { token: 'string.quote', bracket: '@open', next: '@string' }],
        [/[{}()\[\]]/, '@brackets'],
        [/[.,:;]/, 'delimiter'],
        [/\|>|->|=>|==|!=|<=|>=|\+=|-=|\*=|\/=|\/\//, 'operator'],
        [
          /@symbols/,
          {
            cases: {
              '@operators': 'operator',
              '@default': '',
            },
          },
        ],
      ],

      comment: [
        [/[^/*]+/, 'comment'],
        [/\*\//, 'comment', '@pop'],
        [/[/*]/, 'comment'],
      ],

      effectBlock: [
        [/\}/, { token: 'annotation.effect', bracket: '@close', next: '@pop' }],
        [
          /[\p{L}_][\p{L}\p{M}\p{N}_]*/u,
          {
            cases: {
              '@effects': 'annotation.effect',
              '@default': 'identifier',
            },
          },
        ],
        [/[, \t]+/, 'white'],
      ],

      string: [
        [/[^\\"]+/, 'string'],
        [/@escapes/, 'string.escape'],
        [/\\./, 'string.escape.invalid'],
        [/"/, { token: 'string.quote', bracket: '@close', next: '@pop' }],
      ],
    },
  };

  var ABUYA_SNIPPETS = [
    {
      label: 'tich',
      detail: 'tich — Chiko tich (function)',
      documentation: 'Chiko tich gi nying’, parameters, gi duoko (dok).',
      insertText: ['tich ${1:nying}(${2:a, b}):', '    ${3:dok ${4:a + b}}'].join('\n'),
    },
    {
      label: 'tich-kit',
      detail: 'tich[T] — Tich gi kit generic',
      documentation: 'Chiko tich ma nigi kit ma ok ochuno gi generic [T].',
      insertText: ['tich ${1:romo}[${2:T}](${3:x}: ${2:T}) -> ${2:T}:', '    dok ${3:x}'].join('\n'),
    },
    {
      label: 'tich_machiegni',
      detail: 'tich_machiegni — Tich machiegni (async/await)',
      documentation: 'Chiko tich mar async ma iromo rito gi rit_nyaka.',
      insertText: [
        'tich_machiegni tich ${1:kwan_bor}(${2:n}):',
        '    dok ${2:n} * 2',
        '',
        'ket ${3:duoko} = rit_nyaka ${1:kwan_bor}(${4:21})',
      ].join('\n'),
    },
    {
      label: 'ket',
      detail: 'ket — Keto gi manyien',
      documentation: 'Keto gi ma nyalo lokore.',
      insertText: 'ket ${1:nying} = ${2:nengo}',
    },
    {
      label: 'chik',
      detail: 'chik — Chik mosiko',
      documentation: 'Keto chik ma ok lokre.',
      insertText: 'chik ${1:NYING} = ${2:nengo}',
    },
    {
      label: 'nyis',
      detail: 'nyis — Nyiso e skrin',
      documentation: 'Nyiso nengo e skrin.',
      insertText: 'nyis ${1:"Ber, Abuya!"}',
    },
    {
      label: 'ka-to',
      detail: 'ka / to — Pimo mar yo ariyo',
      documentation: 'Ka pim en adier tim blok mokwongo, nono tim to:.',
      insertText: ['ka ${1:higa moloyo 18}:', '    ${2:nyis "Madichiel"}', 'to:', '    ${3:nyis "Matin"}'].join('\n'),
    },
    {
      label: 'kinde',
      detail: 'kinde — Luor mar kinde (while)',
      documentation: 'Nwoyo blok kinde ma pim podi en adier.',
      insertText: [
        'ket ${1:i} = 0',
        'kinde ${1:i} < ${2:5}:',
        '    ${3:nyis ${1:i}}',
        '    ${1:i} = ${1:i} + 1',
      ].join('\n'),
    },
    {
      label: 'kendo',
      detail: 'kendo ... sa — Luor ndalo N',
      documentation: 'Nwoyo blok ndalo ma ochan.',
      insertText: ['kendo ${1:5} sa:', '    ${2:nyis "Ber"}'].join('\n'),
    },
    {
      label: 'kuom',
      detail: 'kuom ... e — Luor e gik (for-each)',
      documentation: 'Luoro kuom gi ka gi e i jolist, wach, kata mep.',
      insertText: ['kuom ${1:gi} e ${2:jolist}:', '    ${3:nyis ${1:gi}}'].join('\n'),
    },
    {
      label: 'kuom-tong',
      detail: 'kuom ... e tong(...) — Luor mar namba',
      documentation: 'Luoro koa 0 nyaka N - 1 gi tong().',
      insertText: ['kuom ${1:i} e tong(${2:5}):', '    ${3:nyis ${1:i}}'].join('\n'),
    },
    {
      label: 'tem-kawo',
      detail: 'tem / kawo / gikone — Mako ketho',
      documentation: 'Temo kod gi mako ketho e Dholuo.',
      insertText: [
        'tem:',
        '    ${1:chiw "ketho moro"}',
        'kawo ${2:err}:',
        '    nyis ${2:err}',
        'gikone:',
        '    nyis "Orumo"',
      ].join('\n'),
    },
    {
      label: 'kel',
      detail: 'kel ... kaka — Kelo modul',
      documentation: 'Kelo modul mar stdlib (@math, @bio, @linalg, @ml, @test) kata fayil .abu.',
      insertText: 'kel "${1:@math}" kaka ${2:math}',
    },
    {
      label: 'kido_gik',
      detail: 'kido_gik — Loso kit gi (class)',
      documentation: 'Chiko kido_gik gi init gi tichene.',
      insertText: [
        'kido_gik ${1:Ngato}:',
        '    tich init(self, ${2:nying}):',
        '        self.${2:nying} = ${2:nying}',
        '',
        '    tich ${3:mos}(self):',
        '        dok "Ber, " + self.${2:nying}',
      ].join('\n'),
    },
    {
      label: 'pimo',
      detail: 'pimo / kaka_ni — Pimo kit gik (match)',
      documentation: 'Pimo nengo gi kaka_ni mopogore.',
      insertText: [
        'pimo ${1:nengo}:',
        '    kaka_ni ${2:1}:',
        '        ${3:nyis "achiel"}',
        '    kaka_ni _:',
        '        ${4:nyis "moro"}',
      ].join('\n'),
    },
    {
      label: 'pim',
      detail: 'tich pim_... — Tich mar pimo (test)',
      documentation: 'Chiko pimo ma iringo gi @test.',
      insertText: ['tich pim_${1:tich}():', '    test.assert_eq(${2:nengo}, ${3:duoko})'].join('\n'),
    },
  ];

  function collectModelContext(text) {
    var imports = {};
    var vars = [];
    var seen = {};
    var lines = text.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var impM = /^\s*kel\s+"(@[a-z_]+)"\s+kaka\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(line);
      if (impM) {
        imports[impM[2]] = impM[1];
      }
      var declM = /^\s*(?:ket|chik|tich|tich_machiegni\s+tich|kido_gik|chik_tich)\s+([\p{L}_][\p{L}\p{N}_]*)/u.exec(line);
      if (declM && !seen[declM[1]]) {
        seen[declM[1]] = true;
        vars.push(declM[1]);
      }
    }
    return { imports: imports, vars: vars };
  }

  var registered = false;

  function registerAbuyaMonaco(monaco) {
    if (!monaco || !monaco.languages) return;
    if (registered) return;
    registered = true;

    monaco.languages.register({
      id: 'abuya',
      extensions: ['.abu', '.aby'],
      aliases: ['Abuya', 'abuya'],
    });

    monaco.languages.setLanguageConfiguration('abuya', ABUYA_LANGUAGE_CONFIGURATION);
    monaco.languages.setMonarchTokensProvider('abuya', ABUYA_MONARCH_LANGUAGE);

    if (monaco.editor && monaco.editor.defineTheme) {
      monaco.editor.defineTheme('abuya-light', {
        base: 'vs',
        inherit: true,
        rules: [
          { token: 'keyword', foreground: '6d28d9', fontStyle: 'bold' },
          { token: 'keyword.operator', foreground: '0284c7', fontStyle: 'bold' },
          { token: 'keyword.ownership', foreground: '0f766e', fontStyle: 'bold' },
          { token: 'annotation.effect', foreground: '0369a1', fontStyle: 'bold' },
          { token: 'operator', foreground: '0284c7' },
          { token: 'constant.language', foreground: '0284c7', fontStyle: 'bold' },
          { token: 'support.function', foreground: '0f766e' },
          { token: 'support.module', foreground: '6d28d9' },
          { token: 'entity.name.function', foreground: '1d4ed8' },
          { token: 'type.identifier', foreground: 'b45309', fontStyle: 'bold' },
          { token: 'type.constructor', foreground: 'be185d', fontStyle: 'bold' },
          { token: 'string', foreground: '15803d' },
          { token: 'number', foreground: 'c2410c' },
          { token: 'number.float', foreground: 'c2410c' },
          { token: 'comment', foreground: '64748b', fontStyle: 'italic' },
        ],
        colors: {
          'editor.background': '#f8fafc',
          'editor.lineHighlightBackground': '#f1f5f9',
        },
      });
    }

    monaco.languages.registerHoverProvider('abuya', {
      provideHover: function (model, position) {
        var word = model.getWordAtPosition(position);
        if (!word) return null;
        var w = word.word;
        var entry = KEYWORD_DOCS[w] || BUILTIN_DOCS[w];
        if (!entry) return null;
        return {
          range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
          contents: [
            { value: '**' + entry[0] + '**' },
            { value: entry[1] },
          ],
        };
      },
    });

    monaco.languages.registerCompletionItemProvider('abuya', {
      triggerCharacters: ['.', '@', '"'],
      provideCompletionItems: function (model, position) {
        var linePrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
        var ctx = collectModelContext(model.getValue());
        var word = model.getWordUntilPosition(position);
        var range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };

        // Member completion after <alias>.
        var dotMatch = /([\p{L}_][\p{L}\p{N}_]*)\.([\p{L}\p{N}_]*)$/u.exec(linePrefix);
        if (dotMatch) {
          var alias = dotMatch[1];
          var modPath = ctx.imports[alias];
          if (!modPath && STDLIB_MEMBERS['@' + alias]) {
            modPath = '@' + alias;
          }
          var members = modPath ? STDLIB_MEMBERS[modPath] : null;
          if (members) {
            return {
              suggestions: members.map(function (m) {
                var isConst = m.kind === 'Constant';
                return {
                  label: m.name,
                  kind: isConst ? monaco.languages.CompletionItemKind.Constant : monaco.languages.CompletionItemKind.Method,
                  insertText: m.snippet,
                  insertTextRules: isConst ? undefined : monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                  detail: modPath + ' — ' + m.detail,
                  documentation: m.doc,
                  sortText: '0_' + m.name,
                  range: range,
                };
              }),
            };
          }
        }

        // Module path completion inside quotes after kel "
        if (/kel\s+"@?[\w]*$/.test(linePrefix)) {
          return {
            suggestions: ABUYA_STDLIB_MODULES.map(function (mod) {
              return {
                label: mod,
                kind: monaco.languages.CompletionItemKind.Module,
                insertText: mod,
                detail: 'Modul mar Abuya (' + (STDLIB_MEMBERS[mod] ? STDLIB_MEMBERS[mod].length + ' tiche' : '') + ')',
                sortText: '0_' + mod,
                range: {
                  startLineNumber: position.lineNumber,
                  endLineNumber: position.lineNumber,
                  startColumn: linePrefix.lastIndexOf('"') + 2,
                  endColumn: position.column,
                },
              };
            }),
          };
        }

        var suggestions = [];

        for (var i = 0; i < ABUYA_SNIPPETS.length; i++) {
          var s = ABUYA_SNIPPETS[i];
          suggestions.push({
            label: s.label,
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertText: s.insertText,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: s.detail,
            documentation: s.documentation,
            sortText: '0_' + s.label,
            range: range,
          });
        }

        for (var k = 0; k < ABUYA_KEYWORDS.length; k++) {
          var kw = ABUYA_KEYWORDS[k];
          var kdoc = KEYWORD_DOCS[kw];
          suggestions.push({
            label: kw,
            kind: monaco.languages.CompletionItemKind.Keyword,
            insertText: kw,
            detail: kdoc ? kdoc[0] : 'Wach maduong’ mar Abuya',
            documentation: kdoc ? kdoc[1] : undefined,
            sortText: '1_' + kw,
            range: range,
          });
        }

        for (var o = 0; o < ABUYA_WORD_OPERATORS.length; o++) {
          var op = ABUYA_WORD_OPERATORS[o];
          var odoc = KEYWORD_DOCS[op];
          suggestions.push({
            label: op,
            kind: monaco.languages.CompletionItemKind.Operator,
            insertText: op,
            detail: odoc ? odoc[0] : 'Alama mar paro',
            documentation: odoc ? odoc[1] : undefined,
            sortText: '1_' + op,
            range: range,
          });
        }

        for (var l = 0; l < ABUYA_LITERALS.length; l++) {
          var lit = ABUYA_LITERALS[l];
          var ldoc = KEYWORD_DOCS[lit];
          suggestions.push({
            label: lit,
            kind: monaco.languages.CompletionItemKind.Constant,
            insertText: lit,
            detail: ldoc ? ldoc[0] : 'Nengo mosiko mar Abuya',
            documentation: ldoc ? ldoc[1] : undefined,
            sortText: '1_' + lit,
            range: range,
          });
        }

        for (var t = 0; t < ABUYA_TYPES.length; t++) {
          suggestions.push({
            label: ABUYA_TYPES[t],
            kind: monaco.languages.CompletionItemKind.TypeParameter,
            insertText: ABUYA_TYPES[t],
            detail: 'Kido mar nengo (Dholuo type)',
            sortText: '2_' + ABUYA_TYPES[t],
            range: range,
          });
        }

        for (var b = 0; b < ABUYA_BUILTINS.length; b++) {
          var bn = ABUYA_BUILTINS[b];
          var bdoc = BUILTIN_DOCS[bn];
          suggestions.push({
            label: bn,
            kind: monaco.languages.CompletionItemKind.Function,
            insertText: bn + '($1)',
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: bdoc ? bdoc[0] + ' — Tich mar pij' : 'Tich mar pij e Abuya',
            documentation: bdoc ? bdoc[1] : undefined,
            sortText: '2_' + bn,
            range: range,
          });
        }

        for (var v = 0; v < ctx.vars.length; v++) {
          suggestions.push({
            label: ctx.vars[v],
            kind: monaco.languages.CompletionItemKind.Variable,
            insertText: ctx.vars[v],
            detail: 'Nying’ moseket e fayil ni',
            sortText: '3_' + ctx.vars[v],
            range: range,
          });
        }

        for (var m = 0; m < ABUYA_STDLIB_MODULES.length; m++) {
          suggestions.push({
            label: ABUYA_STDLIB_MODULES[m],
            kind: monaco.languages.CompletionItemKind.Module,
            insertText: ABUYA_STDLIB_MODULES[m],
            detail: 'Kelo mar Abuya (stdlib)',
            sortText: '4_' + ABUYA_STDLIB_MODULES[m],
            range: range,
          });
        }

        return { suggestions: suggestions };
      },
    });
  }

  return {
    ABUYA_KEYWORDS: ABUYA_KEYWORDS,
    ABUYA_TYPES: ABUYA_TYPES,
    ABUYA_WORD_OPERATORS: ABUYA_WORD_OPERATORS,
    ABUYA_LITERALS: ABUYA_LITERALS,
    ABUYA_BUILTINS: ABUYA_BUILTINS,
    ABUYA_STDLIB_MODULES: ABUYA_STDLIB_MODULES,
    STDLIB_MEMBERS: STDLIB_MEMBERS,
    ABUYA_LANGUAGE_CONFIGURATION: ABUYA_LANGUAGE_CONFIGURATION,
    ABUYA_MONARCH_LANGUAGE: ABUYA_MONARCH_LANGUAGE,
    ABUYA_SNIPPETS: ABUYA_SNIPPETS,
    registerAbuyaMonaco: registerAbuyaMonaco,
  };
});
