#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif

#include "abuya_rt.h"

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <process.h>
#define aby_getpid() _getpid()
#else
#include <unistd.h>
#define aby_getpid() ((int)getpid())
#endif

#ifdef ABUYA_HAS_EMBED_COMPILER
#include "abuya_compiler_embed.h"
#endif

/*
 * ABUYA Standalone Native Register VM & Independent CLI (v0.2.0-dholuo)
 * Executes binary .abyc bytecode modules natively in C99 AND drives the
 * self-hosted pure Dholuo compiler (stage2.abyc) with zero Node.js/Python.
 */

typedef enum {
    OP_LOAD_CONST = 0,
    OP_COPY,
    OP_MOVE,
    OP_BORROW,
    OP_DROP,
    OP_BIN_OP,
    OP_UNARY_OP,
    OP_MAKE_ARRAY,
    OP_MAKE_ADT,
    OP_EXTRACT_ADT,
    OP_MATCH_TAG,
    OP_CALL,
    OP_YIELD,
    OP_PRINT,
    OP_JMP,
    OP_JZ,
    OP_RET
} AbyOpcode;

typedef struct {
    AbyOpcode op;
    int dst;
    int src;
    int left;
    int right;
    int const_idx;
    int cond;
    int ip;
    int index;
    int callee_fn_idx;
    char *str_arg;
    int *int_list;
    size_t int_list_len;
} AbyInst;

typedef struct {
    char *name;
    int *param_regs;
    size_t param_count;
    size_t register_count;
    int is_coroutine;
    AbyInst *code;
    size_t code_len;
} AbyFunction;

typedef struct {
    AbyVal *constants;
    size_t const_count;
    AbyFunction *functions;
    size_t fn_count;
} AbyModule;

/* ---------------- Minimal Fast Recursive-Descent JSON Parser ---------------- */

typedef struct {
    const char *src;
    size_t len;
    size_t pos;
} JsonCursor;

static void json_skip_ws(JsonCursor *c) {
    while (c->pos < c->len) {
        char ch = c->src[c->pos];
        if (ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r') {
            c->pos++;
        } else {
            break;
        }
    }
}

static void json_fail(JsonCursor *c, const char *msg) {
    fprintf(stderr, "abuya-native: JSON parse error at byte %zu: %s\n", c->pos, msg);
    exit(1);
}

static int json_peek(JsonCursor *c) {
    json_skip_ws(c);
    if (c->pos >= c->len) return -1;
    return (unsigned char)c->src[c->pos];
}

static void json_expect(JsonCursor *c, char expected) {
    json_skip_ws(c);
    if (c->pos >= c->len || c->src[c->pos] != expected) {
        fprintf(stderr, "abuya-native: expected '%c' at byte %zu\n", expected, c->pos);
        exit(1);
    }
    c->pos++;
}

static void json_append_utf8(char **buf, size_t *len, size_t *cap, uint32_t cp) {
    char tmp[4];
    size_t n = 0;
    if (cp <= 0x7F) {
        tmp[0] = (char)cp;
        n = 1;
    } else if (cp <= 0x7FF) {
        tmp[0] = (char)(0xC0 | (cp >> 6));
        tmp[1] = (char)(0x80 | (cp & 0x3F));
        n = 2;
    } else if (cp <= 0xFFFF) {
        tmp[0] = (char)(0xE0 | (cp >> 12));
        tmp[1] = (char)(0x80 | ((cp >> 6) & 0x3F));
        tmp[2] = (char)(0x80 | (cp & 0x3F));
        n = 3;
    } else {
        tmp[0] = (char)(0xF0 | (cp >> 18));
        tmp[1] = (char)(0x80 | ((cp >> 12) & 0x3F));
        tmp[2] = (char)(0x80 | ((cp >> 6) & 0x3F));
        tmp[3] = (char)(0x80 | (cp & 0x3F));
        n = 4;
    }
    if (*len + n + 1 > *cap) {
        while (*cap < *len + n + 1) *cap *= 2;
        *buf = (char *)realloc(*buf, *cap);
        if (!*buf) exit(1);
    }
    memcpy(*buf + *len, tmp, n);
    *len += n;
}

static int json_hex_val(char ch) {
    if (ch >= '0' && ch <= '9') return ch - '0';
    if (ch >= 'a' && ch <= 'f') return 10 + (ch - 'a');
    if (ch >= 'A' && ch <= 'F') return 10 + (ch - 'A');
    return -1;
}

