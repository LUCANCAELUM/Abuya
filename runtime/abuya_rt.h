#ifndef ABUYA_RT_H
#define ABUYA_RT_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    ABY_VAL_UNIT = 0,
    ABY_VAL_INT  = 1,
    ABY_VAL_FLOAT = 2,
    ABY_VAL_BOOL = 3,
    ABY_VAL_STR  = 4,
    ABY_VAL_ARR  = 5,
    ABY_VAL_MAP  = 6,
    ABY_VAL_ADT  = 7
} AbyValKind;

typedef struct AbyValue AbyValue;
typedef struct AbyArray AbyArray;
typedef struct AbyMap AbyMap;

struct AbyArray {
    AbyValue* items;
    size_t len;
    size_t cap;
};

typedef struct {
    char* key;
    AbyValue* val;
} AbyMapEntry;

struct AbyMap {
    AbyMapEntry* entries;
    size_t len;
    size_t cap;
};

typedef struct {
    char* tag;
    AbyValue* payload;
} AbyAdt;

struct AbyValue {
    AbyValKind kind;
    union {
        int64_t i;
        double f;
        int b;
        char* s;
        AbyArray* arr;
        AbyMap map;
        AbyAdt adt;
    } as;
};

/* Core Runtime ABI */
void aby_rt_init(void);
void aby_rt_shutdown(void);
void* aby_rt_alloc(size_t size);
void aby_rt_free(void* ptr);
char* aby_rt_strdup(const char* s);

/* Value constructors & formatting */
AbyValue aby_val_unit(void);
AbyValue aby_val_int(int64_t v);
AbyValue aby_val_float(double v);
AbyValue aby_val_bool(int b);
AbyValue aby_val_str(const char* s);
AbyValue aby_val_array(size_t initial_cap);
void aby_array_push(AbyValue* arr, AbyValue item);
AbyValue aby_val_map(void);
void aby_map_set(AbyValue* map, const char* key, AbyValue val);
AbyValue aby_map_get(const AbyValue* map, const char* key);
int aby_is_truthy(const AbyValue* v);
void aby_print_value(const AbyValue* v);
char* aby_value_to_cstr(const AbyValue* v);

/* Bioinformatics C ABI (core.yath) */
double aby_yath_gc_percent(const char* seq);
double aby_yath_p_distance(const char* s1, const char* s2);
char* aby_yath_transcribe_rna(const char* seq);
char* aby_yath_reverse_complement(const char* seq);

#ifdef __cplusplus
}
#endif

#endif /* ABUYA_RT_H */
