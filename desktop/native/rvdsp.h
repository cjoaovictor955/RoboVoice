#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

enum {
    RV_OK = 0, RV_BAD_HANDLE = -1, RV_BAD_FORMAT = -2, RV_BAD_BUFFER = -3,
    RV_BAD_CONFIG = -4, RV_CAPACITY = -5, RV_BUSY = -6
};
enum { RV_CONFIG = 7, RV_METRICS = 12, RV_BENCH = 4, RV_MAX_SAMPLES = 96000 };

int32_t rv_version(void);
int32_t rv_new(int32_t sample_rate);
int32_t rv_reset(int32_t handle);
int32_t rv_free(int32_t handle);

// ABI v1. O chamador mantém os buffers contíguos e alinhados até o retorno.
// count é a quantidade de amostras mono de 16 bits, de 1 a RV_MAX_SAMPLES.
// Só input e output podem coincidir, e por inteiro. Apenas config admite NULL.
// A DLL não retém os ponteiros. Descarte a saída em caso de erro.
int32_t rv_process(int32_t handle, const int16_t *input, int16_t *output,
                   int32_t count, const float config[RV_CONFIG], float metrics[RV_METRICS]);
int32_t rv_bench(int32_t sample_rate, int32_t seconds, float metrics[RV_BENCH]);

#ifdef __cplusplus
}
#endif