static char *json_parse_string(JsonCursor *c) {
    json_expect(c, '"');
    size_t cap = 64;
    size_t len = 0;
    char *buf = (char *)malloc(cap);
    if (!buf) exit(1);

    while (c->pos < c->len) {
        char ch = c->src[c->pos++];
        if (ch == '"') {
            buf[len] = '\0';
            return buf;
        }
        if (ch == '\\') {
            if (c->pos >= c->len) json_fail(c, "unterminated escape");
            char esc = c->src[c->pos++];
            switch (esc) {
                case '"':
                case '\\':
                case '/':
                    json_append_utf8(&buf, &len, &cap, (unsigned char)esc);
                    break;
                case 'b':
                    json_append_utf8(&buf, &len, &cap, '\b');
                    break;
                case 'f':
                    json_append_utf8(&buf, &len, &cap, '\f');
                    break;
                case 'n':
                    json_append_utf8(&buf, &len, &cap, '\n');
                    break;
                case 'r':
                    json_append_utf8(&buf, &len, &cap, '\r');
                    break;
                case 't':
                    json_append_utf8(&buf, &len, &cap, '\t');
                    break;
                case 'u': {
                    if (c->pos + 4 > c->len) json_fail(c, "short unicode escape");
                    uint32_t cp = 0;
                    for (int i = 0; i < 4; i++) {
                        int hv = json_hex_val(c->src[c->pos++]);
                        if (hv < 0) json_fail(c, "invalid hex digit");
                        cp = (cp << 4) | (uint32_t)hv;
                    }
                    json_append_utf8(&buf, &len, &cap, cp);
                    break;
                }
                default:
                    json_append_utf8(&buf, &len, &cap, (unsigned char)esc);
                    break;
            }
        } else {
            json_append_utf8(&buf, &len, &cap, (unsigned char)ch);
        }
    }
    json_fail(c, "unterminated string");
    return buf;
}

static int64_t json_parse_int(JsonCursor *c) {
    json_skip_ws(c);
    char *endptr = NULL;
    int64_t val = strtoll(c->src + c->pos, &endptr, 10);
    if (endptr == c->src + c->pos) json_fail(c, "expected integer");
    c->pos = (size_t)(endptr - c->src);
    return val;
}

static double json_parse_double(JsonCursor *c) {
    json_skip_ws(c);
    char *endptr = NULL;
    double val = strtod(c->src + c->pos, &endptr);
    if (endptr == c->src + c->pos) json_fail(c, "expected number");
    c->pos = (size_t)(endptr - c->src);
    return val;
}

static int json_parse_bool(JsonCursor *c) {
    json_skip_ws(c);
    if (c->pos + 4 <= c->len && strncmp(c->src + c->pos, "true", 4) == 0) {
        c->pos += 4;
        return 1;
    }
    if (c->pos + 5 <= c->len && strncmp(c->src + c->pos, "false", 5) == 0) {
        c->pos += 5;
        return 0;
    }
    json_fail(c, "expected boolean");
    return 0;
}

static void json_skip_value(JsonCursor *c) {
    int ch = json_peek(c);
    if (ch < 0) json_fail(c, "unexpected EOF");
    if (ch == '"') {
        free(json_parse_string(c));
        return;
    }
    if (ch == '{') {
        c->pos++;
        if (json_peek(c) == '}') {
            c->pos++;
            return;
        }
        while (1) {
            free(json_parse_string(c));
            json_expect(c, ':');
            json_skip_value(c);
            if (json_peek(c) == ',') {
                c->pos++;
            } else {
                break;
            }
        }
        json_expect(c, '}');
        return;
    }
    if (ch == '[') {
        c->pos++;
        if (json_peek(c) == ']') {
            c->pos++;
            return;
        }
        while (1) {
            json_skip_value(c);
            if (json_peek(c) == ',') {
                c->pos++;
            } else {
                break;
            }
        }
        json_expect(c, ']');
        return;
    }
    if (ch == 't') {
        (void)json_parse_bool(c);
        return;
    }
    if (ch == 'f') {
        (void)json_parse_bool(c);
        return;
    }
    if (ch == 'n' && c->pos + 4 <= c->len && strncmp(c->src + c->pos, "null", 4) == 0) {
        c->pos += 4;
        return;
    }
    (void)json_parse_double(c);
}

static int *json_parse_int_array(JsonCursor *c, size_t *out_len) {
    json_expect(c, '[');
    size_t cap = 8;
    size_t len = 0;
    int *arr = (int *)malloc(sizeof(int) * cap);
    if (!arr) exit(1);
    if (json_peek(c) != ']') {
        while (1) {
            int val = (int)json_parse_int(c);
            if (len >= cap) {
                cap *= 2;
                arr = (int *)realloc(arr, sizeof(int) * cap);
                if (!arr) exit(1);
            }
            arr[len++] = val;
            if (json_peek(c) == ',') {
                c->pos++;
            } else {
                break;
            }
        }
    }
    json_expect(c, ']');
    *out_len = len;
    return arr;
}

