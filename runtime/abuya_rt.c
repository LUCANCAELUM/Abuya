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

static void *aby_track_realloc(void *old_ptr, size_t new_sz) {
    if (!old_ptr) return aby_track_malloc(new_sz);
    size_t actual = new_sz > 0 ? new_sz : 1;
    void *p = realloc(old_ptr, actual);
    if (!p) {
        fprintf(stderr, "abuya_rt: out of memory on realloc (%zu bytes)\n", actual);
        exit(1);
    }
    AbyAllocNode *cur = g_alloc_head;
    while (cur) {
        if (cur->ptr == old_ptr) {
            if (g_stats.live_bytes >= cur->size) g_stats.live_bytes -= cur->size;
            cur->ptr = p;
            cur->size = actual;
            g_stats.live_bytes += actual;
            if (g_stats.live_bytes > g_stats.peak_bytes) {
                g_stats.peak_bytes = g_stats.live_bytes;
            }
            return p;
        }
        cur = cur->next;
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

static char *aby_strndup_safe(const char *src, size_t len) {
    char *dst = (char *)aby_track_malloc(len + 1);
    if (src && len > 0) memcpy(dst, src, len);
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

AbyVal aby_str_n(const char *s, size_t len) {
    AbyVal v;
    v.kind = ABY_STR;
    v.as.s = aby_strndup_safe(s, len);
    return v;
}

AbyVal aby_borrow(AbyVal v) {
    return v;
}

AbyVal aby_make_array(size_t count, const AbyVal *items) {
    AbyArray *arr = (AbyArray *)aby_track_malloc(sizeof(AbyArray));
    arr->len = count;
    arr->cap = count > 4 ? count : 8;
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

AbyVal aby_make_map(void) {
    AbyMap *m = (AbyMap *)aby_track_malloc(sizeof(AbyMap));
    m->len = 0;
    m->cap = 32;
    m->slots = (AbyMapSlot *)aby_track_malloc(sizeof(AbyMapSlot) * m->cap);
    AbyVal v;
    v.kind = ABY_MAP;
    v.as.map = m;
    return v;
}

static uint32_t aby_fnv1a_32(const char *data, size_t len) {
    uint32_t h = 2166136261u;
    for (size_t i = 0; i < len; i++) {
        h ^= (uint8_t)data[i];
        h *= 16777619u;
    }
    return h;
}

static void aby_map_rehash(AbyMap *m, size_t new_cap) {
    AbyMapSlot *old_slots = m->slots;
    size_t old_cap = m->cap;
    m->slots = (AbyMapSlot *)aby_track_malloc(sizeof(AbyMapSlot) * new_cap);
    m->cap = new_cap;
    m->len = 0;
    for (size_t i = 0; i < old_cap; i++) {
        if (old_slots[i].used) {
            size_t mask = new_cap - 1;
            size_t idx = aby_fnv1a_32(old_slots[i].key, strlen(old_slots[i].key)) & mask;
            while (m->slots[idx].used) {
                idx = (idx + 1) & mask;
            }
            m->slots[idx] = old_slots[i];
            m->len += 1;
        }
    }
}

static void aby_map_set(AbyMap *m, const char *key, AbyVal val) {
    if ((m->len + 1) * 10 >= m->cap * 7) {
        aby_map_rehash(m, m->cap * 2);
    }
    size_t mask = m->cap - 1;
    size_t idx = aby_fnv1a_32(key, strlen(key)) & mask;
    while (m->slots[idx].used) {
        if (strcmp(m->slots[idx].key, key) == 0) {
            *m->slots[idx].val = val;
            return;
        }
        idx = (idx + 1) & mask;
    }
    m->slots[idx].used = 1;
    m->slots[idx].key = aby_strdup(key);
    m->slots[idx].val = (AbyVal *)aby_track_malloc(sizeof(AbyVal));
    *m->slots[idx].val = val;
    m->len += 1;
}

static int aby_map_get(AbyMap *m, const char *key, AbyVal *out) {
    if (!m || m->cap == 0) return 0;
    size_t mask = m->cap - 1;
    size_t idx = aby_fnv1a_32(key, strlen(key)) & mask;
    while (m->slots[idx].used) {
        if (strcmp(m->slots[idx].key, key) == 0) {
            if (out) *out = *m->slots[idx].val;
            return 1;
        }
        idx = (idx + 1) & mask;
    }
    return 0;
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
        case ABY_MAP:
            return v.as.map && v.as.map->len > 0;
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
            return v.as.s ? v.as.s : aby_strdup("");
        case ABY_UNIT:
            return aby_strdup("()");
        case ABY_MAP:
            snprintf(buf, sizeof(buf), "<KarLoko#%zu>", v.as.map ? v.as.map->len : 0);
            return aby_strdup(buf);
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
                    out = (char *)aby_track_realloc(out, cap);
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
        size_t llen = strlen(ls);
        size_t rlen = strlen(rs);
        char *joined = (char *)aby_track_malloc(llen + rlen + 1);
        memcpy(joined, ls, llen);
        memcpy(joined + llen, rs, rlen + 1);
        AbyVal out;
        out.kind = ABY_STR;
        out.as.s = joined;
        return out;
    }

    if (left.kind == ABY_STR && right.kind == ABY_STR) {
        int cmp = strcmp(left.as.s ? left.as.s : "", right.as.s ? right.as.s : "");
        if (strcmp(op, "==") == 0) return aby_bool(cmp == 0);
        if (strcmp(op, "!=") == 0) return aby_bool(cmp != 0);
        if (strcmp(op, "<") == 0) return aby_bool(cmp < 0);
        if (strcmp(op, "<=") == 0) return aby_bool(cmp <= 0);
        if (strcmp(op, ">") == 0 || strcmp(op, "moloyo") == 0) return aby_bool(cmp > 0);
        if (strcmp(op, ">=") == 0) return aby_bool(cmp >= 0);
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
        if (left.kind == ABY_BOOL && right.kind == ABY_BOOL) {
            return aby_bool(left.as.b == right.as.b);
        }
        char *ls = aby_format_alloc(left);
        char *rs = aby_format_alloc(right);
        return aby_bool(strcmp(ls, rs) == 0);
    }
    if (strcmp(op, "!=") == 0) {
        if (left.kind == ABY_BOOL && right.kind == ABY_BOOL) {
            return aby_bool(left.as.b != right.as.b);
        }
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

static size_t aby_utf8_scalar_len(const char *s) {
    if (!s) return 0;
    size_t count = 0;
    const unsigned char *p = (const unsigned char *)s;
    while (*p) {
        if ((*p & 0xC0) != 0x80) count++;
        p++;
    }
    return count;
}

static AbyVal aby_array_push_inplace(AbyVal col, AbyVal item) {
    if (col.kind == ABY_ARRAY && col.as.arr) {
        AbyArray *arr = col.as.arr;
        if (arr->len >= arr->cap) {
            size_t new_cap = arr->cap > 0 ? arr->cap * 2 : 8;
            arr->items = (AbyVal *)aby_track_realloc(arr->items, sizeof(AbyVal) * new_cap);
            arr->cap = new_cap;
        }
        arr->items[arr->len++] = item;
        return col;
    }
    return col;
}

AbyVal aby_call_builtin(const char *callee, size_t argc, const AbyVal *args) {
    if (!callee) return aby_unit();

    if (strcmp(callee, "kwan") == 0 && argc >= 1) {
        AbyVal a = args[0];
        if (a.kind == ABY_ARRAY && a.as.arr) return aby_int((int64_t)a.as.arr->len);
        if (a.kind == ABY_MAP && a.as.map) return aby_int((int64_t)a.as.map->len);
        if (a.kind == ABY_STR && a.as.s) return aby_int((int64_t)aby_utf8_scalar_len(a.as.s));
        return aby_int(0);
    }
    if ((strcmp(callee, "kwan_wach") == 0 || strcmp(callee, "strlen") == 0) && argc >= 1) {
        char *s = aby_format_alloc(args[0]);
        return aby_int((int64_t)strlen(s));
    }
    if ((strcmp(callee, "wach_e") == 0 || strcmp(callee, "char_at") == 0) && argc >= 2) {
        char *s = aby_format_alloc(args[0]);
        int64_t idx = args[1].kind == ABY_INT ? args[1].as.i : 0;
        size_t slen = strlen(s);
        if (idx >= 0 && (size_t)idx < slen) {
            return aby_str_n(s + idx, 1);
        }
        return aby_str("");
    }
    if (strcmp(callee, "nukta_namba") == 0 && argc >= 1) {
        char *s = aby_format_alloc(args[0]);
        return aby_int((int64_t)(unsigned char)s[0]);
    }
    if (strcmp(callee, "namba_nukta") == 0 && argc >= 1) {
        int64_t cp = args[0].kind == ABY_INT ? args[0].as.i : 0;
        if (cp <= 0 || cp > 127) return aby_str("");
        char ch = (char)cp;
        return aby_str_n(&ch, 1);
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
    if ((strcmp(callee, "kawo") == 0 || strcmp(callee, "kaw_e") == 0 || strcmp(callee, "__index") == 0) && argc >= 2) {
        AbyVal col = args[0];
        AbyVal idxVal = args[1];
        if (col.kind == ABY_ARRAY && col.as.arr && idxVal.kind == ABY_INT) {
            int64_t idx = idxVal.as.i;
            if (idx >= 0 && (size_t)idx < col.as.arr->len) {
                return col.as.arr->items[idx];
            }
            return aby_unit();
        }
        if (col.kind == ABY_MAP && col.as.map) {
            char *k = aby_format_alloc(idxVal);
            AbyVal found = aby_unit();
            aby_map_get(col.as.map, k, &found);
            return found;
        }
        if (col.kind == ABY_STR && col.as.s && idxVal.kind == ABY_INT) {
            int64_t idx = idxVal.as.i;
            size_t slen = strlen(col.as.s);
            if (idx >= 0 && (size_t)idx < slen) {
                return aby_str_n(col.as.s + idx, 1);
            }
            return aby_str("");
        }
        return aby_unit();
    }
    if ((strcmp(callee, "medo") == 0 || strcmp(callee, "medi") == 0 || strcmp(callee, "push") == 0) && argc >= 2) {
        return aby_array_push_inplace(args[0], args[1]);
    }
    if (strcmp(callee, "gol") == 0 && argc >= 1) {
        AbyVal col = args[0];
        if (col.kind == ABY_ARRAY && col.as.arr && col.as.arr->len > 0) {
            return col.as.arr->items[--col.as.arr->len];
        }
        return aby_unit();
    }
    if (strcmp(callee, "ket_e") == 0 && argc >= 3) {
        AbyVal col = args[0];
        if (col.kind == ABY_ARRAY && col.as.arr && args[1].kind == ABY_INT) {
            int64_t idx = args[1].as.i;
            if (idx >= 0 && (size_t)idx < col.as.arr->len) {
                col.as.arr->items[idx] = args[2];
            }
        }
        return col;
    }
    if (strcmp(callee, "karloko_los") == 0) {
        return aby_make_map();
    }
    if (strcmp(callee, "karloko_ket") == 0 && argc >= 3) {
        if (args[0].kind == ABY_MAP && args[0].as.map) {
            aby_map_set(args[0].as.map, aby_format_alloc(args[1]), args[2]);
        }
        return args[0];
    }
    if (strcmp(callee, "karloko_yud") == 0 && argc >= 3) {
        if (args[0].kind == ABY_MAP && args[0].as.map) {
            AbyVal out;
            if (aby_map_get(args[0].as.map, aby_format_alloc(args[1]), &out)) {
                return out;
            }
        }
        return args[2];
    }
    if (strcmp(callee, "karloko_nitie") == 0 && argc >= 2) {
        if (args[0].kind == ABY_MAP && args[0].as.map) {
            return aby_bool(aby_map_get(args[0].as.map, aby_format_alloc(args[1]), NULL));
        }
        return aby_bool(0);
    }
    if (strcmp(callee, "karloko_kwan") == 0 && argc >= 1) {
        if (args[0].kind == ABY_MAP && args[0].as.map) {
            return aby_int((int64_t)args[0].as.map->len);
        }
        return aby_int(0);
    }
    if ((strcmp(callee, "wach_riw") == 0 || strcmp(callee, "join") == 0) && argc >= 2) {
        if (args[0].kind != ABY_ARRAY || !args[0].as.arr) {
            return aby_str(aby_format_alloc(args[0]));
        }
        AbyArray *arr = args[0].as.arr;
        char *sep = aby_format_alloc(args[1]);
        size_t sep_len = strlen(sep);
        size_t total = 0;
        char **parts = (char **)malloc(sizeof(char *) * (arr->len > 0 ? arr->len : 1));
        size_t *plens = (size_t *)malloc(sizeof(size_t) * (arr->len > 0 ? arr->len : 1));
        for (size_t i = 0; i < arr->len; i++) {
            parts[i] = aby_format_alloc(arr->items[i]);
            plens[i] = strlen(parts[i]);
            total += plens[i];
            if (i > 0) total += sep_len;
        }
        char *out = (char *)aby_track_malloc(total + 1);
        size_t pos = 0;
        for (size_t i = 0; i < arr->len; i++) {
            if (i > 0 && sep_len > 0) {
                memcpy(out + pos, sep, sep_len);
                pos += sep_len;
            }
            if (plens[i] > 0) {
                memcpy(out + pos, parts[i], plens[i]);
                pos += plens[i];
            }
        }
        out[pos] = '\0';
        free(parts);
        free(plens);
        AbyVal r;
        r.kind = ABY_STR;
        r.as.s = out;
        return r;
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
        return aby_str_n(s + start, (size_t)(end - start));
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
    if (strcmp(callee, "piny_ndik_abyc") == 0 && argc >= 2) {
        char *path = aby_format_alloc(args[0]);
        char *payload = aby_format_alloc(args[1]);
        FILE *f = fopen(path, "wb");
        if (!f) return aby_bool(0);
        uint32_t len = (uint32_t)strlen(payload);
        uint8_t header[12] = {
            'A', 'B', 'Y', 'C',
            0, 1, 0, 0,
            (uint8_t)((len >> 24) & 0xff),
            (uint8_t)((len >> 16) & 0xff),
            (uint8_t)((len >> 8) & 0xff),
            (uint8_t)(len & 0xff)
        };
        size_t hwr = fwrite(header, 1, 12, f);
        size_t pwr = fwrite(payload, 1, len, f);
        fclose(f);
        return aby_bool(hwr == 12 && pwr == len);
    }
    if (strcmp(callee, "piny_args") == 0) {
        if (argc >= 1 && args[0].kind == ABY_INT) {
            int64_t idx = args[0].as.i;
            if (idx >= 0 && idx < g_argc) return aby_str(g_argv[idx]);
            return aby_str("");
        }
        return aby_int((int64_t)g_argc);
    }
    if (strcmp(callee, "nyis_luor") == 0 || strcmp(callee, "printf") == 0) {
        if (argc > 0) aby_print(argc, args);
        return aby_int(0);
    }
    if (strcmp(callee, "lany_piny") == 0) {
        return aby_int(0x2000);
    }
    if (strcmp(callee, "gol_piny") == 0) {
        return aby_unit();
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
        return aby_int(87);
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
