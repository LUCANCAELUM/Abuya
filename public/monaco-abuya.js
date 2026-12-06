/**
 * Monaco Editor configuration and Dholuo code snippets for Abuya (.abu)
 * Keywords, literals, operators, and built-ins align with terminology/vocabulary.json.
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
    'kinde',
    'kendo',
    'sa',
    'tich',
    'dok',
    'wuok',
    'dhi_nyime',
    'kuom',
    'e',
    'tem',
    'kawo',
    'chiw',
    'kel',
    'kaka',
    'PENDING_FINALLY',
    'gikone',
    'PENDING_MATCH',
    'pimo',
    'PENDING_CASE',
    'kaka_ni',
    'PENDING_CLASS',
    'kido_gik',
    'PENDING_INTERFACE',
    'chik_tich',
  ];

  var ABUYA_WORD_OPERATORS = ['kod', 'kata', 'ok', 'moloyo'];

  var ABUYA_LITERALS = ['adier', 'miriambo', 'onge'];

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
    'PENDING_SET',
    'PENDING_SPAWN',
    'PENDING_JOIN',
    'PENDING_CHAN',
    'PENDING_SEND',
    'PENDING_RECV',
    'PENDING_CLOSE',
    'PENDING_IMPLEMENTS',
  ];

  var ABUYA_STDLIB_MODULES = [
    '@math',
    '@stats',
    '@string',
    '@json',
    '@bio',
    '@linalg',
    '@ml',
    '@fs',
    '@sqlite',
    '@net',
    '@test',
  ];

  var ABUYA_LANGUAGE_CONFIGURATION = {
    comments: {
      lineComment: '#',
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
      increaseIndentPattern: /^.*:\s*(?:#.*)?$/,
      decreaseIndentPattern: /^\s*(?:to|kawo|PENDING_FINALLY)\b.*:\s*(?:#.*)?$/,
    },
    wordPattern: /[\p{L}_][\p{L}\p{N}_]*/u,
  };

  var ABUYA_MONARCH_LANGUAGE = {
    defaultToken: '',
    tokenPostfix: '.abuya',
    keywords: ABUYA_KEYWORDS,
    wordOperators: ABUYA_WORD_OPERATORS,
    literals: ABUYA_LITERALS,
    builtins: ABUYA_BUILTINS,
    operators: ['==', '!=', '<=', '>=', '//', '+', '-', '*', '/', '%', '<', '>', '='],
    symbols: /[=><!~?:&|+\-*\/\^%]+/,
    escapes: /\\(?:[nt"\\])/,

    tokenizer: {
      root: [
        // Comments
        [/#.*$/, 'comment'],

        // Function definition name after `tich`
        [/(\btich\s+)([\p{L}_][\p{L}\p{N}_]*)/u, ['keyword', 'entity.name.function']],

        // Class/Interface definition name after `PENDING_CLASS` / `PENDING_INTERFACE`
        [
          /(\b(?:PENDING_CLASS|PENDING_INTERFACE)\s+)([\p{L}_][\p{L}\p{N}_]*)/u,
          ['keyword', 'type.identifier'],
        ],

        // Identifiers, keywords, word operators, literals, builtins
        [
          /[\p{L}_][\p{L}\p{N}_]*/u,
          {
            cases: {
              '@keywords': 'keyword',
              '@wordOperators': 'keyword.operator',
              '@literals': 'constant.language',
              '@builtins': 'support.function',
              '@default': 'identifier',
            },
          },
        ],

        // Whitespace
        [/[ \t\r\n]+/, 'white'],

        // Numbers (float before int)
        [/\d+\.\d+/, 'number.float'],
        [/\d+/, 'number'],

        // Strings
        [/"([^"\\]|\\.)*$/, 'string.invalid'],
        [/"/, { token: 'string.quote', bracket: '@open', next: '@string' }],

        // Delimiters and operators
        [/[{}()\[\]]/, '@brackets'],
        [/[.,:]/, 'delimiter'],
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
      detail: 'Function definition (Dholuo: work/task)',
      documentation: 'Declare a function with parameters and a return statement (dok).',
      insertText: ['tich ${1:name}(${2:a, b}):', '    ${3:dok ${4:a + b}}'].join('\n'),
    },
    {
      label: 'tich-rec',
      detail: 'Recursive function definition',
      documentation: 'Declare a recursive function with a base case conditional (ka / dok).',
      insertText: [
        'tich ${1:fact}(${2:n}):',
        '    ka ${2:n} <= 1:',
        '        dok 1',
        '    dok ${2:n} * ${1:fact}(${2:n} - 1)',
      ].join('\n'),
    },
    {
      label: 'ket',
      detail: 'Variable declaration (let)',
      documentation: 'Declare a mutable variable.',
      insertText: 'ket ${1:name} = ${2:value}',
    },
    {
      label: 'chik',
      detail: 'Constant declaration (const)',
      documentation: 'Declare an immutable constant.',
      insertText: 'chik ${1:NAME} = ${2:value}',
    },
    {
      label: 'nyis',
      detail: 'Print statement (show/tell)',
      documentation: 'Display one or more values to output.',
      insertText: 'nyis ${1:"Hello, Abuya!"}',
    },
    {
      label: 'ka',
      detail: 'If conditional',
      documentation: 'Execute a block when a boolean condition holds.',
      insertText: ['ka ${1:condition}:', '    ${2:nyis "ok"}'].join('\n'),
    },
    {
      label: 'ka-to',
      detail: 'If / else conditional',
      documentation: 'Branch between two blocks using ka (if) and to (else).',
      insertText: ['ka ${1:higa moloyo 18}:', '    ${2:nyis "Adult"}', 'to:', '    ${3:nyis "Minor"}'].join('\n'),
    },
    {
      label: 'kinde',
      detail: 'While loop',
      documentation: 'Repeat a block while a boolean condition remains true (adier).',
      insertText: [
        'ket ${1:i} = 0',
        'kinde ${1:i} < ${2:5}:',
        '    ${3:nyis ${1:i}}',
        '    ${1:i} = ${1:i} + 1',
      ].join('\n'),
    },
    {
      label: 'kendo',
      detail: 'Repeat N times loop (kendo ... sa)',
      documentation: 'Repeat a block a fixed number of times.',
      insertText: ['kendo ${1:5} sa:', '    ${2:nyis "Hello"}'].join('\n'),
    },
    {
      label: 'kuom',
      detail: 'For-each loop (kuom ... e)',
      documentation: 'Iterate over items in a list, string, tuple, map, or set.',
      insertText: ['kuom ${1:item} e ${2:items}:', '    ${3:nyis ${1:item}}'].join('\n'),
    },
    {
      label: 'kuom-tong',
      detail: 'For-range loop (kuom ... e tong(...))',
      documentation: 'Iterate from 0 up to N - 1 using the tong() range built-in.',
      insertText: ['kuom ${1:i} e tong(${2:5}):', '    ${3:nyis ${1:i}}'].join('\n'),
    },
    {
      label: 'tem-kawo',
      detail: 'Try / catch block',
      documentation: 'Handle thrown values (chiw) or runtime errors.',
      insertText: ['tem:', '    ${1:chiw "error"}', 'kawo ${2:err}:', '    nyis ${2:err}'].join('\n'),
    },
    {
      label: 'tem-finally',
      detail: 'Try / catch / finally block',
      documentation: 'Exception handling with cleanup block (PENDING_FINALLY).',
      insertText: [
        'tem:',
        '    ${1:# protected block}',
        'kawo ${2:err}:',
        '    nyis ${2:err}',
        'PENDING_FINALLY:',
        '    ${3:# cleanup}',
      ].join('\n'),
    },
    {
      label: 'kel',
      detail: 'Import module (kel ... kaka)',
      documentation: 'Import a standard library module (e.g. @math) or local .abu file.',
      insertText: 'kel "${1:@math}" kaka ${2:math}',
    },
    {
      label: 'class',
      detail: 'Class definition (PENDING_CLASS)',
      documentation: 'Define a class with an init constructor and methods.',
      insertText: [
        'PENDING_CLASS ${1:Person}:',
        '    tich init(self, ${2:name}):',
        '        self.${2:name} = ${2:name}',
        '',
        '    tich ${3:greet}(self):',
        '        dok "Hello, " + self.${2:name}',
      ].join('\n'),
    },
    {
      label: 'match',
      detail: 'Pattern match (PENDING_MATCH / PENDING_CASE)',
      documentation: 'Match a subject against literal, sequence, or wildcard patterns.',
      insertText: [
        'PENDING_MATCH ${1:value}:',
        '    PENDING_CASE ${2:1}:',
        '        ${3:nyis "one"}',
        '    PENDING_CASE _:',
        '        ${4:nyis "other"}',
      ].join('\n'),
    },
    {
      label: 'test',
      detail: 'Test function (tich test_...)',
      documentation: 'Define an automated test case discovered by the Abuya test runner.',
      insertText: ['tich test_${1:behavior}():', '    test.assert_eq(${2:actual}, ${3:expected})'].join('\n'),
    },
    {
      label: 'pim',
      detail: 'Dholuo test function (tich pim_...)',
      documentation: 'Define an automated test case (Dholuo: pim = measure/test).',
      insertText: ['tich pim_${1:behavior}():', '    test.assert_eq(${2:actual}, ${3:expected})'].join('\n'),
    },
    {
      label: 'assert-eq',
      detail: 'Assert equality (test.assert_eq)',
      documentation: 'Assert that actual equals expected using Abuya structural equality.',
      insertText: 'test.assert_eq(${1:actual}, ${2:expected})',
    },
    {
      label: 'assert-throws',
      detail: 'Assert error thrown (test.assert_throws)',
      documentation: 'Assert that calling a zero-arg tich function throws an error.',
      insertText: [
        'tich ${1:should_fail}():',
        '    ${2:chiw "error"}',
        'test.assert_throws(${1:should_fail}, "${3:error}")',
      ].join('\n'),
    },
  ];

  var registered = false;

  function registerAbuyaMonaco(monaco) {
    if (!monaco || !monaco.languages) return;
    if (registered) return;
    registered = true;

    monaco.languages.register({
      id: 'abuya',
      extensions: ['.abu'],
      aliases: ['Abuya', 'abuya'],
    });

    monaco.languages.setLanguageConfiguration('abuya', ABUYA_LANGUAGE_CONFIGURATION);
    monaco.languages.setMonarchTokensProvider('abuya', ABUYA_MONARCH_LANGUAGE);

    if (monaco.editor && monaco.editor.defineTheme) {
      monaco.editor.defineTheme('abuya-light', {
        base: 'vs',
        inherit: true,
        rules: [
          { token: 'keyword', foreground: '7c3aed', fontStyle: 'bold' },
          { token: 'keyword.operator', foreground: 'be185d', fontStyle: 'bold' },
          { token: 'constant.language', foreground: '0284c7', fontStyle: 'bold' },
          { token: 'support.function', foreground: '0f766e' },
          { token: 'entity.name.function', foreground: '1d4ed8' },
          { token: 'type.identifier', foreground: 'b45309' },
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

    monaco.languages.registerCompletionItemProvider('abuya', {
      provideCompletionItems: function (model, position) {
        var word = model.getWordUntilPosition(position);
        var range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };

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
          suggestions.push({
            label: ABUYA_KEYWORDS[k],
            kind: monaco.languages.CompletionItemKind.Keyword,
            insertText: ABUYA_KEYWORDS[k],
            detail: 'Abuya keyword',
            sortText: '1_' + ABUYA_KEYWORDS[k],
            range: range,
          });
        }

        for (var o = 0; o < ABUYA_WORD_OPERATORS.length; o++) {
          suggestions.push({
            label: ABUYA_WORD_OPERATORS[o],
            kind: monaco.languages.CompletionItemKind.Operator,
            insertText: ABUYA_WORD_OPERATORS[o],
            detail: 'Abuya operator',
            sortText: '1_' + ABUYA_WORD_OPERATORS[o],
            range: range,
          });
        }

        for (var l = 0; l < ABUYA_LITERALS.length; l++) {
          suggestions.push({
            label: ABUYA_LITERALS[l],
            kind: monaco.languages.CompletionItemKind.Constant,
            insertText: ABUYA_LITERALS[l],
            detail: 'Abuya literal',
            sortText: '1_' + ABUYA_LITERALS[l],
            range: range,
          });
        }

        for (var b = 0; b < ABUYA_BUILTINS.length; b++) {
          suggestions.push({
            label: ABUYA_BUILTINS[b],
            kind: monaco.languages.CompletionItemKind.Function,
            insertText: ABUYA_BUILTINS[b] + '($1)',
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: 'Abuya built-in function',
            sortText: '2_' + ABUYA_BUILTINS[b],
            range: range,
          });
        }

        for (var m = 0; m < ABUYA_STDLIB_MODULES.length; m++) {
          suggestions.push({
            label: ABUYA_STDLIB_MODULES[m],
            kind: monaco.languages.CompletionItemKind.Module,
            insertText: ABUYA_STDLIB_MODULES[m],
            detail: 'Abuya standard library module',
            sortText: '3_' + ABUYA_STDLIB_MODULES[m],
            range: range,
          });
        }

        return { suggestions: suggestions };
      },
    });
  }

  return {
    ABUYA_KEYWORDS: ABUYA_KEYWORDS,
    ABUYA_WORD_OPERATORS: ABUYA_WORD_OPERATORS,
    ABUYA_LITERALS: ABUYA_LITERALS,
    ABUYA_BUILTINS: ABUYA_BUILTINS,
    ABUYA_STDLIB_MODULES: ABUYA_STDLIB_MODULES,
    ABUYA_LANGUAGE_CONFIGURATION: ABUYA_LANGUAGE_CONFIGURATION,
    ABUYA_MONARCH_LANGUAGE: ABUYA_MONARCH_LANGUAGE,
    ABUYA_SNIPPETS: ABUYA_SNIPPETS,
    registerAbuyaMonaco: registerAbuyaMonaco,
  };
});
