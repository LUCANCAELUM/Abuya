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
          pattern: /^"@(?:math|stats|string|json|bio|linalg|ml|fs|sqlite|net|test)"$/,
          alias: 'symbol',
        },
        escape: /\\[nt"\\]/,
      },
    },
    'class-name': {
      pattern: /(\b(?:PENDING_CLASS|PENDING_INTERFACE)\s+)[A-Za-z_\u00C0-\u024F][\w\u00C0-\u024F]*/,
      lookbehind: true,
    },
    'function-definition': {
      pattern: /(\btich\s+)[A-Za-z_\u00C0-\u024F][\w\u00C0-\u024F]*/,
      lookbehind: true,
      alias: 'function',
    },
    // Dholuo-inspired keywords & temporary PENDING_* placeholders
    keyword: /\b(?:ket|chik|nyis|ka|to|kinde|kendo|sa|tich|dok|wuok|dhi_nyime|kuom|e|tem|kawo|chiw|kel|kaka|gikone|pimo|kaka_ni|kido_gik|chik_tich|PENDING_FINALLY|PENDING_MATCH|PENDING_CASE|PENDING_CLASS|PENDING_INTERFACE)\b/,
    // Dholuo boolean literals (adier = true, miriambo = false)
    boolean: /\b(?:adier|miriambo)\b/,
    // Dholuo null literal (onge = null)
    null: {
      pattern: /\bonge\b/,
      alias: 'constant',
    },
    // Built-in functions
    builtin: /\b(?:kwan|medi|tong|wach|nigi|kit_gi|lok_wach|lok_namba|lok_ratong|lok_adier|duong_mar|matin_moloyo|maduong_moloyo|riwo_kwan|chan_maber|lok_chien|kwan_achiel|riwo_ariyo|kido_ndiko|namba_ndiko|PENDING_SET|PENDING_SPAWN|PENDING_JOIN|PENDING_CHAN|PENDING_SEND|PENDING_RECV|PENDING_CLOSE|PENDING_IMPLEMENTS)\b/,
    function: /\b[A-Za-z_\u00C0-\u024F][\w\u00C0-\u024F]*(?=\s*\()/,
    number: /\b\d+(?:\.\d+)?\b/,
    // Dholuo word operators (kod = and, kata = or, ok = not, moloyo = >) and symbolic operators
    operator: /\b(?:kod|kata|ok|moloyo)\b|==|!=|<=|>=|\/\/|[+\-*/%<>=]/,
    punctuation: /[()[\]{}.,:]/,
  };

  Prism.languages.abuya = abuyaGrammar;
  Prism.languages.abu = abuyaGrammar;
});