static AbyVal parse_constant(JsonCursor *c) {
    char *kind = NULL;
    AbyVal res = aby_unit();
    int64_t int_val = 0;
    double flt_val = 0.0;
    int bool_val = 0;
    char *str_val = NULL;

    json_expect(c, '{');
    if (json_peek(c) != '}') {
        while (1) {
            char *key = json_parse_string(c);
            json_expect(c, ':');
            if (strcmp(key, "kind") == 0) {
                free(kind);
                kind = json_parse_string(c);
            } else if (strcmp(key, "value") == 0) {
                int p = json_peek(c);
                if (p == '"') {
                    free(str_val);
                    str_val = json_parse_string(c);
                    if (kind && strcmp(kind, "Int") == 0) {
                        int_val = strtoll(str_val, NULL, 10);
                    }
                } else if (p == 't' || p == 'f') {
                    bool_val = json_parse_bool(c);
                } else if (p == 'n') {
                    json_skip_value(c);
                } else {
                    flt_val = json_parse_double(c);
                    int_val = (int64_t)flt_val;
                }
            } else {
                json_skip_value(c);
            }
            free(key);
            if (json_peek(c) == ',') {
                c->pos++;
            } else {
                break;
            }
        }
    }
    json_expect(c, '}');

    if (kind) {
        if (strcmp(kind, "Int") == 0) {
            if (str_val) int_val = strtoll(str_val, NULL, 10);
            res = aby_int(int_val);
        } else if (strcmp(kind, "Float") == 0) {
            res = aby_float(flt_val);
        } else if (strcmp(kind, "Bool") == 0) {
            res = aby_bool(bool_val);
        } else if (strcmp(kind, "Str") == 0) {
            res = aby_str(str_val ? str_val : "");
        }
        free(kind);
    }
    free(str_val);
    return res;
}

static AbyOpcode opcode_from_str(const char *s) {
    if (strcmp(s, "LOAD_CONST") == 0) return OP_LOAD_CONST;
    if (strcmp(s, "COPY") == 0) return OP_COPY;
    if (strcmp(s, "MOVE") == 0) return OP_MOVE;
    if (strcmp(s, "BORROW") == 0) return OP_BORROW;
    if (strcmp(s, "DROP") == 0) return OP_DROP;
    if (strcmp(s, "BIN_OP") == 0) return OP_BIN_OP;
    if (strcmp(s, "UNARY_OP") == 0) return OP_UNARY_OP;
    if (strcmp(s, "MAKE_ARRAY") == 0) return OP_MAKE_ARRAY;
    if (strcmp(s, "MAKE_ADT") == 0) return OP_MAKE_ADT;
    if (strcmp(s, "EXTRACT_ADT") == 0) return OP_EXTRACT_ADT;
    if (strcmp(s, "MATCH_TAG") == 0) return OP_MATCH_TAG;
    if (strcmp(s, "CALL") == 0) return OP_CALL;
    if (strcmp(s, "YIELD") == 0) return OP_YIELD;
    if (strcmp(s, "PRINT") == 0) return OP_PRINT;
    if (strcmp(s, "JMP") == 0) return OP_JMP;
    if (strcmp(s, "JZ") == 0) return OP_JZ;
    if (strcmp(s, "RET") == 0) return OP_RET;
    fprintf(stderr, "abuya-native: unknown opcode '%s'\n", s);
    exit(1);
}

static AbyInst parse_instruction(JsonCursor *c) {
    AbyInst inst;
    memset(&inst, 0, sizeof(inst));
    inst.src = -1;
    inst.callee_fn_idx = -1;

    json_expect(c, '{');
    if (json_peek(c) != '}') {
        while (1) {
            char *key = json_parse_string(c);
            json_expect(c, ':');
            if (strcmp(key, "op") == 0) {
                char *op_s = json_parse_string(c);
                inst.op = opcode_from_str(op_s);
                free(op_s);
            } else if (strcmp(key, "dst") == 0) {
                inst.dst = (int)json_parse_int(c);
            } else if (strcmp(key, "src") == 0) {
                if (json_peek(c) == 'n') {
                    json_skip_value(c);
                    inst.src = -1;
                } else {
                    inst.src = (int)json_parse_int(c);
                }
            } else if (strcmp(key, "reg") == 0) {
                inst.src = (int)json_parse_int(c);
            } else if (strcmp(key, "left") == 0) {
                inst.left = (int)json_parse_int(c);
            } else if (strcmp(key, "right") == 0) {
                inst.right = (int)json_parse_int(c);
            } else if (strcmp(key, "constIdx") == 0) {
                inst.const_idx = (int)json_parse_int(c);
            } else if (strcmp(key, "cond") == 0) {
                inst.cond = (int)json_parse_int(c);
            } else if (strcmp(key, "ip") == 0) {
                inst.ip = (int)json_parse_int(c);
            } else if (strcmp(key, "index") == 0) {
                inst.index = (int)json_parse_int(c);
            } else if (strcmp(key, "payload") == 0) {
                inst.src = (int)json_parse_int(c);
            } else if (strcmp(key, "binOp") == 0 ||
                       strcmp(key, "unaryOp") == 0 ||
                       strcmp(key, "callee") == 0 ||
                       strcmp(key, "tag") == 0) {
                free(inst.str_arg);
                inst.str_arg = json_parse_string(c);
            } else if (strcmp(key, "name") == 0) {
                char *tmp = json_parse_string(c);
                if (!inst.str_arg) inst.str_arg = tmp;
                else free(tmp);
            } else if (strcmp(key, "args") == 0 || strcmp(key, "items") == 0) {
                free(inst.int_list);
                inst.int_list = json_parse_int_array(c, &inst.int_list_len);
            } else {
                json_skip_value(c);
            }
            free(key);
            if (json_peek(c) == ',') {
                c->pos++;
            } else {
                break;
            }
        }
    }
    json_expect(c, '}');
    return inst;
}

