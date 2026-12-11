#include "abuya_rt.h"
#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* ============================================================================
 * Minimal Self-Contained JSON Parser for .abyc Bytecode Modules
 * ============================================================================ */

typedef enum {
    J_NULL = 0,
    J_BOOL,
    J_NUM,
    J_STR,
    J_ARR,
    J_OBJ
} JsonKind;

typedef struct JsonNode JsonNode;

typedef struct {
    char* key;
    JsonNode* val;
} JsonProp;

struct JsonNode {
    JsonKind kind;
    int b;
    double num;
    char* str;
    JsonNode** items;
    size_t len;
    JsonProp* props;
};

static const char* skip_ws(const char* p) {
    while (*p && (*p == ' ' || *p == '\t' || *p == '\n' || *p == '\r')) p++;
    return p;
}

static JsonNode* parse_json_value(const char** pp);

static char* parse_json_string(const char** pp) {
    const char* p = skip_ws(*pp);
    if (*p != '"') return aby_rt_strdup("");
    p++;
    size_t cap = 64, len = 0;
    char* buf = (char*)aby_rt_alloc(cap);
    while (*p && *p != '"') {
        char ch = *p++;
        if (ch == '\\' && *p) {
            char esc = *p++;
            switch (esc) {
                case 'n': ch = '\n'; break;
                case 'r': ch = '\r'; break;
                case 't': ch = '\t'; break;
                case '\\': ch = '\\'; break;
                case '"': ch = '"'; break;
                case '/': ch = '/'; break;
                default: ch = esc; break;
            }
        }
        if (len + 2 >= cap) {
            cap *= 2;
            buf = (char*)realloc(buf, cap);
        }
        buf[len++] = ch;
    }
    if (*p == '"') p++;
    buf[len] = '\0';
    *pp = p;
    return buf;
}

static JsonNode* parse_json_value(const char** pp) {
    const char* p = skip_ws(*pp);
    JsonNode* n = (JsonNode*)aby_rt_alloc(sizeof(JsonNode));
    if (*p == '"') {
        n->kind = J_STR;
        n->str = parse_json_string(&p);
    } else if (*p == '{') {
        n->kind = J_OBJ;
        p = skip_ws(p + 1);
        size_t cap = 8;
        n->props = (JsonProp*)aby_rt_alloc(sizeof(JsonProp) * cap);
        n->len = 0;
        while (*p && *p != '}') {
            p = skip_ws(p);
            if (*p == '}') break;
            char* key = parse_json_string(&p);
            p = skip_ws(p);
            if (*p == ':') p++;
            JsonNode* val = parse_json_value(&p);
            if (n->len >= cap) {
                cap *= 2;
                n->props = (JsonProp*)realloc(n->props, sizeof(JsonProp) * cap);
            }
            n->props[n->len].key = key;
            n->props[n->len].val = val;
            n->len++;
            p = skip_ws(p);
            if (*p == ',') p++;
        }
        if (*p == '}') p++;
    } else if (*p == '[') {
        n->kind = J_ARR;
        p = skip_ws(p + 1);
        size_t cap = 8;
        n->items = (JsonNode**)aby_rt_alloc(sizeof(JsonNode*) * cap);
        n->len = 0;
        while (*p && *p != ']') {
            p = skip_ws(p);
            if (*p == ']') break;
            JsonNode* elem = parse_json_value(&p);
            if (n->len >= cap) {
                cap *= 2;
                n->items = (JsonNode**)realloc(n->items, sizeof(JsonNode*) * cap);
            }
            n->items[n->len++] = elem;
            p = skip_ws(p);
            if (*p == ',') p++;
        }
        if (*p == ']') p++;
    } else if (strncmp(p, "true", 4) == 0) {
        n->kind = J_BOOL;
        n->b = 1;
        p += 4;
    } else if (strncmp(p, "false", 5) == 0) {
        n->kind = J_BOOL;
        n->b = 0;
        p += 5;
    } else if (strncmp(p, "null", 4) == 0) {
        n->kind = J_NULL;
        p += 4;
    } else {
        n->kind = J_NUM;
        char* endptr = NULL;
        n->num = strtod(p, &endptr);
        p = endptr ? endptr : p + 1;
    }
    *pp = p;
    return n;
}

