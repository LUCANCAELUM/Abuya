#define _POSIX_C_SOURCE 200809L
#include "abuya_rt.h"

#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef struct AbyAllocNode {
    void *ptr;
    size_t size;
    struct AbyAllocNode *next;
} AbyAllocNode;

static AbyAllocNode *g_alloc_head = NULL;
static AbyRegionStats g_stats = {0, 0, 0, 0};
static int g_argc = 0;
static char **g_argv = NULL;

static void *aby_track_malloc(size_t sz) {
    size_t actual = sz > 0 ? sz : 1;
    void *p = calloc(1, actual);
    if (!p) {
        fprintf(stderr, "abuya_rt: out of memory (%zu bytes)\n", actual);
        exit(1);
    }
    AbyAllocNode *node = (AbyAllocNode *)malloc(sizeof(AbyAllocNode));
    if (!node) {
        fprintf(stderr, "abuya_rt: out of memory tracking allocation\n");
        exit(1);
    }
    node->ptr = p;
    node->size = actual;
    node->next = g_alloc_head;
    g_alloc_head = node;
    g_stats.alloc_count += 1;
    g_stats.live_bytes += actual;
    if (g_stats.live_bytes > g_stats.peak_bytes) {
        g_stats.peak_bytes = g_stats.live_bytes;
    }
    return p;
}

static char *aby_strdup(const char *src) {
    if (!src) src = "";
    size_t len = strlen(src);
    char *dst = (char *)aby_track_malloc(len + 1);
    memcpy(dst, src, len);
    dst[len] = '\0';
    return dst;
}

void aby_runtime_init(int argc, char **argv) {
    g_argc = argc;
    g_argv = argv;
    memset(&g_stats, 0, sizeof(g_stats));
}

void aby_runtime_shutdown(void) {
    AbyAllocNode *cur = g_alloc_head;
    while (cur) {
        AbyAllocNode *next = cur->next;
        free(cur->ptr);
        free(cur);
        cur = next;
    }
    g_alloc_head = NULL;
    g_stats.live_bytes = 0;
}

AbyRegionStats aby_runtime_stats(void) {
    return g_stats;
}

AbyVal aby_unit(void) {
    AbyVal v;
    v.kind = ABY_UNIT;
    v.as.i = 0;
    return v;
}

AbyVal aby_int(int64_t val) {
    AbyVal v;
    v.kind = ABY_INT;
    v.as.i = val;
    return v;
}

AbyVal aby_float(double val) {
    AbyVal v;
    v.kind = ABY_FLOAT;
    v.as.f = val;
    return v;
}

AbyVal aby_bool(int val) {
    AbyVal v;
    v.kind = ABY_BOOL;
    v.as.b = val ? 1 : 0;
    return v;
}

AbyVal aby_str(const char *s) {
    AbyVal v;
    v.kind = ABY_STR;
    v.as.s = aby_strdup(s ? s : "");
    return v;
}

AbyVal aby_borrow(AbyVal v) {
    return v;
}

AbyVal aby_make_array(size_t count, const AbyVal *items) {
    AbyArray *arr = (AbyArray *)aby_track_malloc(sizeof(AbyArray));
    arr->len = count;
    arr->cap = count > 0 ? count : 4;
    arr->items = (AbyVal *)aby_track_malloc(sizeof(AbyVal) * arr->cap);
    for (size_t i = 0; i < count; i++) {
        arr->items[i] = items[i];
    }
    AbyVal v;
    v.kind = ABY_ARRAY;
    v.as.arr = arr;
    return v;
}

AbyVal aby_make_adt(const char *tag, AbyVal payload) {
    AbyAdt *adt = (AbyAdt *)aby_track_malloc(sizeof(AbyAdt));
    adt->tag = aby_strdup(tag ? tag : "Onge");
    adt->len = 1;
    adt->fields = (AbyVal *)aby_track_malloc(sizeof(AbyVal));
    adt->fields[0] = payload;
    AbyVal v;
    v.kind = ABY_ADT;
    v.as.adt = adt;
    return v;
}