static AbyFunction parse_function(JsonCursor *c) {
    AbyFunction fn;
    memset(&fn, 0, sizeof(fn));
    fn.register_count = 1;

    json_expect(c, '{');
    if (json_peek(c) != '}') {
        while (1) {
            char *key = json_parse_string(c);
            json_expect(c, ':');
            if (strcmp(key, "name") == 0) {
                free(fn.name);
                fn.name = json_parse_string(c);
            } else if (strcmp(key, "paramRegs") == 0) {
                free(fn.param_regs);
                fn.param_regs = json_parse_int_array(c, &fn.param_count);
            } else if (strcmp(key, "registerCount") == 0) {
                int rc = (int)json_parse_int(c);
                fn.register_count = rc > 0 ? (size_t)rc : 1;
            } else if (strcmp(key, "isCoroutine") == 0) {
                fn.is_coroutine = json_parse_bool(c);
            } else if (strcmp(key, "code") == 0) {
                json_expect(c, '[');
                size_t cap = 16;
                size_t len = 0;
                AbyInst *code = (AbyInst *)malloc(sizeof(AbyInst) * cap);
                if (!code) exit(1);
                if (json_peek(c) != ']') {
                    while (1) {
                        AbyInst ins = parse_instruction(c);
                        if (len >= cap) {
                            cap *= 2;
                            code = (AbyInst *)realloc(code, sizeof(AbyInst) * cap);
                            if (!code) exit(1);
                        }
                        code[len++] = ins;
                        if (json_peek(c) == ',') {
                            c->pos++;
                        } else {
                            break;
                        }
                    }
                }
                json_expect(c, ']');
                fn.code = code;
                fn.code_len = len;
            } else {
                json_skip_value(c);
            }
            free(key);
            if (json_peek(c) == ',') {
                c->pos++;
            } else {
                break;
            }
        }
    }
    json_expect(c, '}');
    return fn;
}

static int find_fn_index(const AbyModule *mod, const char *name) {
    /* Iterate backwards so later declarations (e.g. user __main__) override synthetic ones */
    for (size_t i = mod->fn_count; i > 0; i--) {
        if (strcmp(mod->functions[i - 1].name, name) == 0) {
            return (int)(i - 1);
        }
    }
    return -1;
}

static AbyModule load_abyc_bytes(const uint8_t *raw, size_t raw_len, const char *label) {
    if (raw_len < 12 || memcmp(raw, "ABYC", 4) != 0) {
        fprintf(stderr, "abuya-native: invalid .abyc bytecode header in '%s'\n", label);
        exit(1);
    }

    uint32_t payload_len = ((uint32_t)raw[8] << 24) |
                           ((uint32_t)raw[9] << 16) |
                           ((uint32_t)raw[10] << 8) |
                           (uint32_t)raw[11];
    if (12 + (size_t)payload_len > raw_len) {
        fprintf(stderr, "abuya-native: truncated .abyc payload in '%s'\n", label);
        exit(1);
    }

    const char *json_buf = (const char *)(raw + 12);
    JsonCursor c = {json_buf, payload_len, 0};
    AbyModule mod;
    memset(&mod, 0, sizeof(mod));

    json_expect(&c, '{');
    if (json_peek(&c) != '}') {
        while (1) {
            char *key = json_parse_string(&c);
            json_expect(&c, ':');
            if (strcmp(key, "constants") == 0) {
                json_expect(&c, '[');
                size_t cap = 32;
                size_t len = 0;
                AbyVal *consts = (AbyVal *)malloc(sizeof(AbyVal) * cap);
                if (!consts) exit(1);
                if (json_peek(&c) != ']') {
                    while (1) {
                        AbyVal v = parse_constant(&c);
                        if (len >= cap) {
                            cap *= 2;
                            consts = (AbyVal *)realloc(consts, sizeof(AbyVal) * cap);
                            if (!consts) exit(1);
                        }
                        consts[len++] = v;
                        if (json_peek(&c) == ',') {
                            c.pos++;
                        } else {
                            break;
                        }
                    }
                }
                json_expect(&c, ']');
                mod.constants = consts;
                mod.const_count = len;
            } else if (strcmp(key, "functions") == 0) {
                json_expect(&c, '[');
                size_t cap = 16;
                size_t len = 0;
                AbyFunction *fns = (AbyFunction *)malloc(sizeof(AbyFunction) * cap);
                if (!fns) exit(1);
                if (json_peek(&c) != ']') {
                    while (1) {
                        AbyFunction fn = parse_function(&c);
                        if (len >= cap) {
                            cap *= 2;
                            fns = (AbyFunction *)realloc(fns, sizeof(AbyFunction) * cap);
                            if (!fns) exit(1);
                        }
                        fns[len++] = fn;
                        if (json_peek(&c) == ',') {
                            c.pos++;
                        } else {
                            break;
                        }
                    }
                }
                json_expect(&c, ']');
                mod.functions = fns;
                mod.fn_count = len;
            } else {
                json_skip_value(&c);
            }
            free(key);
            if (json_peek(&c) == ',') {
                c.pos++;
            } else {
                break;
            }
        }
    }
    json_expect(&c, '}');

    for (size_t fi = 0; fi < mod.fn_count; fi++) {
        AbyFunction *fn = &mod.functions[fi];
        for (size_t ii = 0; ii < fn->code_len; ii++) {
            AbyInst *ins = &fn->code[ii];
            if (ins->op == OP_CALL && ins->str_arg) {
                ins->callee_fn_idx = find_fn_index(&mod, ins->str_arg);
            }
        }
    }

    return mod;
}

