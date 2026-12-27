#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif

#include "abuya_rt.h"

#include <ctype.h>
#include <inttypes.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#ifdef _WIN32
#include <direct.h>
#define ABY_MKDIR(p) _mkdir(p)
#else
#include <sys/stat.h>
#include <sys/types.h>
#define ABY_MKDIR(p) mkdir((p), 0755)
#endif

typedef struct AbyAllocNode {
    void *ptr;
    size_t size;
    struct AbyAllocNode *next;
} AbyAllocNode;

static AbyAllocNode *g_alloc_head = NULL;
static AbyRegionStats g_stats = {0, 0, 0, 0};
static int g_argc = 0;
static char **g_argv = NULL;

/* Persistent in-memory KV table for kanyo_* & ui_* audit state */
static AbyMap *g_kanyo_store = NULL;
static double g_ui_min_ratio = 21.0;
static size_t g_ui_audit_count = 0;
static size_t g_ui_fail_count = 0;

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

void aby_ensure_parent_dir(const char *path) {
    if (!path) return;
    size_t len = strlen(path);
    if (len == 0) return;
    char *tmp = (char *)malloc(len + 1);
    if (!tmp) return;
    memcpy(tmp, path, len + 1);
    for (size_t i = 0; i < len; i++) {
        if (tmp[i] == '/' || tmp[i] == '\\') {
            if (i == 0) continue;
            if (i == 2 && tmp[1] == ':') continue;
            char saved = tmp[i];
            tmp[i] = '\0';
            (void)ABY_MKDIR(tmp);
            tmp[i] = saved;
        }
    }
    free(tmp);
}

