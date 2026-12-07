import json, re, unicodedata
from collections import namedtuple
from pathlib import Path
from .errors import AbuyaError

VOCAB_PATH = Path(__file__).resolve().parent.parent / "terminology" / "vocabulary.json"
Tok = namedtuple("Tok", "type value line col")
I64_MAX = 2**63 - 1

def load_vocabulary(path=None):
    """Return {surface form -> concept}. Aliases allowed; ambiguous forms rejected."""
    data = json.loads(Path(path or VOCAB_PATH).read_text(encoding="utf-8"))
    table = {}
    for e in data["entries"]:
        for form in [e["dholuo_term"]] + e.get("aliases", []):
            form = unicodedata.normalize("NFC", form)
            if form in table and table[form] != e["concept"]:
                raise ValueError(f"ambiguous term {form!r}: {table[form]} vs {e['concept']}")
            table[form] = e["concept"]
    return table

def load_builtins(path=None):
    data = json.loads(Path(path or VOCAB_PATH).read_text(encoding="utf-8"))
    return {b["concept"]: (b["dholuo_term"], tuple(b["arity"]) if isinstance(b["arity"], list) else (b["arity"], b["arity"])) for b in data.get("builtins", [])}

TOKEN_RE = re.compile(r'''
 (?P<ws>[ ]+)
|(?P<comment>\#.*)
|(?P<num>\d+\.\d+|\d+)
|(?P<str>"(?:[^"\\\n]|\\.)*")
|(?P<id>[^\W\d]\w*)
|(?P<op>==|!=|<=|>=|//|[+\-*/%()\[\]{}.<>=,:])
''', re.X)
ESC = {"n": "\n", "t": "\t", '"': '"', "\\": "\\"}

def _unescape(body, ln, col):
    out, i = [], 0
    while i < len(body):
        if body[i] == "\\":
            i += 1
            if body[i] not in ESC:
                raise AbuyaError("lexical", f"invalid escape '\\{body[i]}'", ln, col + i)
            out.append(ESC[body[i]])
        else:
            out.append(body[i])
        i += 1
    return "".join(out)

def tokenize(src, vocab=None):
    vocab = vocab if vocab is not None else load_vocabulary()
    src = unicodedata.normalize("NFC", src)
    toks, indents = [], [0]
    lines = src.split("\n")
    for ln, raw in enumerate(lines, 1):
        line = raw.rstrip("\r")
        lead = line[: len(line) - len(line.lstrip(" \t"))]
        if "\t" in lead:
            raise AbuyaError("lexical", "tabs are not allowed for indentation; use spaces", ln, 1)
        body = line.lstrip(" ")
        if not body.strip() or body.startswith("#"):
            continue
        ind = len(lead)
        if ind > indents[-1]:
            indents.append(ind); toks.append(Tok("INDENT", None, ln, 1))
        else:
            while ind < indents[-1]:
                indents.pop(); toks.append(Tok("DEDENT", None, ln, 1))
            if ind != indents[-1]:
                raise AbuyaError("lexical", "inconsistent indentation", ln, 1)
        pos = ind
        while pos < len(line):
            m = TOKEN_RE.match(line, pos)
            col = pos + 1
            if not m:
                if line[pos] == '"':
                    raise AbuyaError("lexical", "unterminated string", ln, col)
                raise AbuyaError("lexical", f"unexpected character {line[pos]!r}", ln, col)
            kind, text = m.lastgroup, m.group()
            pos = m.end()
            if kind in ("ws", "comment"):
                continue
            if kind == "num":
                val = float(text) if "." in text else int(text)
                if isinstance(val, int) and val > I64_MAX:
                    raise AbuyaError("lexical", "integer literal too large (max 2^63-1)", ln, col)
                toks.append(Tok("NUM", val, ln, col))
            elif kind == "str":
                toks.append(Tok("STR", _unescape(text[1:-1], ln, col), ln, col))
            elif kind == "id":
                concept = vocab.get(text)
                if concept == "gt":
                    toks.append(Tok("OP", ">", ln, col))
                elif concept:
                    toks.append(Tok("KW", concept, ln, col))
                else:
                    toks.append(Tok("ID", text, ln, col))
            else:
                toks.append(Tok("OP", text, ln, col))
        toks.append(Tok("NL", None, ln, len(line) + 1))
    while len(indents) > 1:
        indents.pop(); toks.append(Tok("DEDENT", None, len(lines), 1))
    toks.append(Tok("EOF", None, len(lines) + 1, 1))
    return toks
