#include "abuya_rt.h"
#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static uint64_t g_alloc_count = 0;
static uint64_t g_free_count = 0;

void aby_rt_init(void) {
    g_alloc_count = 0;
    g_free_count = 0;
}

void aby_rt_shutdown(void) {
    /* Deterministic cleanup summary available via profiler hooks if needed */
}

void* aby_rt_alloc(size_t size) {
    void* ptr = calloc(1, size > 0 ? size : 1);
    if (!ptr) {
        fprintf(stderr, "abuya-rt: out of memory allocating %zu bytes\n", size);
        exit(1);
    }
    g_alloc_count++;
    return ptr;
}

void aby_rt_free(void* ptr) {
    if (ptr) {
        free(ptr);
        g_free_count++;
    }
}

char* aby_rt_strdup(const char* s) {
    if (!s) s = "";
    size_t len = strlen(s);
    char* copy = (char*)aby_rt_alloc(len + 1);
    memcpy(copy, s, len);
    copy[len] = '\0';
    return copy;
}

AbyValue aby_val_unit(void) {
    AbyValue v;
    memset(&v, 0, sizeof(v));
    v.kind = ABY_VAL_UNIT;
    return v;
}

AbyValue aby_val_int(int64_t i) {
    AbyValue v;
    memset(&v, 0, sizeof(v));
    v.kind = ABY_VAL_INT;
    v.as.i = i;
    return v;
}

AbyValue aby_val_float(double f) {
    AbyValue v;
    memset(&v, 0, sizeof(v));
    v.kind = ABY_VAL_FLOAT;
    v.as.f = f;
    return v;
}

AbyValue aby_val_bool(int b) {
    AbyValue v;
    memset(&v, 0, sizeof(v));
    v.kind = ABY_VAL_BOOL;
    v.as.b = b ? 1 : 0;
    return v;
}

AbyValue aby_val_str(const char* s) {
    AbyValue v;
    memset(&v, 0, sizeof(v));
    v.kind = ABY_VAL_STR;
    v.as.s = aby_rt_strdup(s);
    return v;
}

AbyValue aby_val_array(size_t initial_cap) {
    AbyValue v;
    memset(&v, 0, sizeof(v));
    v.kind = ABY_VAL_ARR;
    v.as.arr = (AbyArray*)aby_rt_alloc(sizeof(AbyArray));
    v.as.arr->cap = initial_cap > 0 ? initial_cap : 4;
    v.as.arr->len = 0;
    v.as.arr->items = (AbyValue*)aby_rt_alloc(sizeof(AbyValue) * v.as.arr->cap);
    return v;
}

void aby_array_push(AbyValue* arr, AbyValue item) {
    if (!arr || arr->kind != ABY_VAL_ARR || !arr->as.arr) return;
    AbyArray* a = arr->as.arr;
    if (a->len >= a->cap) {
        size_t next_cap = a->cap == 0 ? 4 : a->cap * 2;
        AbyValue* next_items = (AbyValue*)realloc(a->items, sizeof(AbyValue) * next_cap);
        if (!next_items) exit(1);
        a->items = next_items;
        a->cap = next_cap;
    }
    a->items[a->len++] = item;
}

AbyValue aby_val_map(void) {
    AbyValue v;
    memset(&v, 0, sizeof(v));
    v.kind = ABY_VAL_MAP;
    v.as.map.cap = 8;
    v.as.map.len = 0;
    v.as.map.entries = (AbyMapEntry*)aby_rt_alloc(sizeof(AbyMapEntry) * v.as.map.cap);
    return v;
}

void aby_map_set(AbyValue* map, const char* key, AbyValue val) {
    if (!map || map->kind != ABY_VAL_MAP || !key) return;
    for (size_t i = 0; i < map->as.map.len; i++) {
        if (strcmp(map->as.map.entries[i].key, key) == 0) {
            *map->as.map.entries[i].val = val;
            return;
        }
    }
    if (map->as.map.len >= map->as.map.cap) {
        size_t next_cap = map->as.map.cap == 0 ? 8 : map->as.map.cap * 2;
        AbyMapEntry* next_e = (AbyMapEntry*)realloc(map->as.map.entries, sizeof(AbyMapEntry) * next_cap);
        if (!next_e) exit(1);
        map->as.map.entries = next_e;
        map->as.map.cap = next_cap;
    }
    AbyValue* heap_val = (AbyValue*)aby_rt_alloc(sizeof(AbyValue));
    *heap_val = val;
    map->as.map.entries[map->as.map.len].key = aby_rt_strdup(key);
    map->as.map.entries[map->as.map.len].val = heap_val;
    map->as.map.len++;
}

