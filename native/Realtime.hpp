#pragma once
#include "../dsp/core.h"
#include <array>
#include <atomic>
#include <cmath>
#include <memory>
#include <string>
#include <cstring>
#include <vector>

namespace modeld {
// Multiple UI / MIDI producers, one audio consumer. A full queue never blocks the
// audio thread. The parameter mirror permits recovery without losing note-offs.
template<class Item,unsigned N>
struct Queue {
    static_assert((N&(N-1))==0);
    struct Cell { std::atomic<bool> full{false};Item value{};};
    std::array<Cell,N> cells;
    alignas(64) std::atomic<unsigned> head{0};
    alignas(64) std::atomic<unsigned> tail{0};
    bool push(const Item& x) noexcept {
        unsigned at=head.load(std::memory_order_relaxed);
        for(;;){
            if(at-tail.load(std::memory_order_acquire)>=N)return false;
            if(head.compare_exchange_weak(at,at+1,std::memory_order_relaxed))break;
        }
        auto& c=cells[at&(N-1)];
        c.value=x;c.full.store(true,std::memory_order_release);return true;
    }
    bool pop(Item& x) noexcept {
        const auto at=tail.load(std::memory_order_relaxed);
        auto& c=cells[at&(N-1)];
        if(!c.full.load(std::memory_order_acquire))return false;
        x=c.value;c.full.store(false,std::memory_order_release);
        tail.store(at+1,std::memory_order_release);return true;
    }
};
struct SampleRing {
    static constexpr unsigned size=1<<19;
    alignas(64) std::atomic<unsigned> head{0};
    alignas(64) std::atomic<unsigned> tail{0};
    float buffer[size]{};
    unsigned count() const {return head.load(std::memory_order_acquire)-tail.load(std::memory_order_acquire);}
    bool push(float x) {
        const auto pos=head.load(std::memory_order_relaxed);
        if(pos-tail.load(std::memory_order_acquire)>=size)return false;
        buffer[pos&(size-1)]=x;
        head.store(pos+1,std::memory_order_release);return true;
    }
    float read(){
        const auto pos=tail.load(std::memory_order_relaxed);
        if(pos==head.load(std::memory_order_acquire))return 0;
        auto f=buffer[pos&(size-1)];
        tail.store(pos+1,std::memory_order_release);
        return f;
    }
    void discard(){tail.store(head.load(std::memory_order_acquire),std::memory_order_release);}
};
struct Command { int op,index; float value;int source; };
struct MidiPacket {int b,a,v;};
struct Frame {
    float level=0,load=0;
    int note=-1,phrase=0;
    float samples[384]{};
};
struct Session {
    Engine synth;
    std::atomic<float> mirror[p::Count]{};
    std::atomic<double> sampleRate{0};
    std::atomic<int> channel{0};
    std::atomic<bool> overflow{false},inputConnected{false};
    std::atomic<int> program{0};
    std::atomic<unsigned> updates{0};
    Queue<Command,2048> incoming;
    Queue<MidiPacket,512> midiDisplay;
    Queue<Frame,8> frames;
    Frame scope;
    unsigned scopeHead=0,division=0,accum=0;
    Session(){for(int k=0;k<p::Count;k++)mirror[k]=p::info[k].initial;}
    void prepare(double rate){
        synth=Engine(float(rate));
        sampleRate=rate;restore();
        scopeHead=accum=division=0;
    }
    void restore(){
        for(int k=0;k<p::Count;k++)synth.send(Set,k,mirror[k].load());
        synth.snap();
    }
    void enqueue(Command msg){
        if(msg.op==Set){
            if(msg.index<0||msg.index>=p::Count)return;
            msg.value=safe(msg.index,msg.value);
            mirror[msg.index].store(msg.value,std::memory_order_relaxed);
        }
        if(!incoming.push(msg))overflow=true;
    }
    // Only called on the audio thread.
    void begin(){
        Command c{};
        for(unsigned i=0;i<2048&&incoming.pop(c);i++){
            if(c.op==99)restore();
            else synth.send(c.op,c.index,c.value,c.source);
        }
        if(overflow.exchange(false)){
            synth.send(Panic);restore();
        }
        synth.external=inputConnected.load(std::memory_order_relaxed);
    }
    void emit(float v){
        if(division++&1)return;
        scope.samples[scopeHead]=v;
        if(++scopeHead==384)scopeHead=0;
        if(++accum>=unsigned(sampleRate.load(std::memory_order_relaxed)/60.)){
            accum=0;
            Frame f;
            f.level=synth.peak;f.load=synth.overload;f.note=synth.keys.key;f.phrase=synth.phrase;
            for(int i=0;i<384;i++)f.samples[i]=scope.samples[(scopeHead+i)%384];
            frames.push(f);
        }
    }
    void midi(int b,int a,int v){
        int ch=channel.load(std::memory_order_relaxed);
        if((ch&&ch!=1+(b&15))||b<128||b>=240)return;
        auto cmd=[&](int op,int k,float val){enqueue({op,k,val,1});};
        switch(b&240){
        case 144:if(v){cmd(NoteOn,a,v/127.f);break;} [[fallthrough]];
        case 128:cmd(NoteOff,a,0);break;
        case 160:case 208:cmd(Pressure,0,((b&240)==208?a:v)/127.f);break;
        case 224:cmd(Set,p::bend,((a|(v<<7))-8192)/8192.f);break;
        case 176:
            if(a==64)cmd(Pedal,0,v>=64);
            if(a==1)cmd(Set,p::mod,v/127.f);
            if(a==33)cmd(Set,p::mod,(std::floor(mirror[p::mod]*16383.f/128.f)*128+v)/16383.f);
            if(a==120)cmd(Panic,0,0);
            if(a==123||a==121)cmd(ClearSource,0,0);
            break;
        }
        midiDisplay.push({b,a,v});
    }
};
struct Standalone:Session {
    SampleRing externalInput,capture;
    std::atomic<bool> armed{false},recordOverrun{false};
    std::atomic<unsigned> writing{0};
    bool primed=false;
    std::atomic<unsigned long> renders{0};
    void render(float* left,float* right,int n){
        begin();
        writing.fetch_add(1);
        const bool recording=armed.load();
        if(!synth.external)primed=false;
        if(synth.external&&!primed&&externalInput.count()>=unsigned(n))primed=true;
        if(synth.external&&externalInput.count()>unsigned(std::max(n*6,3072)))externalInput.discard();
        for(int i=0;i<n;i++){
            float in=primed?externalInput.read():0.f;
            float f=synth.tick(clamp(in,-8.f,8.f));
            left[i]=f;if(right)right[i]=f;
            if(recording&&!capture.push(f))recordOverrun=true;
            emit(f);
        }
        writing.fetch_sub(1);
        renders.fetch_add(1);
    }
};
} // namespace modeld