static const JsonNode* json_get(const JsonNode* obj, const char* key) {
    if (!obj || obj->kind != J_OBJ) return NULL;
    for (size_t i = 0; i < obj->len; i++) {
        if (strcmp(obj->props[i].key, key) == 0) return obj->props[i].val;
    }
    return NULL;
}

static const char* json_str(const JsonNode* n, const char* def) {
    return (n && n->kind == J_STR && n->str) ? n->str : def;
}

static int json_int(const JsonNode* n, int def) {
    return (n && n->kind == J_NUM) ? (int)n->num : def;
}

/* ============================================================================
 * Decoded Bytecode Structures & Register VM
 * ============================================================================ */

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
} OpKind;

typedef struct {
    OpKind op;
    int dst;
    int src;
    int left;
    int right;
    int cond;
    int ip;
    int constIdx;
    int index;
    int has_src;
    char* text;
    int* args;
    size_t argc;
} VmOp;

typedef struct {
    char* name;
    int* paramRegs;
    size_t paramCount;
    int regCount;
    VmOp* code;
    size_t codeLen;
} VmFunc;

typedef struct {
    AbyValue* constants;
    size_t constCount;
    VmFunc* funcs;
    size_t funcCount;
} VmModule;

static OpKind parse_op_kind(const char* name) {
    if (strcmp(name, "LOAD_CONST") == 0) return OP_LOAD_CONST;
    if (strcmp(name, "COPY") == 0) return OP_COPY;
    if (strcmp(name, "MOVE") == 0) return OP_MOVE;
    if (strcmp(name, "BORROW") == 0) return OP_BORROW;
    if (strcmp(name, "DROP") == 0) return OP_DROP;
    if (strcmp(name, "BIN_OP") == 0) return OP_BIN_OP;
    if (strcmp(name, "UNARY_OP") == 0) return OP_UNARY_OP;
    if (strcmp(name, "MAKE_ARRAY") == 0) return OP_MAKE_ARRAY;
    if (strcmp(name, "MAKE_ADT") == 0) return OP_MAKE_ADT;
    if (strcmp(name, "EXTRACT_ADT") == 0) return OP_EXTRACT_ADT;
    if (strcmp(name, "MATCH_TAG") == 0) return OP_MATCH_TAG;
    if (strcmp(name, "CALL") == 0) return OP_CALL;
    if (strcmp(name, "YIELD") == 0) return OP_YIELD;
    if (strcmp(name, "PRINT") == 0) return OP_PRINT;
    if (strcmp(name, "JMP") == 0) return OP_JMP;
    if (strcmp(name, "JZ") == 0) return OP_JZ;
    return OP_RET;
}

