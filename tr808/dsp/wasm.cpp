#include "drums.h"

extern "C" {
__attribute__((optnone)) void *memset(void *dst, int v, __SIZE_TYPE__ bytes) {
    auto d = static_cast<unsigned char *>(dst);
    for (__SIZE_TYPE__ i=0; i<bytes; ++i) d[i]=v;
    return dst;
}
__attribute__((optnone)) void *memcpy(void *dst, const void *src, __SIZE_TYPE__ bytes) {
    auto d = static_cast<unsigned char *>(dst);
    auto s = static_cast<const unsigned char *>(src);
    for (__SIZE_TYPE__ i=0; i<bytes; ++i) d[i]=s[i];
    return dst;
}
static Drums drums;
static float samples[4096];
#define API __attribute__((visibility("default")))
API void init(float sampleRate) { drums.init(sampleRate); }
API void set(int id, float normalized) { drums.set(id,normalized); }
API void hit(int voice, float velocity) { drums.hit(voice,velocity); }
API void reset() { drums.reset(); }
API float *render(int frames) {
    if (frames<0 || frames>4096) return nullptr;
    for (int i=0; i<frames; ++i) samples[i]=drums.tick();
    return samples;
}
}
