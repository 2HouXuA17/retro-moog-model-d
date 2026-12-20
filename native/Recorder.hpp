#pragma once
#include "Realtime.hpp"
#include <cstdio>
#include <algorithm>
#include <cstdint>

namespace modeld {
// Only used by the main thread. The producer writes to the bounded capture ring.
class Recorder {
    FILE* stream=nullptr;
    uint32_t sampleRate=0;
    unsigned char header[44]{};
    unsigned char block[3*8192]{};
    void stamp(int offset,uint32_t v){for(int i=0;i<4;i++)header[i+offset]=uint8_t(v>>(8*i));}
public:
    uint32_t size=0;
    bool error=false;
    ~Recorder(){if(stream)finish();}
    bool open(const char *path,double rate){
        if(stream)return false;
        stream=fopen(path,"wbx");if(!stream)return false;
        size=0;error=false;sampleRate=uint32_t(rate+.5);
        memcpy(header,"RIFF",4);memcpy(header+8,"WAVEfmt ",8);stamp(16,16);
        header[20]=1;header[22]=1;
        stamp(24,sampleRate);stamp(28,sampleRate*3);header[32]=3;header[34]=24;
        memcpy(header+36,"data",4);
        if(fwrite(header,1,44,stream)!=44){fclose(stream);stream=nullptr;return false;}
        return true;
    }
    bool drain(SampleRing& ring){
        if(!stream||error)return false;
        for(unsigned n=ring.count();n;){
            unsigned batch=std::min(n,8192u);
            if(size>0xffff0000-3*batch){error=true;return false;}
            for(unsigned i=0;i<batch;i++){
                const int q=int(std::round(std::clamp(ring.read(),-1.f,1.f)*8388607.f));
                for(int j=0;j<3;j++)block[i*3+j]=uint8_t(q>>(8*j));
            }
            if(fwrite(block,3,batch,stream)!=batch){error=true;return false;}
            n-=batch;size+=batch*3;
        }
        return true;
    }
    bool finish(){
        if(!stream)return false;
        if(size&1)fputc(0,stream);
        stamp(4,size+36+(size&1));stamp(40,size);
        if(fseek(stream,0,SEEK_SET)!=0||fwrite(header,1,44,stream)!=44)error=true;
        if(fclose(stream))error=true;
        stream=nullptr;return !error;
    }
    bool active() const{return stream!=nullptr;}
};
} // namespace modeld