static VmModule decode_module(const JsonNode* root) {
    VmModule mod;
    memset(&mod, 0, sizeof(mod));

    const JsonNode* consts = json_get(root, "constants");
    if (consts && consts->kind == J_ARR) {
        mod.constCount = consts->len;
        mod.constants = (AbyValue*)aby_rt_alloc(sizeof(AbyValue) * (consts->len + 1));
        for (size_t i = 0; i < consts->len; i++) {
            const JsonNode* c = consts->items[i];
            const char* kind = json_str(json_get(c, "kind"), "Unit");
            if (strcmp(kind, "Int") == 0) {
                const JsonNode* valNode = json_get(c, "value");
                int64_t v = (valNode && valNode->kind == J_STR) ? strtoll(valNode->str, NULL, 10) : (int64_t)json_int(valNode, 0);
                mod.constants[i] = aby_val_int(v);
            } else if (strcmp(kind, "Float") == 0) {
                const JsonNode* valNode = json_get(c, "value");
                mod.constants[i] = aby_val_float(valNode && valNode->kind == J_NUM ? valNode->num : 0.0);
            } else if (strcmp(kind, "Bool") == 0) {
                const JsonNode* valNode = json_get(c, "value");
                mod.constants[i] = aby_val_bool(valNode && valNode->kind == J_BOOL ? valNode->b : 0);
            } else if (strcmp(kind, "Str") == 0) {
                mod.constants[i] = aby_val_str(json_str(json_get(c, "value"), ""));
            } else {
                mod.constants[i] = aby_val_unit();
            }
        }
    }

    const JsonNode* funcs = json_get(root, "functions");
    if (funcs && funcs->kind == J_ARR) {
        mod.funcCount = funcs->len;
        mod.funcs = (VmFunc*)aby_rt_alloc(sizeof(VmFunc) * (funcs->len + 1));
        for (size_t f = 0; f < funcs->len; f++) {
            const JsonNode* fnNode = funcs->items[f];
            VmFunc* vf = &mod.funcs[f];
            vf->name = aby_rt_strdup(json_str(json_get(fnNode, "name"), ""));
            vf->regCount = json_int(json_get(fnNode, "registerCount"), 8);
            if (vf->regCount < 8) vf->regCount = 8;

            const JsonNode* pregs = json_get(fnNode, "paramRegs");
            if (pregs && pregs->kind == J_ARR) {
                vf->paramCount = pregs->len;
                vf->paramRegs = (int*)aby_rt_alloc(sizeof(int) * (pregs->len + 1));
                for (size_t p = 0; p < pregs->len; p++) {
                    vf->paramRegs[p] = json_int(pregs->items[p], (int)p);
                }
            }

            const JsonNode* codeArr = json_get(fnNode, "code");
            if (codeArr && codeArr->kind == J_ARR) {
                vf->codeLen = codeArr->len;
                vf->code = (VmOp*)aby_rt_alloc(sizeof(VmOp) * (codeArr->len + 1));
                for (size_t i = 0; i < codeArr->len; i++) {
                    const JsonNode* opNode = codeArr->items[i];
                    VmOp* vo = &vf->code[i];
                    vo->op = parse_op_kind(json_str(json_get(opNode, "op"), "RET"));
                    vo->dst = json_int(json_get(opNode, "dst"), 0);
                    const JsonNode* srcNode = json_get(opNode, "src");
                    vo->has_src = (srcNode && srcNode->kind == J_NUM) ? 1 : 0;
                    vo->src = json_int(srcNode, 0);
                    vo->left = json_int(json_get(opNode, "left"), 0);
                    vo->right = json_int(json_get(opNode, "right"), 0);
                    vo->cond = json_int(json_get(opNode, "cond"), 0);
                    vo->ip = json_int(json_get(opNode, "ip"), 0);
                    vo->constIdx = json_int(json_get(opNode, "constIdx"), 0);
                    vo->index = json_int(json_get(opNode, "index"), 0);

                    if (vo->op == OP_BIN_OP) {
                        vo->text = aby_rt_strdup(json_str(json_get(opNode, "binOp"), "+"));
                    } else if (vo->op == OP_UNARY_OP) {
                        vo->text = aby_rt_strdup(json_str(json_get(opNode, "unaryOp"), "-"));
                    } else if (vo->op == OP_CALL) {
                        vo->text = aby_rt_strdup(json_str(json_get(opNode, "callee"), ""));
                    } else if (vo->op == OP_MAKE_ADT || vo->op == OP_MATCH_TAG) {
                        vo->text = aby_rt_strdup(json_str(json_get(opNode, "tag"), ""));
                    } else {
                        vo->text = NULL;
                    }

                    const JsonNode* argsNode = vo->op == OP_MAKE_ARRAY ? json_get(opNode, "items") : json_get(opNode, "args");
                    if (argsNode && argsNode->kind == J_ARR) {
                        vo->argc = argsNode->len;
                        vo->args = (int*)aby_rt_alloc(sizeof(int) * (argsNode->len + 1));
                        for (size_t a = 0; a < argsNode->len; a++) {
                            vo->args[a] = json_int(argsNode->items[a], 0);
                        }
                    }
                }
            }
        }
    }
    return mod;
}

static const VmFunc* find_func(const VmModule* mod, const char* name) {
    for (size_t i = mod->funcCount; i > 0; i--) {
        if (strcmp(mod->funcs[i - 1].name, name) == 0) return &mod->funcs[i - 1];
    }
    return NULL;
}

static double val_as_double(const AbyValue* v) {
    if (v->kind == ABY_VAL_FLOAT) return v->as.f;
    if (v->kind == ABY_VAL_INT) return (double)v->as.i;
    if (v->kind == ABY_VAL_BOOL) return v->as.b ? 1.0 : 0.0;
    return 0.0;
}

static int64_t val_as_int(const AbyValue* v) {
    if (v->kind == ABY_VAL_INT) return v->as.i;
    if (v->kind == ABY_VAL_FLOAT) return (int64_t)v->as.f;
    if (v->kind == ABY_VAL_BOOL) return v->as.b ? 1 : 0;
    return 0;
}