void aby_drop(AbyVal *slot, const char *name) {
    (void)name;
    if (slot) {
        *slot = aby_unit();
        g_stats.drop_count += 1;
    }
}

int aby_is_truthy(AbyVal v) {
    switch (v.kind) {
        case ABY_BOOL:
            return v.as.b != 0;
        case ABY_INT:
            return v.as.i != 0;
        case ABY_FLOAT:
            return v.as.f != 0.0;
        case ABY_STR:
            return v.as.s && v.as.s[0] != '\0';
        case ABY_ARRAY:
            return v.as.arr && v.as.arr->len > 0;
        case ABY_ADT:
            return v.as.adt &&
                   (strcmp(v.as.adt->tag, "Yie") == 0 ||
                    strcmp(v.as.adt->tag, "Nitie") == 0);
        case ABY_UNIT:
        default:
            return 0;
    }
}

char *aby_format_alloc(AbyVal v) {
    char buf[128];
    switch (v.kind) {
        case ABY_INT:
            snprintf(buf, sizeof(buf), "%lld", (long long)v.as.i);
            return aby_strdup(buf);
        case ABY_FLOAT: {
            if (floor(v.as.f) == v.as.f && fabs(v.as.f) < 1e15) {
                snprintf(buf, sizeof(buf), "%.1f", v.as.f);
            } else {
                snprintf(buf, sizeof(buf), "%.15g", v.as.f);
            }
            return aby_strdup(buf);
        }
        case ABY_BOOL:
            return aby_strdup(v.as.b ? "adiera" : "miriambo");
        case ABY_STR:
            return aby_strdup(v.as.s ? v.as.s : "");
        case ABY_UNIT:
            return aby_strdup("()");
        case ABY_ARRAY: {
            if (!v.as.arr || v.as.arr->len == 0) {
                return aby_strdup("[]");
            }
            size_t cap = 64;
            char *out = (char *)aby_track_malloc(cap);
            size_t pos = 0;
            out[pos++] = '[';
            for (size_t i = 0; i < v.as.arr->len; i++) {
                char *item_s = aby_format_alloc(v.as.arr->items[i]);
                size_t ilen = strlen(item_s);
                size_t need = pos + ilen + 4;
                if (need > cap) {
                    while (cap < need) cap *= 2;
                    char *grown = (char *)aby_track_malloc(cap);
                    memcpy(grown, out, pos);
                    out = grown;
                }
                if (i > 0) {
                    out[pos++] = ',';
                    out[pos++] = ' ';
                }
                memcpy(out + pos, item_s, ilen);
                pos += ilen;
            }
            out[pos++] = ']';
            out[pos] = '\0';
            return out;
        }
        case ABY_ADT: {
            if (!v.as.adt) return aby_strdup("Onge");
            if (v.as.adt->len > 0 && v.as.adt->fields) {
                char *inner = aby_format_alloc(v.as.adt->fields[0]);
                size_t len = strlen(v.as.adt->tag) + strlen(inner) + 4;
                char *out = (char *)aby_track_malloc(len);
                snprintf(out, len, "%s(%s)", v.as.adt->tag, inner);
                return out;
            }
            return aby_strdup(v.as.adt->tag);
        }
    }
    return aby_strdup("()");
}

AbyVal aby_match_tag(AbyVal subj, const char *tag) {
    if (subj.kind != ABY_ADT || !subj.as.adt || !tag) {
        return aby_bool(0);
    }
    return aby_bool(strcmp(subj.as.adt->tag, tag) == 0);
}

AbyVal aby_extract_adt(AbyVal subj, size_t index) {
    if (subj.kind != ABY_ADT || !subj.as.adt || index >= subj.as.adt->len) {
        return aby_unit();
    }
    return subj.as.adt->fields[index];
}

