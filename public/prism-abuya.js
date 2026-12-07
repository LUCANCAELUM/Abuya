/**
 * PrismJS syntax highlighting configuration for Abuya (.abu)
 * Derived from terminology/vocabulary.json (Dholuo-inspired keywords, operators, literals, and builtins).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory;
  }
  if (root && root.Prism) {
    factory(root.Prism);
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function registerAbuya(Prism) {
  if (!Prism || !Prism.languages) return;

  var abuyaGrammar = {
    comment: {
      pattern: /#.*/,
      greedy: true,
    },
    string: {
      pattern: /"(?:[^"\\\r\n]|\\.)*"/,
      greedy: true,
      inside: {
        'stdlib-module': {
          pattern: /^"@(?:math|stats|string|json|bio|linalg|ml|gpu|node|arch|fs|sqlite|net|test)"$/,
          alias: 'symbol',
        },
        escape: /\\[nt"\\]/,
      },
    },
    'class-name': {
      pattern: /(\b(?:kido_gik|chik_tich)\s+)[A-Za-z_\u00C0-\u024F][\w\u00C0-\u024F]*/,
      lookbehind: true,
    },
    'function-definition': {
      pattern: /(\btich\s+)[A-Za-z_\u00C0-\u024F][\w\u00C0-\u024F]*/,
      lookbehind: true,
      alias: 'function',
    },
    // Dholuo keywords
    keyword: /\b(?:ket|chik|nyis|ka|nyiso|to|kinde|kendo|sa|tich|tich_machiegni|rit_nyaka|dok|miyo|wuok|dhi_nyime|kuom|dwoko|chwech|e|tem|kawo|chiw|kel|kaka|gikone|pimo|kaka_ni|kido_gik|chik_tich|namba_lilo|ratong|wach|adier_miriambo|jolist|mep)\b/,
    // Dholuo boolean literals (adier = true, miriambo = false)
    boolean: /\b(?:adier|miriambo)\b/,
    // Dholuo null literal (onge = null)
    null: {
      pattern: /\bonge\b/,
      alias: 'constant',
    },
    // Built-in functions
    builtin: /\b(?:kwan|medi|tong|wach|nigi|kit_gi|lok_wach|lok_namba|lok_ratong|lok_adier|duong_mar|matin_moloyo|maduong_moloyo|riwo_kwan|chan_maber|lok_chien|kwan_achiel|riwo_ariyo|kido_ndiko|namba_ndiko|kanyakla|chwech|yiero|loko_gi|kaw|chok|cwako_tich|riwo_tich|yo_oro|or_e_yo|yud_e_yo|lor_yo|ja_tich|or_ni|yud_ka|kit_dwol|luwo_chik_mar|kiful_tich)\b/,
    function: /\b[A-Za-z_\u00C0-\u024F][\w\u00C0-\u024F]*(?=\s*\()/,
    number: /\b\d+(?:\.\d+)?\b/,
    // Dholuo word operators (kod = and, kata = or, ok = not, moloyo = >) and symbolic operators
    operator: /\b(?:kod|kata|ok|moloyo)\b|\|>|->|==|!=|<=|>=|\/\/|[+\-*/%<>=]/,
    punctuation: /[()[\]{}.,:]/,
  };

  Prism.languages.abuya = abuyaGrammar;
  Prism.languages.abu = abuyaGrammar;
});