static AbyValue exec_builtin(const char* callee, const AbyValue* args, size_t argc) {
    if (strcmp(callee, "kwan") == 0 || strcmp(callee, "len") == 0 || strcmp(callee, "kar_wach") == 0 || strcmp(callee, "strlen") == 0) {
        if (argc < 1) return aby_val_int(0);
        if (args[0].kind == ABY_VAL_ARR && args[0].as.arr) return aby_val_int((int64_t)args[0].as.arr->len);
        if (args[0].kind == ABY_VAL_MAP) return aby_val_int((int64_t)args[0].as.map.len);
        if (args[0].kind == ABY_VAL_STR && args[0].as.s) return aby_val_int((int64_t)strlen(args[0].as.s));
        return aby_val_int(0);
    }
    if (strcmp(callee, "kwano") == 0 || strcmp(callee, "range") == 0) {
        int64_t n = argc >= 1 ? val_as_int(&args[0]) : 0;
        if (n < 0) n = 0;
        if (n > 10000) n = 10000;
        AbyValue arr = aby_val_array((size_t)n);
        for (int64_t i = 0; i < n; i++) aby_array_push(&arr, aby_val_int(i));
        return arr;
    }
    if (strcmp(callee, "medi") == 0 || strcmp(callee, "medo") == 0 || strcmp(callee, "push") == 0) {
        if (argc >= 2 && args[0].kind == ABY_VAL_ARR) {
            AbyValue arr = args[0];
            aby_array_push(&arr, args[1]);
            return arr;
        }
        return aby_val_unit();
    }
    if (strcmp(callee, "lok_wach") == 0 || strcmp(callee, "wach") == 0 || strcmp(callee, "kawo_wach") == 0) {
        if (argc < 1) return aby_val_str("");
        char* s = aby_value_to_cstr(&args[0]);
        AbyValue res = aby_val_str(s);
        aby_rt_free(s);
        return res;
    }
    if (strcmp(callee, "lok_namba") == 0 || strcmp(callee, "namba") == 0 || strcmp(callee, "kawo_namba") == 0) {
        if (argc < 1) return aby_val_int(0);
        return aby_val_int(val_as_int(&args[0]));
    }
    if (strcmp(callee, "lany_piny") == 0 || strcmp(callee, "malloc") == 0) {
        return aby_val_int(0x2000);
    }
    if (strcmp(callee, "gol_piny") == 0 || strcmp(callee, "free") == 0) {
        return aby_val_unit();
    }
    if (strcmp(callee, "tong") == 0) {
        if (argc < 3 || args[0].kind != ABY_VAL_STR) return aby_val_str("");
        const char* s = args[0].as.s ? args[0].as.s : "";
        size_t slen = strlen(s);
        int64_t start = val_as_int(&args[1]);
        int64_t end = val_as_int(&args[2]);
        if (start < 0) start = 0;
        if (end < start) end = start;
        if ((size_t)start >= slen) return aby_val_str("");
        if ((size_t)end > slen) end = (int64_t)slen;
        size_t len = (size_t)(end - start);
        char* sub = (char*)aby_rt_alloc(len + 1);
        memcpy(sub, s + start, len);
        sub[len] = '\0';
        AbyValue res = aby_val_str(sub);
        aby_rt_free(sub);
        return res;
    }
    if (strcmp(callee, "yath_gc") == 0 || strcmp(callee, "yath_gc_percent") == 0) {
        const char* s = (argc >= 1 && args[0].kind == ABY_VAL_STR) ? args[0].as.s : "";
        return aby_val_float(aby_yath_gc_percent(s));
    }
    if (strcmp(callee, "yath_p_bor") == 0 || strcmp(callee, "pim_bor") == 0) {
        const char* s1 = (argc >= 1 && args[0].kind == ABY_VAL_STR) ? args[0].as.s : "";
        const char* s2 = (argc >= 2 && args[1].kind == ABY_VAL_STR) ? args[1].as.s : "";
        return aby_val_float(aby_yath_p_distance(s1, s2));
    }
    if (strcmp(callee, "yath_lok_rna") == 0) {
        const char* s = (argc >= 1 && args[0].kind == ABY_VAL_STR) ? args[0].as.s : "";
        char* rna = aby_yath_transcribe_rna(s);
        AbyValue v = aby_val_str(rna);
        aby_rt_free(rna);
        return v;
    }
    if (strcmp(callee, "yath_kien_dna") == 0) {
        const char* s = (argc >= 1 && args[0].kind == ABY_VAL_STR) ? args[0].as.s : "";
        char* rc = aby_yath_reverse_complement(s);
        AbyValue v = aby_val_str(rc);
        aby_rt_free(rc);
        return v;
    }
    if (strcmp(callee, "sim_betri") == 0) {
        return aby_val_int(100);
    }
    if (strcmp(callee, "rieko_machiegni") == 0) {
        if (argc < 2 || args[0].kind != ABY_VAL_ARR || args[1].kind != ABY_VAL_ARR || !args[0].as.arr || !args[1].as.arr) {
            return aby_val_float(0.0);
        }
        size_t n = args[0].as.arr->len < args[1].as.arr->len ? args[0].as.arr->len : args[1].as.arr->len;
        if (n == 0) return aby_val_float(0.0);
        double dot = 0.0, magA = 0.0, magB = 0.0;
        for (size_t i = 0; i < n; i++) {
            double a = val_as_double(&args[0].as.arr->items[i]);
            double b = val_as_double(&args[1].as.arr->items[i]);
            dot += a * b;
            magA += a * a;
            magB += b * b;
        }
        if (magA == 0.0 || magB == 0.0) return aby_val_float(0.0);
        return aby_val_float(dot / (sqrt(magA) * sqrt(magB)));
    }
    if (strcmp(callee, "nyis") == 0 || strcmp(callee, "nyis_luor") == 0) {
        for (size_t i = 0; i < argc; i++) {
            if (i > 0) putchar(' ');
            aby_print_value(&args[i]);
        }
        putchar('\n');
        return aby_val_unit();
    }
    return aby_val_unit();
}