static AbyModule load_abyc_file(const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) {
        fprintf(stderr, "abuya-native: cannot open '%s'\n", path);
        exit(1);
    }
    fseek(f, 0, SEEK_END);
    long fsize = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (fsize < 12) {
        fclose(f);
        fprintf(stderr, "abuya-native: invalid .abyc bytecode file '%s'\n", path);
        exit(1);
    }
    uint8_t *raw = (uint8_t *)malloc((size_t)fsize);
    if (!raw) exit(1);
    size_t rd = fread(raw, 1, (size_t)fsize, f);
    fclose(f);
    AbyModule mod = load_abyc_bytes(raw, rd, path);
    free(raw);
    return mod;
}

static void free_module(AbyModule *mod) {
    for (size_t fi = 0; fi < mod->fn_count; fi++) {
        AbyFunction *fn = &mod->functions[fi];
        free(fn->name);
        free(fn->param_regs);
        for (size_t ii = 0; ii < fn->code_len; ii++) {
            free(fn->code[ii].str_arg);
            free(fn->code[ii].int_list);
        }
        free(fn->code);
    }
    free(mod->functions);
    free(mod->constants);
}

/* ---------------- Register VM Execution Engine ---------------- */

static AbyVal vm_exec_fn(const AbyModule *mod, const AbyFunction *fn, size_t argc, const AbyVal *argv) {
    AbyVal stack_regs[64];
    AbyVal *regs = fn->register_count <= 64
        ? stack_regs
        : (AbyVal *)malloc(sizeof(AbyVal) * fn->register_count);
    if (!regs) exit(1);

    for (size_t i = 0; i < fn->register_count; i++) {
        regs[i] = aby_unit();
    }
    for (size_t i = 0; i < fn->param_count; i++) {
        int r_idx = fn->param_regs[i];
        if (r_idx >= 0 && (size_t)r_idx < fn->register_count) {
            regs[r_idx] = i < argc ? argv[i] : aby_unit();
        }
    }

    AbyVal yielded = aby_unit();
    if (fn->is_coroutine) {
        yielded = aby_make_array(0, NULL);
    }

    AbyVal call_stack_args[32];
    AbyVal ret_val = aby_unit();
    size_t ip = 0;

    while (ip < fn->code_len) {
        const AbyInst *ins = &fn->code[ip++];
        switch (ins->op) {
            case OP_LOAD_CONST:
                if (ins->const_idx >= 0 && (size_t)ins->const_idx < mod->const_count) {
                    regs[ins->dst] = mod->constants[ins->const_idx];
                } else {
                    regs[ins->dst] = aby_unit();
                }
                break;
            case OP_COPY:
                regs[ins->dst] = regs[ins->src];
                break;
            case OP_MOVE:
                regs[ins->dst] = regs[ins->src];
                regs[ins->src] = aby_unit();
                break;
            case OP_BORROW:
                regs[ins->dst] = aby_borrow(regs[ins->src]);
                break;
            case OP_DROP:
                aby_drop(&regs[ins->src], ins->str_arg ? ins->str_arg : "");
                break;
            case OP_BIN_OP:
                regs[ins->dst] = aby_binop(ins->str_arg, regs[ins->left], regs[ins->right]);
                break;
            case OP_UNARY_OP:
                regs[ins->dst] = aby_unaryop(ins->str_arg, regs[ins->src]);
                break;
            case OP_MAKE_ARRAY: {
                AbyVal *items = ins->int_list_len <= 32
                    ? call_stack_args
                    : (AbyVal *)malloc(sizeof(AbyVal) * ins->int_list_len);
                for (size_t i = 0; i < ins->int_list_len; i++) {
                    items[i] = regs[ins->int_list[i]];
                }
                regs[ins->dst] = aby_make_array(ins->int_list_len, items);
                if (items != call_stack_args) free(items);
                break;
            }
            case OP_MAKE_ADT:
                regs[ins->dst] = aby_make_adt(ins->str_arg, regs[ins->src]);
                break;
            case OP_EXTRACT_ADT:
                regs[ins->dst] = aby_extract_adt(regs[ins->src], (size_t)ins->index);
                break;
            case OP_MATCH_TAG:
                regs[ins->dst] = aby_match_tag(regs[ins->src], ins->str_arg);
                break;
            case OP_CALL: {
                AbyVal *cargs = ins->int_list_len <= 32
                    ? call_stack_args
                    : (AbyVal *)malloc(sizeof(AbyVal) * ins->int_list_len);
                for (size_t i = 0; i < ins->int_list_len; i++) {
                    cargs[i] = regs[ins->int_list[i]];
                }
                if (ins->callee_fn_idx >= 0) {
                    regs[ins->dst] = vm_exec_fn(
                        mod,
                        &mod->functions[ins->callee_fn_idx],
                        ins->int_list_len,
                        cargs
                    );
                } else if (ins->str_arg && strncmp(ins->str_arg, "__field_", 8) == 0) {
                    regs[ins->dst] = aby_unit();
                } else {
                    regs[ins->dst] = aby_call_builtin(
                        ins->str_arg ? ins->str_arg : "",
                        ins->int_list_len,
                        cargs
                    );
                }
                if (cargs != call_stack_args) free(cargs);
                break;
            }
            case OP_YIELD:
                if (fn->is_coroutine) {
                    AbyVal pair[2] = {yielded, regs[ins->src]};
                    (void)aby_call_builtin("medo", 2, pair);
                }
                break;
            case OP_PRINT: {
                AbyVal *pargs = ins->int_list_len <= 32
                    ? call_stack_args
                    : (AbyVal *)malloc(sizeof(AbyVal) * ins->int_list_len);
                for (size_t i = 0; i < ins->int_list_len; i++) {
                    pargs[i] = regs[ins->int_list[i]];
                }
                aby_print(ins->int_list_len, pargs);
                if (pargs != call_stack_args) free(pargs);
                break;
            }
            case OP_JMP:
                ip = (size_t)ins->ip;
                break;
            case OP_JZ:
                if (!aby_is_truthy(regs[ins->cond])) {
                    ip = (size_t)ins->ip;
                }
                break;
            case OP_RET:
                if (fn->is_coroutine) {
                    ret_val = yielded;
                } else if (ins->src >= 0 && (size_t)ins->src < fn->register_count) {
                    ret_val = regs[ins->src];
                } else {
                    ret_val = aby_unit();
                }
                goto done;
        }
    }

done:
    if (regs != stack_regs) free(regs);
    return ret_val;
}

