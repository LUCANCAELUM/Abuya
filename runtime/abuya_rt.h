#ifndef ABUYA_RT_H
#define ABUYA_RT_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/*
 * ABUYA Native C ABI & Runtime Header (v0.2.0)
 * Self-contained C99 runtime with deterministic region cleanup and zero
 * external scripting VM (Node.js / Python) dependencies.
 */

typedef enum {
    ABY_UNIT = 0,
    ABY_INT = 1,
    ABY_FLOAT = 2,
    ABY_BOOL = 3,
    ABY_STR = 4,
    ABY_ARRAY = 5,
    ABY_ADT = 6,
    ABY_MAP = 7
} AbyKind;

typedef struct AbyVal AbyVal;

typedef struct {
    size_t len;
    size_t cap;
    AbyVal *items;
} AbyArray;

typedef struct {
    char *tag;
    size_t len;
    AbyVal *fields;
} AbyAdt;

typedef struct {
    char *key;
    AbyVal *val;
    int used;
} AbyMapSlot;

typedef struct {
    size_t len;
    size_t cap;
    AbyMapSlot *slots;
} AbyMap;

struct AbyVal {
    AbyKind kind;
    union {
        int64_t i;
        double f;
        int b;
        char *s;
        AbyArray *arr;
        AbyAdt *adt;
        AbyMap *map;
    } as;
};

typedef struct {
    uint64_t alloc_count;
    uint64_t drop_count;
    uint64_t live_bytes;
    uint64_t peak_bytes;
} AbyRegionStats;

/* Runtime lifecycle */
void aby_runtime_init(int argc, char **argv);
void aby_runtime_shutdown(void);
AbyRegionStats aby_runtime_stats(void);

/* Value constructors */
AbyVal aby_unit(void);
AbyVal aby_int(int64_t v);
AbyVal aby_float(double v);
AbyVal aby_bool(int v);
AbyVal aby_str(const char *s);
AbyVal aby_str_n(const char *s, size_t len);
AbyVal aby_borrow(AbyVal v);
AbyVal aby_make_array(size_t count, const AbyVal *items);
AbyVal aby_make_adt(const char *tag, AbyVal payload);
AbyVal aby_make_map(void);

/* Ownership / drop & inspection */
void aby_drop(AbyVal *slot, const char *name);
int aby_is_truthy(AbyVal v);
char *aby_format_alloc(AbyVal v);
AbyVal aby_match_tag(AbyVal subj, const char *tag);
AbyVal aby_extract_adt(AbyVal subj, size_t index);

/* Operators & I/O */
AbyVal aby_binop(const char *op, AbyVal left, AbyVal right);
AbyVal aby_unaryop(const char *op, AbyVal val);
void aby_print(size_t count, const AbyVal *args);

/* Filesystem helper */
void aby_ensure_parent_dir(const char *path);

/* Bioinformatics C ABI (core.yath) */
double aby_yath_gc_percent(const char *seq);
double aby_yath_p_distance(const char *s1, const char *s2);
char *aby_yath_transcribe_rna(const char *seq);
char *aby_yath_reverse_complement(const char *seq);

/* Standard library & FFI C ABI dispatch */
AbyVal aby_call_builtin(const char *callee, size_t argc, const AbyVal *args);

#ifdef __cplusplus
}
#endif

#endif /* ABUYA_RT_H */
