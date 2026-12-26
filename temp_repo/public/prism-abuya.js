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
    comment: [
      {
        pattern: /\/\*[\s\S]*?\*\//,
        greedy: true,
      },
      {
        pattern: /(?:\/\/|#).*/,
        greedy: true,
      },
    ],
    string: {
      pattern: /"(?:[^"\\\r\n]|\\.)*"/,
      greedy: true,
      inside: {
        'stdlib-module': {
          pattern: /^"@(?:math|stats|string|json|bio|linalg|ml|gpu|node|arch|fs|sqlite|net|test)"$/,
          alias: 'symbol',
        },
        escape: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4})/,
      },
    },
    annotation: {
      pattern: /!\{[^}]*\}/,
      alias: 'symbol',
    },
    'class-name': [
      {
        pattern: /(\b(?:kido|kido_kit|kido_gik|chik_tich)\s+)[A-Za-z_\u00C0-\u024F][\w\u00C0-\u024F]*/,
        lookbehind: true,
      },
      /\b(?:Namba8|Namba16|Namba32|Namba64|Namba128|Kwan8|Kwan16|Kwan32|Kwan64|Kwan128|Ratong32|Ratong64|AdierMiriambo|Nukta|Wach|Onge|OkBi|Chok|Ngado|Chan|KarLoko|Kanyakla|Riw|Yiero|Duoko|Aora|Jatich|KanoGik|Neno|WangNeno|MbuiDuoko|KanyoKar|PimSim|RiekoVekta|Yie|Ketho|Nitie|namba_lilo|ratong|wach|adier_miriambo|jolist|mep|kanyakla)\b/,
    ],
    'function-definition': {
      pattern: /(\b(?:tich|miyo)\s+)[A-Za-z_\u00C0-\u024F][\w\u00C0-\u024F]*/,
      lookbehind: true,
      alias: 'function',
    },
    // Dholuo keywords & +ATR/-ATR variants
    keyword: /\b(?:ket|chik|nyis|nyiso|nyîso|nyïso|ka|to|to_ka|kinde|kendo|sa|tich|tich_machiegni|rit_nyaka|dok|dwoko|dwôko|dwɔkɔ|miyo|mîyo|mïyo|wuok|dhi_nyime|kuom|chwech|chwêch|chwɛch|e|tem|kawo|chiw|chiw_achiel|chiw_oko|kel|kaka|gikone|pimo|kaka_ni|kido|kido_kit|kido_gik|chik_tich)\b/,
    // Dholuo boolean literals (adiera/adier = true, miriambo = false)
    boolean: /\b(?:adiera|adier|miriambo)\b/,
    // Dholuo null literal (onge = null)
    null: {
      pattern: /\bonge\b/,
      alias: 'constant',
    },
    // Built-in functions
    builtin: /\b(?:nyis_luor|lany_piny|gol_piny|kar_wach|neno_skirin|neno_wach|neno_kad|neno_pimo|sim_nyis_ot|sim_betri|kanyo_ket|kanyo_yud|mbui_yo|rieko_machiegni|kwan|medi|tong|wach|nigi|kit_gi|lok_wach|lok_namba|lok_ratong|lok_adier|duong_mar|matin_moloyo|maduong_moloyo|riwo_kwan|chan_maber|lok_chien|kwan_achiel|riwo_ariyo|kido_ndiko|namba_ndiko|kanyakla|chwech|yiero|loko_gi|kaw|chok|cwako_tich|riwo_tich|yo_oro|or_e_yo|yud_e_yo|lor_yo|ja_tich|or_ni|yud_ka|kit_dwol|luwo_chik_mar|kiful_tich)\b/,
    function: /\b[A-Za-z_\u00C0-\u024F][\w\u00C0-\u024F]*(?=\s*\()/,
    number: /\b\d[\d_]*(?:\.\d[\d_]*)?\b/,
    // Dholuo word operators (kod = and, kata = or, ok = not, moloyo = >), ownership sigils, and symbolic operators
    operator: /\b(?:kod|kata|ok|moloyo)\b|&!|\|>|->|=>|==|!=|<=|>=|\+=|-=|\*=|\/=|\/\/|[\^&+\-*/%<>=|]/,
    punctuation: /[()[\]{}.,:;]/,
  };

  Prism.languages.abuya = abuyaGrammar;
  Prism.languages.abu = abuyaGrammar;
  Prism.languages.aby = abuyaGrammar;
});