/* ---------------- Standalone CLI & Self-Hosted Compiler Driver ---------------- */

static int ends_with(const char *s, const char *suffix) {
    size_t sl = strlen(s), su = strlen(suffix);
    return sl >= su && strcmp(s + (sl - su), suffix) == 0;
}

static int file_exists(const char *p) {
    FILE *f = fopen(p, "rb");
    if (!f) return 0;
    fclose(f);
    return 1;
}

static const char *find_compiler_abyc_path(void) {
    static const char *candidates[] = {
        "bootstrap/artifacts/stage2.abyc",
        "bootstrap/artifacts/stage1.abyc",
        "./stage2.abyc",
        "../bootstrap/artifacts/stage2.abyc"
    };
    for (size_t i = 0; i < sizeof(candidates) / sizeof(candidates[0]); i++) {
        if (file_exists(candidates[i])) return candidates[i];
    }
    return NULL;
}

static AbyModule load_self_hosted_compiler(void) {
    const char *disk = find_compiler_abyc_path();
    if (disk) {
        return load_abyc_file(disk);
    }
#ifdef ABUYA_HAS_EMBED_COMPILER
    return load_abyc_bytes(ABUYA_SELF_HOST_COMPILER_ABYC, ABUYA_SELF_HOST_COMPILER_ABYC_LEN, "<embedded-stage2>");
#else
    fprintf(stderr, "abuya-native: self-hosted compiler 'bootstrap/artifacts/stage2.abyc' not found\n");
    exit(1);
#endif
}

static int run_abyc_module_with_args(const AbyModule *mod, int argc, char **argv) {
    aby_runtime_init(argc, argv);
    int entry_idx = find_fn_index(mod, "__main__");
    if (entry_idx < 0) {
        fprintf(stderr, "abuya-native: missing '__main__' entry point\n");
        aby_runtime_shutdown();
        return 1;
    }
    AbyVal res = vm_exec_fn(mod, &mod->functions[entry_idx], 0, NULL);
    int exit_code = (res.kind == ABY_INT) ? (int)res.as.i : 0;
    aby_runtime_shutdown();
    return exit_code;
}

static void make_temp_path(char *buf, size_t sz, const char *tag, const char *ext) {
#ifdef _WIN32
    const char *tmp = getenv("TEMP");
    if (!tmp) tmp = getenv("TMP");
    if (!tmp) tmp = ".";
    snprintf(buf, sz, "%s\\abuya_%s_%d%s", tmp, tag, aby_getpid(), ext);
#else
    const char *tmp = getenv("TMPDIR");
    if (!tmp) tmp = "/tmp";
    snprintf(buf, sz, "%s/abuya_%s_%d%s", tmp, tag, aby_getpid(), ext);
#endif
}