static double aby_as_double(AbyVal v) {
    if (v.kind == ABY_FLOAT) return v.as.f;
    if (v.kind == ABY_INT) return (double)v.as.i;
    if (v.kind == ABY_BOOL) return v.as.b ? 1.0 : 0.0;
    return 0.0;
}

AbyVal aby_binop(const char *op, AbyVal left, AbyVal right) {
    if (!op) return aby_unit();

    if (strcmp(op, "+") == 0 && (left.kind == ABY_STR || right.kind == ABY_STR)) {
        char *ls = aby_format_alloc(left);
        char *rs = aby_format_alloc(right);
        size_t len = strlen(ls) + strlen(rs) + 1;
        char *joined = (char *)aby_track_malloc(len);
        memcpy(joined, ls, strlen(ls));
        memcpy(joined + strlen(ls), rs, strlen(rs) + 1);
        AbyVal out;
        out.kind = ABY_STR;
        out.as.s = joined;
        return out;
    }

    if (left.kind == ABY_INT && right.kind == ABY_INT) {
        int64_t a = left.as.i;
        int64_t b = right.as.i;
        if (strcmp(op, "+") == 0) return aby_int(a + b);
        if (strcmp(op, "-") == 0) return aby_int(a - b);
        if (strcmp(op, "*") == 0) return aby_int(a * b);
        if (strcmp(op, "/") == 0) {
            if (b == 0) { fprintf(stderr, "abuya_rt: division by zero\n"); exit(1); }
            return aby_int(a / b);
        }
        if (strcmp(op, "%") == 0) {
            if (b == 0) { fprintf(stderr, "abuya_rt: modulo by zero\n"); exit(1); }
            return aby_int(a % b);
        }
        if (strcmp(op, "==") == 0) return aby_bool(a == b);
        if (strcmp(op, "!=") == 0) return aby_bool(a != b);
        if (strcmp(op, "<") == 0) return aby_bool(a < b);
        if (strcmp(op, "<=") == 0) return aby_bool(a <= b);
        if (strcmp(op, ">") == 0 || strcmp(op, "moloyo") == 0) return aby_bool(a > b);
        if (strcmp(op, ">=") == 0) return aby_bool(a >= b);
    }

    if ((left.kind == ABY_FLOAT || left.kind == ABY_INT) &&
        (right.kind == ABY_FLOAT || right.kind == ABY_INT)) {
        double a = aby_as_double(left);
        double b = aby_as_double(right);
        if (strcmp(op, "+") == 0) return aby_float(a + b);
        if (strcmp(op, "-") == 0) return aby_float(a - b);
        if (strcmp(op, "*") == 0) return aby_float(a * b);
        if (strcmp(op, "/") == 0) {
            if (b == 0.0) { fprintf(stderr, "abuya_rt: division by zero\n"); exit(1); }
            return aby_float(a / b);
        }
        if (strcmp(op, "==") == 0) return aby_bool(a == b);
        if (strcmp(op, "!=") == 0) return aby_bool(a != b);
        if (strcmp(op, "<") == 0) return aby_bool(a < b);
        if (strcmp(op, "<=") == 0) return aby_bool(a <= b);
        if (strcmp(op, ">") == 0 || strcmp(op, "moloyo") == 0) return aby_bool(a > b);
        if (strcmp(op, ">=") == 0) return aby_bool(a >= b);
    }

    if (strcmp(op, "and") == 0 || strcmp(op, "kod") == 0) {
        return aby_bool(aby_is_truthy(left) && aby_is_truthy(right));
    }
    if (strcmp(op, "or") == 0 || strcmp(op, "kata") == 0) {
        return aby_bool(aby_is_truthy(left) || aby_is_truthy(right));
    }
    if (strcmp(op, "==") == 0) {
        char *ls = aby_format_alloc(left);
        char *rs = aby_format_alloc(right);
        return aby_bool(strcmp(ls, rs) == 0);
    }
    if (strcmp(op, "!=") == 0) {
        char *ls = aby_format_alloc(left);
        char *rs = aby_format_alloc(right);
        return aby_bool(strcmp(ls, rs) != 0);
    }
    return aby_unit();
}