void aby_runtime_init(int argc, char **argv) {
    g_argc = argc;
    g_argv = argv;
    memset(&g_stats, 0, sizeof(g_stats));
    g_kanyo_store = NULL;
    g_ui_min_ratio = 21.0;
    g_ui_audit_count = 0;
    g_ui_fail_count = 0;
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
    g_kanyo_store = NULL;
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
    if (!m || !key) return;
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
    if (!m || m->cap == 0 || !key) return 0;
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
            snprintf(buf, sizeof(buf), "%" PRId64, v.as.i);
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

static int64_t aby_as_int(AbyVal v) {
    if (v.kind == ABY_INT) return v.as.i;
    if (v.kind == ABY_FLOAT) return (int64_t)v.as.f;
    if (v.kind == ABY_BOOL) return v.as.b ? 1 : 0;
    if (v.kind == ABY_STR && v.as.s) return strtoll(v.as.s, NULL, 10);
    return 0;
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

/* ---------------- Bioinformatics C ABI (core.yath) ---------------- */

double aby_yath_gc_percent(const char *seq) {
    if (!seq) return 0.0;
    size_t gc = 0, total = 0;
    for (size_t i = 0; seq[i] != '\0'; i++) {
        char c = (char)toupper((unsigned char)seq[i]);
        if (c == 'G' || c == 'C') {
            gc++;
            total++;
        } else if (c == 'A' || c == 'T' || c == 'U') {
            total++;
        }
    }
    if (total == 0) return 0.0;
    double pct = ((double)gc / (double)total) * 100.0;
    return floor(pct * 100.0 + 0.5) / 100.0;
}

double aby_yath_p_distance(const char *s1, const char *s2) {
    if (!s1 || !s2) return 0.0;
    size_t l1 = strlen(s1);
    size_t l2 = strlen(s2);
    size_t n = l1 < l2 ? l1 : l2;
    size_t valid = 0, diff = 0;
    for (size_t i = 0; i < n; i++) {
        char a = (char)toupper((unsigned char)s1[i]);
        char b = (char)toupper((unsigned char)s2[i]);
        if (a == '-' || b == '-' || a == 'N' || b == 'N') continue;
        valid++;
        if (a != b) diff++;
    }
    if (valid == 0) return 0.0;
    return floor(((double)diff / (double)valid) * 1000000.0 + 0.5) / 1000000.0;
}

char *aby_yath_transcribe_rna(const char *seq) {
    if (!seq) return aby_strdup("");
    size_t n = strlen(seq);
    char *out = (char *)aby_track_malloc(n + 1);
    for (size_t i = 0; i < n; i++) {
        char c = (char)toupper((unsigned char)seq[i]);
        out[i] = (c == 'T') ? 'U' : c;
    }
    out[n] = '\0';
    return out;
}

char *aby_yath_reverse_complement(const char *seq) {
    if (!seq) return aby_strdup("");
    size_t n = strlen(seq);
    char *out = (char *)aby_track_malloc(n + 1);
    for (size_t i = 0; i < n; i++) {
        char c = (char)toupper((unsigned char)seq[n - 1 - i]);
        switch (c) {
            case 'A': out[i] = 'T'; break;
            case 'T': out[i] = 'A'; break;
            case 'C': out[i] = 'G'; break;
            case 'G': out[i] = 'C'; break;
            case 'U': out[i] = 'A'; break;
            case '-': out[i] = '-'; break;
            default:  out[i] = 'N'; break;
        }
    }
    out[n] = '\0';
    return out;
}

static AbyVal aby_yath_parse_fasta(const char *raw) {
    AbyVal arr = aby_make_array(0, NULL);
    if (!raw) return arr;
    size_t rlen = strlen(raw);
    char *cur_id = NULL;
    char *cur_desc = NULL;
    size_t seq_cap = 128, seq_len = 0;
    char *seq_buf = (char *)aby_track_malloc(seq_cap);

    size_t pos = 0;
    while (pos <= rlen) {
        size_t line_start = pos;
        while (pos < rlen && raw[pos] != '\n' && raw[pos] != '\r') pos++;
        size_t line_end = pos;
        if (pos < rlen && raw[pos] == '\r') pos++;
        if (pos < rlen && raw[pos] == '\n') pos++;

        while (line_start < line_end && (raw[line_start] == ' ' || raw[line_start] == '\t')) line_start++;
        while (line_end > line_start && (raw[line_end - 1] == ' ' || raw[line_end - 1] == '\t')) line_end--;

        int is_eof = (pos > rlen || (pos == rlen && line_start == line_end));
        if (line_end > line_start && raw[line_start] == '>') {
            if (cur_id || seq_len > 0) {
                seq_buf[seq_len] = '\0';
                AbyVal rec = aby_make_map();
                aby_map_set(rec.as.map, "id", aby_str(cur_id ? cur_id : "Sura"));
                aby_map_set(rec.as.map, "description", aby_str(cur_desc ? cur_desc : ""));
                aby_map_set(rec.as.map, "sequence", aby_str(seq_buf));
                aby_map_set(rec.as.map, "length", aby_int((int64_t)seq_len));
                aby_map_set(rec.as.map, "gcPercent", aby_float(aby_yath_gc_percent(seq_buf)));
                aby_array_push_inplace(arr, rec);
                seq_len = 0;
            }
            size_t hstart = line_start + 1;
            while (hstart < line_end && (raw[hstart] == ' ' || raw[hstart] == '\t')) hstart++;
            size_t sp = hstart;
            while (sp < line_end && raw[sp] != ' ' && raw[sp] != '\t') sp++;
            cur_id = aby_strndup_safe(raw + hstart, sp - hstart);
            while (sp < line_end && (raw[sp] == ' ' || raw[sp] == '\t')) sp++;
            cur_desc = aby_strndup_safe(raw + sp, line_end - sp);
        } else if (line_end > line_start) {
            for (size_t k = line_start; k < line_end; k++) {
                char c = raw[k];
                if (isalpha((unsigned char)c) || c == '-') {
                    if (seq_len + 2 > seq_cap) {
                        seq_cap *= 2;
                        seq_buf = (char *)aby_track_realloc(seq_buf, seq_cap);
                    }
                    seq_buf[seq_len++] = (char)toupper((unsigned char)c);
                }
            }
        }
        if (pos >= rlen) {
            if (is_eof) break;
            if (cur_id || seq_len > 0) {
                seq_buf[seq_len] = '\0';
                AbyVal rec = aby_make_map();
                aby_map_set(rec.as.map, "id", aby_str(cur_id ? cur_id : "Sura"));
                aby_map_set(rec.as.map, "description", aby_str(cur_desc ? cur_desc : ""));
                aby_map_set(rec.as.map, "sequence", aby_str(seq_buf));
                aby_map_set(rec.as.map, "length", aby_int((int64_t)seq_len));
                aby_map_set(rec.as.map, "gcPercent", aby_float(aby_yath_gc_percent(seq_buf)));
                aby_array_push_inplace(arr, rec);
            }
            break;
        }
    }
    return arr;
}

static AbyVal aby_yath_neighbor_joining(AbyVal labels_val, AbyVal mat_val) {
    if (labels_val.kind != ABY_ARRAY || !labels_val.as.arr ||
        mat_val.kind != ABY_ARRAY || !mat_val.as.arr) {
        return aby_str("();");
    }
    size_t n = labels_val.as.arr->len;
    if (mat_val.as.arr->len < n) n = mat_val.as.arr->len;
    if (n == 0) return aby_str("();");
    if (n == 1) {
        char buf[256];
        char *l0 = aby_format_alloc(labels_val.as.arr->items[0]);
        snprintf(buf, sizeof(buf), "(%s:0.0000);", l0);
        return aby_str(buf);
    }

    char **nodes = (char **)malloc(sizeof(char *) * n);
    double *dist = (double *)calloc(n * n, sizeof(double));
    double *r = (double *)calloc(n, sizeof(double));
    if (!nodes || !dist || !r) exit(1);

    for (size_t i = 0; i < n; i++) {
        nodes[i] = aby_format_alloc(labels_val.as.arr->items[i]);
        AbyVal row = mat_val.as.arr->items[i];
        if (row.kind == ABY_ARRAY && row.as.arr) {
            for (size_t j = 0; j < n && j < row.as.arr->len; j++) {
                dist[i * n + j] = (i == j) ? 0.0 : aby_as_double(row.as.arr->items[j]);
            }
        }
    }

    size_t cur_n = n;
    while (cur_n > 2) {
        for (size_t i = 0; i < cur_n; i++) {
            double s = 0.0;
            for (size_t j = 0; j < cur_n; j++) s += dist[i * n + j];
            r[i] = s;
        }
        size_t best_i = 0, best_j = 1;
        double best_q = 1e300;
        for (size_t i = 0; i < cur_n; i++) {
            for (size_t j = i + 1; j < cur_n; j++) {
                double q = (double)(cur_n - 2) * dist[i * n + j] - r[i] - r[j];
                if (q < best_q) {
                    best_q = q;
                    best_i = i;
                    best_j = j;
                }
            }
        }
        double d_ij = dist[best_i * n + best_j];
        double b_i = 0.5 * d_ij + (r[best_i] - r[best_j]) / (2.0 * (double)(cur_n - 2));
        if (b_i < 0.0) b_i = 0.0;
        double b_j = d_ij - b_i;
        if (b_j < 0.0) b_j = 0.0;

        size_t mlen = strlen(nodes[best_i]) + strlen(nodes[best_j]) + 64;
        char *merged = (char *)aby_track_malloc(mlen);
        snprintf(merged, mlen, "(%s:%.4f,%s:%.4f)", nodes[best_i], b_i, nodes[best_j], b_j);

        double *new_d = (double *)calloc(n * n, sizeof(double));
        char **new_nodes = (char **)malloc(sizeof(char *) * n);
        size_t *map_idx = (size_t *)malloc(sizeof(size_t) * cur_n);
        size_t idx_c = 0;
        for (size_t k = 0; k < cur_n; k++) {
            if (k == best_i || k == best_j) continue;
            map_idx[idx_c] = k;
            new_nodes[idx_c] = nodes[k];
            idx_c++;
        }
        new_nodes[idx_c] = merged;
        for (size_t a = 0; a < idx_c; a++) {
            for (size_t b = 0; b < idx_c; b++) {
                new_d[a * n + b] = dist[map_idx[a] * n + map_idx[b]];
            }
            double dk = 0.5 * (dist[best_i * n + map_idx[a]] + dist[best_j * n + map_idx[a]] - d_ij);
            if (dk < 0.0) dk = 0.0;
            new_d[a * n + idx_c] = dk;
            new_d[idx_c * n + a] = dk;
        }
        memcpy(dist, new_d, sizeof(double) * n * n);
        memcpy(nodes, new_nodes, sizeof(char *) * (idx_c + 1));
        cur_n = idx_c + 1;
        free(new_d);
        free(new_nodes);
        free(map_idx);
    }

    double d01 = dist[1] * 0.5;
    if (d01 < 0.0) d01 = 0.0;
    size_t flen = strlen(nodes[0]) + strlen(nodes[1]) + 64;
    char *out = (char *)aby_track_malloc(flen);
    snprintf(out, flen, "(%s:%.4f,%s:%.4f);", nodes[0], d01, nodes[1], d01);
    free(nodes);
    free(dist);
    free(r);
    AbyVal res;
    res.kind = ABY_STR;
    res.as.s = out;
    return res;
}

/* ---------------- WCAG 2.1 Contrast Helper ---------------- */

static int aby_hex_digit(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
    if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
    return 0;
}

static double aby_rel_lum(const char *hex) {
    if (!hex) return 0.0;
    if (hex[0] == '#') hex++;
    if (strlen(hex) < 6) return 0.0;
    double rgb[3];
    for (int i = 0; i < 3; i++) {
        int val = aby_hex_digit(hex[i * 2]) * 16 + aby_hex_digit(hex[i * 2 + 1]);
        double s = (double)val / 255.0;
        rgb[i] = (s <= 0.03928) ? (s / 12.92) : pow((s + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

static double aby_wcag_contrast(const char *fg, const char *bg) {
    double l1 = aby_rel_lum(fg);
    double l2 = aby_rel_lum(bg);
    double hi = l1 > l2 ? l1 : l2;
    double lo = l1 < l2 ? l1 : l2;
    double ratio = (hi + 0.05) / (lo + 0.05);
    return floor(ratio * 100.0 + 0.5) / 100.0;
}

/* ---------------- Builtin & FFI Dispatch ---------------- */

AbyVal aby_call_builtin(const char *callee, size_t argc, const AbyVal *args) {
    if (!callee) return aby_unit();

    if ((strcmp(callee, "kwan") == 0 || strcmp(callee, "len") == 0) && argc >= 1) {
        AbyVal a = args[0];
        if (a.kind == ABY_ARRAY && a.as.arr) return aby_int((int64_t)a.as.arr->len);
        if (a.kind == ABY_MAP && a.as.map) return aby_int((int64_t)a.as.map->len);
        if (a.kind == ABY_STR && a.as.s) return aby_int((int64_t)aby_utf8_scalar_len(a.as.s));
        return aby_int(0);
    }
    if ((strcmp(callee, "kwano") == 0 || strcmp(callee, "range") == 0) && argc >= 1) {
        int64_t n = aby_as_int(args[0]);
        if (n < 0) n = 0;
        if (n > 100000) n = 100000;
        AbyVal arr = aby_make_array(0, NULL);
        for (int64_t i = 0; i < n; i++) {
            aby_array_push_inplace(arr, aby_int(i));
        }
        return arr;
    }
    if ((strcmp(callee, "kwan_wach") == 0 || strcmp(callee, "strlen") == 0 || strcmp(callee, "kar_wach") == 0) && argc >= 1) {
        char *s = aby_format_alloc(args[0]);
        return aby_int((int64_t)strlen(s));
    }
    if ((strcmp(callee, "wach_e") == 0 || strcmp(callee, "char_at") == 0) && argc >= 2) {
        char *s = aby_format_alloc(args[0]);
        int64_t idx = aby_as_int(args[1]);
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
        int64_t cp = aby_as_int(args[0]);
        if (cp <= 0 || cp > 127) return aby_str("");
        char ch = (char)cp;
        return aby_str_n(&ch, 1);
    }
    if ((strcmp(callee, "wach") == 0 || strcmp(callee, "lok_wach") == 0 || strcmp(callee, "kawo_wach") == 0) && argc >= 1) {
        return aby_str(aby_format_alloc(args[0]));
    }
    if ((strcmp(callee, "namba") == 0 || strcmp(callee, "lok_namba") == 0 || strcmp(callee, "kawo_namba") == 0 || strcmp(callee, "atoi") == 0) && argc >= 1) {
        return aby_int(aby_as_int(args[0]));
    }
    if (strcmp(callee, "atof") == 0 && argc >= 1) {
        if (args[0].kind == ABY_STR && args[0].as.s) return aby_float(strtod(args[0].as.s, NULL));
        return aby_float(aby_as_double(args[0]));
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
    if ((strcmp(callee, "medi") == 0 || strcmp(callee, "medo") == 0 || strcmp(callee, "push") == 0) && argc >= 2) {
        return aby_array_push_inplace(args[0], args[1]);
    }
    if ((strcmp(callee, "gol") == 0 || strcmp(callee, "pop") == 0) && argc >= 1) {
        AbyVal col = args[0];
        if (col.kind == ABY_ARRAY && col.as.arr && col.as.arr->len > 0) {
            col.as.arr->len -= 1;
            return col.as.arr->items[col.as.arr->len];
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
            char *k = aby_format_alloc(args[1]);
            aby_map_set(args[0].as.map, k, args[2]);
        }
        return args[0];
    }
    if (strcmp(callee, "karloko_yud") == 0 && argc >= 3) {
        if (args[0].kind == ABY_MAP && args[0].as.map) {
            char *k = aby_format_alloc(args[1]);
            AbyVal found = aby_unit();
            if (aby_map_get(args[0].as.map, k, &found)) {
                return found;
            }
        }
        return args[2];
    }
    if (strcmp(callee, "karloko_nitie") == 0 && argc >= 2) {
        if (args[0].kind == ABY_MAP && args[0].as.map) {
            char *k = aby_format_alloc(args[1]);
            return aby_bool(aby_map_get(args[0].as.map, k, NULL));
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
        if (args[0].kind != ABY_ARRAY || !args[0].as.arr) return aby_str("");
        AbyArray *arr = args[0].as.arr;
        char *sep = aby_format_alloc(args[1]);
        size_t sep_len = strlen(sep);
        if (arr->len == 0) return aby_str("");
        size_t total = 0;
        char **parts = (char **)malloc(sizeof(char *) * arr->len);
        size_t *plens = (size_t *)malloc(sizeof(size_t) * arr->len);
        if (!parts || !plens) exit(1);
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
    if ((strcmp(callee, "wach_pog") == 0 || strcmp(callee, "split") == 0) && argc >= 2) {
        char *s = aby_format_alloc(args[0]);
        char *sep = aby_format_alloc(args[1]);
        AbyVal out = aby_make_array(0, NULL);
        size_t slen = strlen(s);
        size_t seplen = strlen(sep);
        if (seplen == 0) {
            for (size_t i = 0; i < slen; i++) aby_array_push_inplace(out, aby_str_n(s + i, 1));
            return out;
        }
        const char *cur = s;
        const char *hit;
        while ((hit = strstr(cur, sep)) != NULL) {
            aby_array_push_inplace(out, aby_str_n(cur, (size_t)(hit - cur)));
            cur = hit + seplen;
        }
        aby_array_push_inplace(out, aby_str(cur));
        return out;
    }
    if ((strcmp(callee, "wach_malo") == 0 || strcmp(callee, "upper") == 0 || strcmp(callee, "toupper") == 0) && argc >= 1) {
        char *s = aby_strdup(aby_format_alloc(args[0]));
        for (size_t i = 0; s[i]; i++) s[i] = (char)toupper((unsigned char)s[i]);
        AbyVal r; r.kind = ABY_STR; r.as.s = s; return r;
    }
    if ((strcmp(callee, "wach_piny") == 0 || strcmp(callee, "lower") == 0 || strcmp(callee, "tolower") == 0) && argc >= 1) {
        char *s = aby_strdup(aby_format_alloc(args[0]));
        for (size_t i = 0; s[i]; i++) s[i] = (char)tolower((unsigned char)s[i]);
        AbyVal r; r.kind = ABY_STR; r.as.s = s; return r;
    }
    if ((strcmp(callee, "fnv1a_wach") == 0 || strcmp(callee, "hash_fnv1a") == 0 || strcmp(callee, "bilo_hash") == 0) && argc >= 1) {
        char *s = aby_format_alloc(args[0]);
        uint32_t h = aby_fnv1a_32(s, strlen(s));
        return aby_int((int64_t)h);
    }
    if ((strcmp(callee, "sub_wach") == 0 || strcmp(callee, "tong") == 0) && argc >= 3) {
        char *s = aby_format_alloc(args[0]);
        size_t slen = strlen(s);
        int64_t start = aby_as_int(args[1]);
        int64_t end = aby_as_int(args[2]);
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
    if (strcmp(callee, "piny_nitie") == 0 && argc >= 1) {
        char *path = aby_format_alloc(args[0]);
        FILE *f = fopen(path, "rb");
        if (!f) return aby_bool(0);
        fclose(f);
        return aby_bool(1);
    }
    if (strcmp(callee, "piny_ndik") == 0 && argc >= 2) {
        char *path = aby_format_alloc(args[0]);
        char *data = aby_format_alloc(args[1]);
        aby_ensure_parent_dir(path);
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
        aby_ensure_parent_dir(path);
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
    if (strcmp(callee, "piny_ndik_bytes") == 0 && argc >= 2) {
        char *path = aby_format_alloc(args[0]);
        if (args[1].kind != ABY_ARRAY || !args[1].as.arr) return aby_bool(0);
        aby_ensure_parent_dir(path);
        FILE *f = fopen(path, "wb");
        if (!f) return aby_bool(0);
        AbyArray *arr = args[1].as.arr;
        uint8_t *raw = (uint8_t *)malloc(arr->len > 0 ? arr->len : 1);
        if (!raw) exit(1);
        for (size_t i = 0; i < arr->len; i++) {
            raw[i] = (uint8_t)(aby_as_int(arr->items[i]) & 0xff);
        }
        size_t wr = fwrite(raw, 1, arr->len, f);
        free(raw);
        fclose(f);
        return aby_bool(wr == arr->len);
    }
    if (strcmp(callee, "piny_args") == 0) {
        if (argc >= 1 && args[0].kind == ABY_INT) {
            int64_t idx = args[0].as.i;
            if (idx >= 0 && idx < g_argc) return aby_str(g_argv[idx]);
            return aby_str("");
        }
        return aby_int((int64_t)g_argc);
    }
    if (strcmp(callee, "nyis") == 0 || strcmp(callee, "nyis_luor") == 0 || strcmp(callee, "printf") == 0 || strcmp(callee, "print") == 0 || strcmp(callee, "println") == 0) {
        if (argc > 0) aby_print(argc, args);
        return aby_int(0);
    }
    if (strcmp(callee, "puts") == 0 && argc >= 1) {
        aby_print(1, args);
        return aby_int(0);
    }
    if (strcmp(callee, "lany_piny") == 0 || strcmp(callee, "malloc") == 0) {
        return aby_int(0x2000);
    }
    if (strcmp(callee, "gol_piny") == 0 || strcmp(callee, "free") == 0) {
        return aby_unit();
    }
    if ((strcmp(callee, "namba_abs") == 0 || strcmp(callee, "abs") == 0 || strcmp(callee, "labs") == 0) && argc >= 1) {
        if (args[0].kind == ABY_FLOAT) return aby_float(fabs(args[0].as.f));
        int64_t v = aby_as_int(args[0]);
        return aby_int(v < 0 ? -v : v);
    }
    if ((strcmp(callee, "namba_sqrt") == 0 || strcmp(callee, "sqrt") == 0) && argc >= 1) {
        return aby_float(sqrt(aby_as_double(args[0])));
    }
    if ((strcmp(callee, "namba_pow") == 0 || strcmp(callee, "pow") == 0) && argc >= 2) {
        return aby_float(pow(aby_as_double(args[0]), aby_as_double(args[1])));
    }
    if ((strcmp(callee, "namba_maduong") == 0 || strcmp(callee, "max") == 0) && argc >= 2) {
        return aby_as_double(args[0]) >= aby_as_double(args[1]) ? args[0] : args[1];
    }
    if ((strcmp(callee, "namba_matin") == 0 || strcmp(callee, "min") == 0) && argc >= 2) {
        return aby_as_double(args[0]) <= aby_as_double(args[1]) ? args[0] : args[1];
    }
    if ((strcmp(callee, "kwan_sawa") == 0 || strcmp(callee, "clock_ms") == 0) && argc == 0) {
        return aby_int((int64_t)((double)clock() * 1000.0 / (double)CLOCKS_PER_SEC));
    }
    if ((strcmp(callee, "is_yie") == 0 || strcmp(callee, "yie_be") == 0) && argc >= 1) {
        return aby_match_tag(args[0], "Yie");
    }
    if ((strcmp(callee, "is_ketho") == 0 || strcmp(callee, "ketho_be") == 0) && argc >= 1) {
        return aby_match_tag(args[0], "Ketho");
    }
    if ((strcmp(callee, "is_some") == 0 || strcmp(callee, "nitie_be") == 0) && argc >= 1) {
        return aby_match_tag(args[0], "Nitie");
    }
    if ((strcmp(callee, "is_none") == 0 || strcmp(callee, "onge_be") == 0) && argc >= 1) {
        return aby_match_tag(args[0], "Onge");
    }
    if ((strcmp(callee, "elo") == 0 || strcmp(callee, "unwrap") == 0) && argc >= 1) {
        return aby_extract_adt(args[0], 0);
    }
    if ((strcmp(callee, "elo_kata") == 0 || strcmp(callee, "unwrap_or") == 0) && argc >= 2) {
        if (args[0].kind == ABY_ADT && args[0].as.adt &&
            (strcmp(args[0].as.adt->tag, "Yie") == 0 || strcmp(args[0].as.adt->tag, "Nitie") == 0)) {
            return aby_extract_adt(args[0], 0);
        }
        return args[1];
    }
    if ((strcmp(callee, "yath_som_fasta") == 0 || strcmp(callee, "som_FASTA") == 0) && argc >= 1) {
        return aby_yath_parse_fasta(aby_format_alloc(args[0]));
    }
    if (strcmp(callee, "yath_fasta_kwan") == 0 && argc >= 1) {
        if (args[0].kind == ABY_ARRAY && args[0].as.arr) return aby_int((int64_t)args[0].as.arr->len);
        return aby_int(0);
    }
    if (strcmp(callee, "yath_fasta_nying") == 0 && argc >= 2) {
        if (args[0].kind == ABY_ARRAY && args[0].as.arr) {
            int64_t i = aby_as_int(args[1]);
            if (i >= 0 && (size_t)i < args[0].as.arr->len) {
                AbyVal rec = args[0].as.arr->items[i];
                if (rec.kind == ABY_MAP && rec.as.map) {
                    AbyVal out = aby_str("");
                    aby_map_get(rec.as.map, "id", &out);
                    return out;
                }
            }
        }
        return aby_str("");
    }
    if (strcmp(callee, "yath_fasta_sura") == 0 && argc >= 2) {
        if (args[0].kind == ABY_ARRAY && args[0].as.arr) {
            int64_t i = aby_as_int(args[1]);
            if (i >= 0 && (size_t)i < args[0].as.arr->len) {
                AbyVal rec = args[0].as.arr->items[i];
                if (rec.kind == ABY_MAP && rec.as.map) {
                    AbyVal out = aby_str("");
                    aby_map_get(rec.as.map, "sequence", &out);
                    return out;
                }
            }
        }
        return aby_str("");
    }
    if ((strcmp(callee, "yath_gc") == 0 || strcmp(callee, "yath_gc_percent") == 0) && argc >= 1) {
        return aby_float(aby_yath_gc_percent(aby_format_alloc(args[0])));
    }
    if ((strcmp(callee, "yath_p_bor") == 0 || strcmp(callee, "pim_bor") == 0) && argc >= 2) {
        return aby_float(aby_yath_p_distance(aby_format_alloc(args[0]), aby_format_alloc(args[1])));
    }
    if (strcmp(callee, "yath_lok_rna") == 0 && argc >= 1) {
        return aby_str(aby_yath_transcribe_rna(aby_format_alloc(args[0])));
    }
    if (strcmp(callee, "yath_kien_dna") == 0 && argc >= 1) {
        return aby_str(aby_yath_reverse_complement(aby_format_alloc(args[0])));
    }
    if (strcmp(callee, "yath_pimo_nuk") == 0 && argc >= 2) {
        char *s1 = aby_format_alloc(args[0]);
        char *s2 = aby_format_alloc(args[1]);
        size_t l1 = strlen(s1), l2 = strlen(s2);
        size_t n = l1 < l2 ? l1 : l2;
        AbyVal diffs = aby_make_array(0, NULL);
        for (size_t i = 0; i < n; i++) {
            char a = (char)toupper((unsigned char)s1[i]);
            char b = (char)toupper((unsigned char)s2[i]);
            if (a != b) {
                char buf[32];
                snprintf(buf, sizeof(buf), "%zu:%c->%c", i + 1, a, b);
                aby_array_push_inplace(diffs, aby_str(buf));
            }
        }
        return diffs;
    }
    if (strcmp(callee, "yath_align") == 0 && argc >= 1) {
        AbyVal m = aby_make_map();
        if (args[0].kind == ABY_ARRAY && args[0].as.arr) {
            aby_map_set(m.as.map, "count", aby_int((int64_t)args[0].as.arr->len));
        }
        return m;
    }
    if (strcmp(callee, "yath_matrix_bor") == 0 && argc >= 2) {
        if (args[1].kind != ABY_ARRAY || !args[1].as.arr) return aby_make_array(0, NULL);
        AbyArray *seqs = args[1].as.arr;
        AbyVal mat = aby_make_array(0, NULL);
        for (size_t i = 0; i < seqs->len; i++) {
            AbyVal row = aby_make_array(0, NULL);
            char *si = aby_format_alloc(seqs->items[i]);
            for (size_t j = 0; j < seqs->len; j++) {
                char *sj = aby_format_alloc(seqs->items[j]);
                aby_array_push_inplace(row, aby_float(i == j ? 0.0 : aby_yath_p_distance(si, sj)));
            }
            aby_array_push_inplace(mat, row);
        }
        return mat;
    }
    if ((strcmp(callee, "yath_nj") == 0 || strcmp(callee, "yath_NJ") == 0) && argc >= 2) {
        return aby_yath_neighbor_joining(args[0], args[1]);
    }
    if ((strcmp(callee, "ui_contrast") == 0 || strcmp(callee, "neno_pimo_rangi") == 0) && argc >= 2) {
        double ratio = aby_wcag_contrast(aby_format_alloc(args[0]), aby_format_alloc(args[1]));
        g_ui_audit_count++;
        if (ratio < g_ui_min_ratio) g_ui_min_ratio = ratio;
        if (ratio < 4.5) g_ui_fail_count++;
        return aby_float(ratio);
    }
    if (strcmp(callee, "ui_rangi_kit") == 0 && argc >= 3) {
        char *bg = aby_format_alloc(args[0]);
        char *fg = aby_format_alloc(args[1]);
        char *ac = aby_format_alloc(args[2]);
        double r_fg = aby_wcag_contrast(fg, bg);
        double r_ac = aby_wcag_contrast(ac, bg);
        g_ui_audit_count += 2;
        if (r_fg < 4.5) g_ui_fail_count++;
        if (r_ac < 4.5) g_ui_fail_count++;
        char buf[256];
        snprintf(buf, sizeof(buf), "bg=%s fg=%s (%.2f:1) accent=%s (%.2f:1)", bg, fg, r_fg, ac, r_ac);
        return aby_str(buf);
    }
    if ((strcmp(callee, "ui_token") == 0 || strcmp(callee, "neno_token") == 0) && argc >= 3) {
        char *n = aby_format_alloc(args[0]);
        char *v = aby_format_alloc(args[2]);
        size_t len = strlen(n) + strlen(v) + 4;
        char *buf = (char *)aby_track_malloc(len);
        snprintf(buf, len, "%s: %s", n, v);
        AbyVal r; r.kind = ABY_STR; r.as.s = buf; return r;
    }
    if ((strcmp(callee, "ui_type_scale") == 0 || strcmp(callee, "neno_chan_ndiko") == 0) && argc >= 2) {
        double base = aby_as_double(args[0]);
        double ratio = aby_as_double(args[1]);
        AbyVal arr = aby_make_array(0, NULL);
        for (int i = 0; i < 5; i++) {
            aby_array_push_inplace(arr, aby_float(floor(base * pow(ratio, (double)i) * 100.0 + 0.5) / 100.0));
        }
        return arr;
    }
    if ((strcmp(callee, "ui_grid") == 0 || strcmp(callee, "neno_grid") == 0) && argc >= 4) {
        char buf[256];
        snprintf(buf, sizeof(buf), "%s(%s cols, %spx, %s)", aby_format_alloc(args[0]), aby_format_alloc(args[1]), aby_format_alloc(args[2]), aby_format_alloc(args[3]));
        return aby_str(buf);
    }
    if ((strcmp(callee, "ui_component") == 0 || strcmp(callee, "neno_kido_ui") == 0) && argc >= 4) {
        char buf[256];
        snprintf(buf, sizeof(buf), "<%s variant=\"%s\">%s</%s>", aby_format_alloc(args[1]), aby_format_alloc(args[2]), aby_format_alloc(args[3]), aby_format_alloc(args[1]));
        return aby_str(buf);
    }
    if ((strcmp(callee, "ui_flow") == 0 || strcmp(callee, "neno_yo_tich") == 0) && argc >= 4) {
        char buf[256];
        snprintf(buf, sizeof(buf), "%s --[%s]--> %s (%s)", aby_format_alloc(args[0]), aby_format_alloc(args[1]), aby_format_alloc(args[2]), aby_format_alloc(args[3]));
        return aby_str(buf);
    }
    if (strcmp(callee, "ui_a11y_score") == 0 || strcmp(callee, "neno_non_ber") == 0) {
        if (g_ui_audit_count == 0) return aby_int(100);
        int64_t score = 100 - (int64_t)(g_ui_fail_count * 25);
        return aby_int(score < 0 ? 0 : score);
    }
    if (strcmp(callee, "ui_audit_report") == 0) {
        char buf[160];
        snprintf(buf, sizeof(buf), "WCAG Audit: %zu pairs checked, %zu failures", g_ui_audit_count, g_ui_fail_count);
        return aby_str(buf);
    }
    if (strcmp(callee, "ui_export_tailwind") == 0 || strcmp(callee, "neno_los_tailwind") == 0) {
        return aby_str("<header class=\"px-6 py-4\"></header><main class=\"p-6\"></main>");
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
    if (strcmp(callee, "rieko_dot") == 0 && argc >= 2 &&
        args[0].kind == ABY_ARRAY && args[1].kind == ABY_ARRAY) {
        AbyArray *a = args[0].as.arr;
        AbyArray *b = args[1].as.arr;
        size_t n = a->len < b->len ? a->len : b->len;
        double dot = 0.0;
        for (size_t i = 0; i < n; i++) dot += aby_as_double(a->items[i]) * aby_as_double(b->items[i]);
        return aby_float(dot);
    }
    if (strcmp(callee, "sim_betri") == 0) {
        return aby_int(87);
    }
    if (strcmp(callee, "kanyo_ket") == 0 && argc >= 3) {
        if (!g_kanyo_store) g_kanyo_store = aby_make_map().as.map;
        char *t = aby_format_alloc(args[0]);
        char *k = aby_format_alloc(args[1]);
        size_t kl = strlen(t) + strlen(k) + 2;
        char *full = (char *)aby_track_malloc(kl);
        snprintf(full, kl, "%s:%s", t, k);
        aby_map_set(g_kanyo_store, full, args[2]);
        return aby_bool(1);
    }
    if (strcmp(callee, "kanyo_yud") == 0 && argc >= 2) {
        if (!g_kanyo_store) return aby_str("");
        char *t = aby_format_alloc(args[0]);
        char *k = aby_format_alloc(args[1]);
        size_t kl = strlen(t) + strlen(k) + 2;
        char *full = (char *)aby_track_malloc(kl);
        snprintf(full, kl, "%s:%s", t, k);
        AbyVal out = aby_str("");
        aby_map_get(g_kanyo_store, full, &out);
        return out;
    }
    if (strcmp(callee, "neno_skirin") == 0 ||
        strcmp(callee, "neno_wach") == 0 ||
        strcmp(callee, "neno_kad") == 0 ||
        strcmp(callee, "neno_baton") == 0 ||
        strcmp(callee, "neno_input") == 0 ||
        strcmp(callee, "neno_pimo") == 0 ||
        strcmp(callee, "neno_bach") == 0 ||
        strcmp(callee, "sim_nyis_ot") == 0 ||
        strcmp(callee, "sim_gps") == 0 ||
        strcmp(callee, "sim_vibret") == 0 ||
        strcmp(callee, "mbui_yo") == 0) {
        return aby_bool(1);
    }
    return aby_unit();
}