static void print_native_help(void) {
    printf(
        "abuya-native 0.2.0-dholuo (Standalone C99 VM & Self-Hosted Dholuo Compiler)\n"
        "Tich (Usage):\n"
        "  abuya-native <program.abyc> [args...]          Run precompiled .abyc bytecode\n"
        "  abuya-native ring|run <file.aby>               Compile & run .aby natively (zero Node/Python)\n"
        "  abuya-native ger|build <file.aby> [--target abyc|c|llvm|wasm|wat|native] [-o out]\n"
        "  abuya-native rang|check <file.aby>             Lex, parse, and type/effect check\n"
        "  abuya-native chan|fmt <file.aby> [--write]     Format .aby in canonical Dholuo\n"
        "  abuya-native chako|bootstrap                   Verify Stage 1 == Stage 2 self-hosting natively\n"
        "  abuya-native kwan_f|version                    Print version\n"
    );
}

int main(int argc, char **argv) {
    if (argc < 2) {
        print_native_help();
        return 2;
    }

    const char *arg1 = argv[1];

    /* Direct .abyc execution (backwards compatible with scripts/bootstrap.sh & tests) */
    if (ends_with(arg1, ".abyc")) {
        AbyModule mod = load_abyc_file(arg1);
        int code = run_abyc_module_with_args(&mod, argc - 1, argv + 1);
        free_module(&mod);
        return code;
    }

    if (strcmp(arg1, "kwan_f") == 0 || strcmp(arg1, "version") == 0 || strcmp(arg1, "--version") == 0) {
        printf("abuya 0.2.0-dholuo (standalone native C99 + self-hosted Dholuo)\n");
        return 0;
    }

    if (strcmp(arg1, "gwedo") == 0 || strcmp(arg1, "help") == 0 || strcmp(arg1, "--help") == 0 || strcmp(arg1, "-h") == 0) {
        print_native_help();
        return 0;
    }

    /* Native self-hosted bootstrap verification (no Node.js / TypeScript required) */
    if (strcmp(arg1, "chako") == 0 || strcmp(arg1, "bootstrap") == 0) {
        const char *compiler_src = "bootstrap/compiler.aby";
        if (!file_exists(compiler_src)) {
            fprintf(stderr, "abuya-native: '%s' not found in current directory\n", compiler_src);
            return 1;
        }
        char s2_path[512];
        char s3_path[512];
        make_temp_path(s2_path, sizeof(s2_path), "s2", ".abyc");
        make_temp_path(s3_path, sizeof(s3_path), "s3", ".abyc");

        AbyModule c1 = load_self_hosted_compiler();
        char *c1_argv[] = { "abuya-native", (char *)compiler_src, s2_path, "--abyc" };
        int rc1 = run_abyc_module_with_args(&c1, 4, c1_argv);
        free_module(&c1);
        if (rc1 != 0) {
            remove(s2_path);
            return rc1;
        }

        AbyModule c2 = load_abyc_file(s2_path);
        char *c2_argv[] = { "abuya-native", (char *)compiler_src, s3_path, "--abyc" };
        int rc2 = run_abyc_module_with_args(&c2, 4, c2_argv);
        free_module(&c2);
        if (rc2 != 0) {
            remove(s2_path);
            remove(s3_path);
            return rc2;
        }

        FILE *f2 = fopen(s2_path, "rb");
        FILE *f3 = fopen(s3_path, "rb");
        int same = 0;
        long sz2 = 0;
        if (f2 && f3) {
            fseek(f2, 0, SEEK_END); sz2 = ftell(f2); fseek(f2, 0, SEEK_SET);
            fseek(f3, 0, SEEK_END); long sz3 = ftell(f3); fseek(f3, 0, SEEK_SET);
            if (sz2 == sz3 && sz2 > 12) {
                uint8_t *b2 = (uint8_t *)malloc((size_t)sz2);
                uint8_t *b3 = (uint8_t *)malloc((size_t)sz3);
                if (b2 && b3 && fread(b2, 1, (size_t)sz2, f2) == (size_t)sz2 &&
                    fread(b3, 1, (size_t)sz3, f3) == (size_t)sz3 &&
                    memcmp(b2, b3, (size_t)sz2) == 0) {
                    same = 1;
                }
                free(b2);
                free(b3);
            }
        }
        if (f2) fclose(f2);
        if (f3) fclose(f3);
        remove(s2_path);
        remove(s3_path);

        if (!same) {
            fprintf(stderr, "abuya-native bootstrap: Stage 2 != Stage 3 mismatch\n");
            return 1;
        }
        printf("ABUYA NATIVE BOOTSTRAP VERIFIED: Stage2 == Stage3 (%ld bytes, diff=0 bytes, zero Node/TS)\n", sz2);
        return 0;
    }

    /* Direct .aby file or subcommand (run/ring, build/ger, check/rang, fmt/chan) */
    const char *cmd = arg1;
    const char *src_file = NULL;
    if (ends_with(arg1, ".aby")) {
        cmd = "run";
        src_file = arg1;
    } else if (argc >= 3) {
        src_file = argv[2];
    }

    if (!src_file) {
        fprintf(stderr, "ketho: nying' FAYIL.aby orem ni tich '%s'\n", cmd);
        return 2;
    }

    if (strcmp(cmd, "ring") == 0 || strcmp(cmd, "run") == 0) {
        char tmp_abyc[512];
        make_temp_path(tmp_abyc, sizeof(tmp_abyc), "run", ".abyc");
        AbyModule comp = load_self_hosted_compiler();
        char *c_argv[] = { "abuya-native", (char *)src_file, tmp_abyc, "--abyc" };
        int crc = run_abyc_module_with_args(&comp, 4, c_argv);
        free_module(&comp);
        if (crc != 0 || !file_exists(tmp_abyc)) {
            remove(tmp_abyc);
            return crc ? crc : 1;
        }
        AbyModule prog = load_abyc_file(tmp_abyc);
        remove(tmp_abyc);
        int prc = run_abyc_module_with_args(&prog, argc - 1, argv + 1);
        free_module(&prog);
        return prc;
    }

    if (strcmp(cmd, "rang") == 0 || strcmp(cmd, "check") == 0) {
        AbyModule comp = load_self_hosted_compiler();
        char *c_argv[] = { "abuya-native", (char *)src_file, "-", "--check" };
        int crc = run_abyc_module_with_args(&comp, 4, c_argv);
        free_module(&comp);
        return crc;
    }

    if (strcmp(cmd, "chan") == 0 || strcmp(cmd, "fmt") == 0) {
        int write_in_place = 0;
        for (int i = 3; i < argc; i++) {
            if (strcmp(argv[i], "--write") == 0 || strcmp(argv[i], "--ndiko") == 0) {
                write_in_place = 1;
            }
        }
        AbyModule comp = load_self_hosted_compiler();
        char *c_argv[] = { "abuya-native", (char *)src_file, write_in_place ? (char *)src_file : (char *)"-", "--fmt" };
        int crc = run_abyc_module_with_args(&comp, 4, c_argv);
        free_module(&comp);
        return crc;
    }

    if (strcmp(cmd, "ger") == 0 || strcmp(cmd, "build") == 0) {
        const char *target = "abyc";
        const char *out_path = NULL;
        for (int i = 3; i < argc; i++) {
            if ((strcmp(argv[i], "--target") == 0 || strcmp(argv[i], "--kit") == 0) && i + 1 < argc) {
                target = argv[++i];
            } else if ((strcmp(argv[i], "-o") == 0 || strcmp(argv[i], "--out") == 0 || strcmp(argv[i], "--oko") == 0) && i + 1 < argc) {
                out_path = argv[++i];
            }
        }
        char default_out[512];
        const char *mode_flag = "--abyc";
        const char *ext = ".abyc";
        if (strcmp(target, "c") == 0) { mode_flag = "--c"; ext = ".c"; }
        else if (strcmp(target, "llvm") == 0) { mode_flag = "--llvm"; ext = ".ll"; }
        else if (strcmp(target, "wasm") == 0) { mode_flag = "--wasm"; ext = ".wasm"; }
        else if (strcmp(target, "wat") == 0) { mode_flag = "--wat"; ext = ".wat"; }
        else if (strcmp(target, "native") == 0) { mode_flag = "--c"; ext = ""; }

        if (!out_path) {
            size_t sl = strlen(src_file);
            size_t base_len = ends_with(src_file, ".aby") ? sl - 4 : sl;
            if (base_len + strlen(ext) + 1 >= sizeof(default_out)) base_len = sizeof(default_out) - strlen(ext) - 1;
            memcpy(default_out, src_file, base_len);
            strcpy(default_out + base_len, ext);
            out_path = default_out;
        }

        if (strcmp(target, "native") == 0) {
            char tmp_c[512];
            make_temp_path(tmp_c, sizeof(tmp_c), "build", ".c");
            AbyModule comp = load_self_hosted_compiler();
            char *c_argv[] = { "abuya-native", (char *)src_file, tmp_c, "--c" };
            int crc = run_abyc_module_with_args(&comp, 4, c_argv);
            free_module(&comp);
            if (crc != 0) {
                remove(tmp_c);
                return crc;
            }
            char cmd_buf[1400];
            const char *rt_dir = file_exists("runtime/abuya_rt.c") ? "runtime" : "../runtime";
            snprintf(cmd_buf, sizeof(cmd_buf), "gcc -O2 -I\"%s\" \"%s\" \"%s/abuya_rt.c\" -lm -o \"%s\"",
                     rt_dir, tmp_c, rt_dir, out_path);
            int grc = system(cmd_buf);
            remove(tmp_c);
            if (grc != 0) {
                fprintf(stderr, "abuya-native: native C99 link failed (ensure gcc is on PATH)\n");
                return 1;
            }
            printf("Built native executable: %s\n", out_path);
            return 0;
        }

        AbyModule comp = load_self_hosted_compiler();
        char *c_argv[] = { "abuya-native", (char *)src_file, (char *)out_path, (char *)mode_flag };
        int crc = run_abyc_module_with_args(&comp, 4, c_argv);
        free_module(&comp);
        return crc;
    }

    fprintf(stderr, "ketho: tich '%s' ok ong'ere (ti gi 'abuya-native gwedo')\n", cmd);
    return 2;
}