AbyVal aby_unaryop(const char *op, AbyVal val) {
    if (!op) return val;
    if (strcmp(op, "-") == 0) {
        if (val.kind == ABY_INT) return aby_int(-val.as.i);
        if (val.kind == ABY_FLOAT) return aby_float(-val.as.f);
    }
    if (strcmp(op, "not") == 0 || strcmp(op, "ok") == 0) {
        return aby_bool(!aby_is_truthy(val));
    }
    return val;
}

void aby_print(size_t count, const AbyVal *args) {
    for (size_t i = 0; i < count; i++) {
        char *s = aby_format_alloc(args[i]);
        if (i > 0) fputc(' ', stdout);
        fputs(s, stdout);
    }
    fputc('\n', stdout);
}

static uint32_t aby_fnv1a_32(const char *data, size_t len) {
    uint32_t h = 2166136261u;
    for (size_t i = 0; i < len; i++) {
        h ^= (uint8_t)data[i];
        h *= 16777619u;
    }
    return h;
}

AbyVal aby_call_builtin(const char *callee, size_t argc, const AbyVal *args) {
    if (!callee) return aby_unit();

    if (strcmp(callee, "kwan") == 0 && argc >= 1) {
        AbyVal a = args[0];
        if (a.kind == ABY_ARRAY && a.as.arr) return aby_int((int64_t)a.as.arr->len);
        if (a.kind == ABY_STR && a.as.s) return aby_int((int64_t)strlen(a.as.s));
        return aby_int(0);
    }
    if ((strcmp(callee, "wach") == 0 || strcmp(callee, "kawo_wach") == 0) && argc >= 1) {
        return aby_str(aby_format_alloc(args[0]));
    }
    if ((strcmp(callee, "namba") == 0 || strcmp(callee, "kawo_namba") == 0) && argc >= 1) {
        AbyVal a = args[0];
        if (a.kind == ABY_INT) return a;
        if (a.kind == ABY_FLOAT) return aby_int((int64_t)a.as.f);
        if (a.kind == ABY_BOOL) return aby_int(a.as.b ? 1 : 0);
        if (a.kind == ABY_STR && a.as.s) return aby_int(strtoll(a.as.s, NULL, 10));
        return aby_int(0);
    }
    if (strcmp(callee, "kawo") == 0 && argc >= 2) {
        AbyVal col = args[0];
        AbyVal idxVal = args[1];
        if (col.kind == ABY_ARRAY && col.as.arr && idxVal.kind == ABY_INT) {
            int64_t idx = idxVal.as.i;
            if (idx >= 0 && (size_t)idx < col.as.arr->len) {
                return col.as.arr->items[idx];
            }
            return aby_unit();
        }
        if (col.kind == ABY_STR && col.as.s && idxVal.kind == ABY_INT) {
            int64_t idx = idxVal.as.i;
            size_t slen = strlen(col.as.s);
            if (idx >= 0 && (size_t)idx < slen) {
                char buf[2] = { col.as.s[idx], '\0' };
                return aby_str(buf);
            }
            return aby_str("");
        }
        return aby_unit();
    }
    if (strcmp(callee, "medo") == 0 && argc >= 2) {
        AbyVal col = args[0];
        AbyVal item = args[1];
        if (col.kind == ABY_ARRAY && col.as.arr) {
            size_t newLen = col.as.arr->len + 1;
            AbyVal *items = (AbyVal *)aby_track_malloc(sizeof(AbyVal) * newLen);
            for (size_t i = 0; i < col.as.arr->len; i++) items[i] = col.as.arr->items[i];
            items[col.as.arr->len] = item;
            return aby_make_array(newLen, items);
        }
        return col;
    }
    if (strcmp(callee, "fnv1a_wach") == 0 && argc >= 1) {
        char *s = aby_format_alloc(args[0]);
        uint32_t h = aby_fnv1a_32(s, strlen(s));
        return aby_int((int64_t)h);
    }
    if (strcmp(callee, "sub_wach") == 0 && argc >= 3) {
        char *s = aby_format_alloc(args[0]);
        size_t slen = strlen(s);
        int64_t start = args[1].kind == ABY_INT ? args[1].as.i : 0;
        int64_t end = args[2].kind == ABY_INT ? args[2].as.i : (int64_t)slen;
        if (start < 0) start = 0;
        if ((size_t)start > slen) start = (int64_t)slen;
        if (end < start) end = start;
        if ((size_t)end > slen) end = (int64_t)slen;
        size_t outLen = (size_t)(end - start);
        char *out = (char *)aby_track_malloc(outLen + 1);
        memcpy(out, s + start, outLen);
        out[outLen] = '\0';
        AbyVal r;
        r.kind = ABY_STR;
        r.as.s = out;
        return r;
    }
    if (strcmp(callee, "piny_som") == 0 && argc >= 1) {
        char *path = aby_format_alloc(args[0]);
        FILE *f = fopen(path, "rb");
        if (!f) return aby_str("");
        fseek(f, 0, SEEK_END);
        long sz = ftell(f);
        fseek(f, 0, SEEK_SET);
        if (sz < 0) sz = 0;
        char *buf = (char *)aby_track_malloc((size_t)sz + 1);
        size_t rd = fread(buf, 1, (size_t)sz, f);
        buf[rd] = '\0';
        fclose(f);
        AbyVal r;
        r.kind = ABY_STR;
        r.as.s = buf;
        return r;
    }
    if (strcmp(callee, "piny_ndik") == 0 && argc >= 2) {
        char *path = aby_format_alloc(args[0]);
        char *data = aby_format_alloc(args[1]);
        FILE *f = fopen(path, "wb");
        if (!f) return aby_bool(0);
        size_t len = strlen(data);
        size_t wr = fwrite(data, 1, len, f);
        fclose(f);
        return aby_bool(wr == len);
    }
    if (strcmp(callee, "piny_args") == 0) {
        if (argc >= 1 && args[0].kind == ABY_INT) {
            int64_t idx = args[0].as.i;
            if (idx >= 0 && idx < g_argc) return aby_str(g_argv[idx]);
            return aby_str("");
        }
        return aby_int((int64_t)g_argc);
    }
    if (strcmp(callee, "rieko_machiegni") == 0 && argc >= 2 &&
        args[0].kind == ABY_ARRAY && args[1].kind == ABY_ARRAY) {
        AbyArray *a = args[0].as.arr;
        AbyArray *b = args[1].as.arr;
        size_t n = a->len < b->len ? a->len : b->len;
        double dot = 0.0, na = 0.0, nb = 0.0;
        for (size_t i = 0; i < n; i++) {
            double x = aby_as_double(a->items[i]);
            double y = aby_as_double(b->items[i]);
            dot += x * y;
            na += x * x;
            nb += y * y;
        }
        double denom = sqrt(na) * sqrt(nb);
        return aby_float(denom > 0.0 ? (dot / denom) : 0.0);
    }
    if (strcmp(callee, "sim_betri") == 0) {
        return aby_int(100);
    }
    if (strcmp(callee, "neno_skirin") == 0 ||
        strcmp(callee, "neno_wach") == 0 ||
        strcmp(callee, "neno_kad") == 0 ||
        strcmp(callee, "neno_pimo") == 0 ||
        strcmp(callee, "sim_nyis_ot") == 0 ||
        strcmp(callee, "kanyo_ket") == 0 ||
        strcmp(callee, "mbui_yo") == 0) {
        return aby_bool(1);
    }
    return aby_unit();
}
