#include "core.h"

using namespace modeld;
extern "C" {
__attribute__((optnone)) void *memset(void* dst, int v, __SIZE_TYPE__ n) {
    auto d=(unsigned char*)dst;
    for(__SIZE_TYPE__ i=0;i<n;i++) d[i]=(unsigned char)v;
    return dst;
}
__attribute__((optnone)) void *memcpy(void* dst,const void *src,__SIZE_TYPE__ n) {
    auto d=(unsigned char*)dst;
    auto s=(const unsigned char*)src;
    for(__SIZE_TYPE__ i=0;i<n;i++)d[i]=s[i];
    return dst;
}
static Engine engine;
static float out[4096],in[4096];
#define API __attribute__((visibility("default")))
API void init(float sampleRate){engine=Engine(sampleRate);}
API void send(int op,int key,float value,int src){engine.send(op,key,value,src);}
API void snap(){engine.snap();}
API void render(int frames,int external){if(frames>0&&frames<=4096)engine.render(out,frames,external?in:nullptr);}
API float* buffer(){return out;}
API float* input(){return in;}
API float status(int k){
    switch(k){
    case 0:return engine.peak;
    case 1:return engine.overload;
    case 2:return float(engine.keys.key);
    case 3:return engine.filterLevel;
    case 4:return engine.vca;
    case 5:return engine.pitch;
    case 6:return engine.filter.y[3];
    case 7:return engine.cutBase;
    case 8:return float(engine.phrase);
    default:return k>=100&&k<100+p::Count?engine.param[k-100]:0;
    }
}
}