static AbyValue exec_func(const VmModule* mod, const VmFunc* fn, const AbyValue* callArgs, size_t argc, int depth) {
    if (!fn || depth > 256) return aby_val_unit();
    AbyValue* regs = (AbyValue*)aby_rt_alloc(sizeof(AbyValue) * (size_t)(fn->regCount + 4));
    for (size_t i = 0; i < fn->paramCount && i < argc; i++) {
        int pr = fn->paramRegs[i];
        if (pr >= 0 && pr < fn->regCount) regs[pr] = callArgs[i];
    }

    size_t ip = 0;
    size_t steps = 0;
    AbyValue retVal = aby_val_unit();

    while (ip < fn->codeLen && steps < 1000000) {
        steps++;
        const VmOp* op = &fn->code[ip];
        switch (op->op) {
            case OP_LOAD_CONST:
                if ((size_t)op->constIdx < mod->constCount) {
                    regs[op->dst] = mod->constants[op->constIdx];
                }
                ip++;
                break;
            case OP_COPY:
            case OP_MOVE:
            case OP_BORROW:
                regs[op->dst] = regs[op->src];
                ip++;
                break;
            case OP_DROP:
                ip++;
                break;
            case OP_BIN_OP: {
                AbyValue lv = regs[op->left];
                AbyValue rv = regs[op->right];
                const char* bop = op->text ? op->text : "+";
                if (strcmp(bop, "+") == 0) {
                    if (lv.kind == ABY_VAL_STR || rv.kind == ABY_VAL_STR) {
                        char* ls = aby_value_to_cstr(&lv);
                        char* rs = aby_value_to_cstr(&rv);
                        char* cat = (char*)aby_rt_alloc(strlen(ls) + strlen(rs) + 1);
                        strcpy(cat, ls);
                        strcat(cat, rs);
                        regs[op->dst] = aby_val_str(cat);
                        aby_rt_free(ls);
                        aby_rt_free(rs);
                        aby_rt_free(cat);
                    } else if (lv.kind == ABY_VAL_FLOAT || rv.kind == ABY_VAL_FLOAT) {
                        regs[op->dst] = aby_val_float(val_as_double(&lv) + val_as_double(&rv));
                    } else {
                        regs[op->dst] = aby_val_int(val_as_int(&lv) + val_as_int(&rv));
                    }
                } else if (strcmp(bop, "-") == 0) {
                    if (lv.kind == ABY_VAL_FLOAT || rv.kind == ABY_VAL_FLOAT) {
                        regs[op->dst] = aby_val_float(val_as_double(&lv) - val_as_double(&rv));
                    } else {
                        regs[op->dst] = aby_val_int(val_as_int(&lv) - val_as_int(&rv));
                    }
                } else if (strcmp(bop, "*") == 0) {
                    if (lv.kind == ABY_VAL_FLOAT || rv.kind == ABY_VAL_FLOAT) {
                        regs[op->dst] = aby_val_float(val_as_double(&lv) * val_as_double(&rv));
                    } else {
                        regs[op->dst] = aby_val_int(val_as_int(&lv) * val_as_int(&rv));
                    }
                } else if (strcmp(bop, "/") == 0) {
                    double d = val_as_double(&rv);
                    regs[op->dst] = d == 0.0 ? aby_val_int(0)
                        : ((lv.kind == ABY_VAL_FLOAT || rv.kind == ABY_VAL_FLOAT)
                            ? aby_val_float(val_as_double(&lv) / d)
                            : aby_val_int(val_as_int(&lv) / (val_as_int(&rv) ? val_as_int(&rv) : 1)));
                } else if (strcmp(bop, "%") == 0) {
                    int64_t r = val_as_int(&rv);
                    regs[op->dst] = aby_val_int(r ? val_as_int(&lv) % r : 0);
                } else if (strcmp(bop, ">") == 0 || strcmp(bop, "moloyo") == 0) {
                    regs[op->dst] = aby_val_bool(val_as_double(&lv) > val_as_double(&rv));
                } else if (strcmp(bop, "<") == 0) {
                    regs[op->dst] = aby_val_bool(val_as_double(&lv) < val_as_double(&rv));
                } else if (strcmp(bop, ">=") == 0) {
                    regs[op->dst] = aby_val_bool(val_as_double(&lv) >= val_as_double(&rv));
                } else if (strcmp(bop, "<=") == 0) {
                    regs[op->dst] = aby_val_bool(val_as_double(&lv) <= val_as_double(&rv));
                } else if (strcmp(bop, "==") == 0) {
                    if (lv.kind == ABY_VAL_STR && rv.kind == ABY_VAL_STR) {
                        regs[op->dst] = aby_val_bool(strcmp(lv.as.s ? lv.as.s : "", rv.as.s ? rv.as.s : "") == 0);
                    } else {
                        regs[op->dst] = aby_val_bool(val_as_double(&lv) == val_as_double(&rv));
                    }
                } else if (strcmp(bop, "!=") == 0) {
                    regs[op->dst] = aby_val_bool(val_as_double(&lv) != val_as_double(&rv));
                } else if (strcmp(bop, "and") == 0 || strcmp(bop, "kod") == 0) {
                    regs[op->dst] = aby_val_bool(aby_is_truthy(&lv) && aby_is_truthy(&rv));
                } else if (strcmp(bop, "or") == 0 || strcmp(bop, "kata") == 0) {
                    regs[op->dst] = aby_val_bool(aby_is_truthy(&lv) || aby_is_truthy(&rv));
                }
                ip++;
                break;
            }
            case OP_UNARY_OP: {
                AbyValue v = regs[op->src];
                if (op->text && (strcmp(op->text, "not") == 0 || strcmp(op->text, "ok") == 0)) {
                    regs[op->dst] = aby_val_bool(!aby_is_truthy(&v));
                } else if (v.kind == ABY_VAL_FLOAT) {
                    regs[op->dst] = aby_val_float(-v.as.f);
                } else {
                    regs[op->dst] = aby_val_int(-val_as_int(&v));
                }
                ip++;
                break;
            }
            case OP_MAKE_ARRAY: {
                AbyValue arr = aby_val_array(op->argc);
                for (size_t i = 0; i < op->argc; i++) {
                    aby_array_push(&arr, regs[op->args[i]]);
                }
                regs[op->dst] = arr;
                ip++;
                break;
            }
            case OP_MAKE_ADT: {
                AbyValue v;
                memset(&v, 0, sizeof(v));
                v.kind = ABY_VAL_ADT;
                v.as.adt.tag = aby_rt_strdup(op->text ? op->text : "Onge");
                v.as.adt.payload = (AbyValue*)aby_rt_alloc(sizeof(AbyValue));
                *v.as.adt.payload = regs[op->src];
                regs[op->dst] = v;
                ip++;
                break;
            }
            case OP_EXTRACT_ADT: {
                AbyValue src = regs[op->src];
                if (src.kind == ABY_VAL_ADT && src.as.adt.payload) {
                    regs[op->dst] = *src.as.adt.payload;
                } else {
                    regs[op->dst] = aby_val_unit();
                }
                ip++;
                break;
            }
            case OP_MATCH_TAG: {
                AbyValue src = regs[op->src];
                int match = (src.kind == ABY_VAL_ADT && src.as.adt.tag && op->text && strcmp(src.as.adt.tag, op->text) == 0);
                regs[op->dst] = aby_val_bool(match);
                ip++;
                break;
            }
            case OP_CALL: {
                AbyValue* cargs = (AbyValue*)aby_rt_alloc(sizeof(AbyValue) * (op->argc + 1));
                for (size_t i = 0; i < op->argc; i++) cargs[i] = regs[op->args[i]];
                const VmFunc* target = op->text ? find_func(mod, op->text) : NULL;
                if (target) {
                    regs[op->dst] = exec_func(mod, target, cargs, op->argc, depth + 1);
                } else {
                    regs[op->dst] = exec_builtin(op->text ? op->text : "", cargs, op->argc);
                }
                aby_rt_free(cargs);
                ip++;
                break;
            }
            case OP_YIELD:
                ip++;
                break;
            case OP_PRINT: {
                for (size_t i = 0; i < op->argc; i++) {
                    if (i > 0) putchar(' ');
                    aby_print_value(&regs[op->args[i]]);
                }
                putchar('\n');
                ip++;
                break;
            }
            case OP_JMP:
                ip = (size_t)op->ip;
                break;
            case OP_JZ:
                if (!aby_is_truthy(&regs[op->cond])) ip = (size_t)op->ip;
                else ip++;
                break;
            case OP_RET:
                if (op->has_src) retVal = regs[op->src];
                aby_rt_free(regs);
                return retVal;
        }
    }

    aby_rt_free(regs);
    return retVal;
}