AbyValue aby_map_get(const AbyValue* map, const char* key) {
    if (!map || map->kind != ABY_VAL_MAP || !key) return aby_val_unit();
    for (size_t i = 0; i < map->as.map.len; i++) {
        if (strcmp(map->as.map.entries[i].key, key) == 0 && map->as.map.entries[i].val) {
            return *map->as.map.entries[i].val;
        }
    }
    return aby_val_unit();
}

int aby_is_truthy(const AbyValue* v) {
    if (!v) return 0;
    switch (v->kind) {
        case ABY_VAL_BOOL: return v->as.b != 0;
        case ABY_VAL_INT: return v->as.i != 0;
        case ABY_VAL_FLOAT: return v->as.f != 0.0;
        case ABY_VAL_STR: return v->as.s && v->as.s[0] != '\0';
        case ABY_VAL_ARR: return v->as.arr && v->as.arr->len > 0;
        case ABY_VAL_MAP: return v->as.map.len > 0;
        case ABY_VAL_ADT: return v->as.adt.tag && (strcmp(v->as.adt.tag, "Yie") == 0 || strcmp(v->as.adt.tag, "Nitie") == 0);
        case ABY_VAL_UNIT:
        default: return 0;
    }
}

char* aby_value_to_cstr(const AbyValue* v) {
    char buf[128];
    if (!v) return aby_rt_strdup("()");
    switch (v->kind) {
        case ABY_VAL_UNIT:
            return aby_rt_strdup("()");
        case ABY_VAL_INT:
            snprintf(buf, sizeof(buf), "%lld", (long long)v->as.i);
            return aby_rt_strdup(buf);
        case ABY_VAL_FLOAT:
            if (floor(v->as.f) == v->as.f && fabs(v->as.f) < 1e15) {
                snprintf(buf, sizeof(buf), "%.1f", v->as.f);
            } else {
                snprintf(buf, sizeof(buf), "%.6g", v->as.f);
            }
            return aby_rt_strdup(buf);
        case ABY_VAL_BOOL:
            return aby_rt_strdup(v->as.b ? "adiera" : "miriambo");
        case ABY_VAL_STR:
            return aby_rt_strdup(v->as.s ? v->as.s : "");
        case ABY_VAL_ARR: {
            size_t alen = v->as.arr ? v->as.arr->len : 0;
            size_t cap = 64 + alen * 16;
            char* out = (char*)aby_rt_alloc(cap);
            strcpy(out, "[");
            for (size_t i = 0; i < alen; i++) {
                char* elem = aby_value_to_cstr(&v->as.arr->items[i]);
                size_t needed = strlen(out) + strlen(elem) + 8;
                if (needed > cap) {
                    cap = needed * 2;
                    out = (char*)realloc(out, cap);
                }
                if (i > 0) strcat(out, ", ");
                strcat(out, elem);
                aby_rt_free(elem);
            }
            strcat(out, "]");
            return out;
        }
        case ABY_VAL_MAP:
            snprintf(buf, sizeof(buf), "<KarLoko#%zu>", v->as.map.len);
            return aby_rt_strdup(buf);
        case ABY_VAL_ADT:
            return aby_rt_strdup(v->as.adt.tag ? v->as.adt.tag : "Onge");
    }
    return aby_rt_strdup("()");
}

void aby_print_value(const AbyValue* v) {
    char* s = aby_value_to_cstr(v);
    fputs(s, stdout);
    aby_rt_free(s);
}

double aby_yath_gc_percent(const char* seq) {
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
    return ((double)gc / (double)total) * 100.0;
}

double aby_yath_p_distance(const char* s1, const char* s2) {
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
    return (double)diff / (double)valid;
}

char* aby_yath_transcribe_rna(const char* seq) {
    if (!seq) return aby_rt_strdup("");
    size_t n = strlen(seq);
    char* out = (char*)aby_rt_alloc(n + 1);
    for (size_t i = 0; i < n; i++) {
        char c = (char)toupper((unsigned char)seq[i]);
        out[i] = (c == 'T') ? 'U' : c;
    }
    out[n] = '\0';
    return out;
}

char* aby_yath_reverse_complement(const char* seq) {
    if (!seq) return aby_rt_strdup("");
    size_t n = strlen(seq);
    char* out = (char*)aby_rt_alloc(n + 1);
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