int main(int argc, char** argv) {
    if (argc < 2) {
        fprintf(stderr, "Usage: abuya-native <module.abyc>\n");
        return 1;
    }

    FILE* fp = fopen(argv[1], "rb");
    if (!fp) {
        fprintf(stderr, "abuya-native: cannot open '%s'\n", argv[1]);
        return 1;
    }

    fseek(fp, 0, SEEK_END);
    long fsize = ftell(fp);
    fseek(fp, 0, SEEK_SET);
    if (fsize < 12) {
        fclose(fp);
        fprintf(stderr, "abuya-native: invalid .abyc file (too small)\n");
        return 1;
    }

    unsigned char* raw = (unsigned char*)aby_rt_alloc((size_t)fsize + 1);
    size_t nread = fread(raw, 1, (size_t)fsize, fp);
    fclose(fp);
    raw[nread] = '\0';

    if (memcmp(raw, "ABYC", 4) != 0) {
        aby_rt_free(raw);
        fprintf(stderr, "abuya-native: invalid magic header (expected ABYC)\n");
        return 1;
    }

    uint32_t payload_len = ((uint32_t)raw[8] << 24) | ((uint32_t)raw[9] << 16) | ((uint32_t)raw[10] << 8) | (uint32_t)raw[11];
    if (12 + payload_len > nread) {
        payload_len = (uint32_t)(nread - 12);
    }

    const char* json_ptr = (const char*)(raw + 12);
    aby_rt_init();
    JsonNode* root = parse_json_value(&json_ptr);
    VmModule mod = decode_module(root);

    const VmFunc* entry = find_func(&mod, "__main__");
    if (!entry && mod.funcCount > 0) entry = &mod.funcs[mod.funcCount - 1];
    if (!entry) {
        fprintf(stderr, "abuya-native: no __main__ entry point in '%s'\n", argv[1]);
        return 1;
    }

    AbyValue res = exec_func(&mod, entry, NULL, 0, 0);
    if (res.kind != ABY_VAL_UNIT) {
        char* s = aby_value_to_cstr(&res);
        printf("=> %s\n", s);
        aby_rt_free(s);
    }

    aby_rt_shutdown();
    aby_rt_free(raw);
    return 0;
}
