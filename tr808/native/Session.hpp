#pragma once
#include "../dsp/drums.h"
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <memory>
#include <string>

namespace tr808 {
constexpr const char* titles[] = {
    "Bass Drum Level","Snare Drum Level","Low Tom / Conga Level","Mid Tom / Conga Level",
    "High Tom / Conga Level","Rim Shot / Claves Level","Clap / Maracas Level","Cowbell Level",
    "Cymbal Level","Open Hat Level","Closed Hat Level","Bass Drum Tone","Bass Drum Decay",
    "Snare Drum Tone","Snare Drum Snappy","Low Tuning","Mid Tuning","High Tuning",
    "Cymbal Tone","Cymbal Decay","Open Hat Decay","Master Volume","Accent"
};
enum : unsigned { Knobs=std::size(titles), Sync=Knobs, Bypass, Count };
struct Pattern {
    int bpm=120, swing=50, mode=0, variants=0, mute=0;
    uint16_t bits[2][12]{};
    bool operator==(const Pattern&) const = default;
};

// The UI writes a complete pattern into its own slot, then swaps with the
// waiting slot. The audio thread takes at most one snapshot per process block.
struct Patterns {
    Pattern slots[3];
    unsigned write=1, read=2;
    std::atomic<unsigned> waiting{0};
    void publish(const Pattern& pattern) {
        slots[write]=pattern;
        write=waiting.exchange(write|4) & 3;
    }
    const Pattern& acquire() {
        if (waiting.load() & 4) read=waiting.exchange(read) & 3;
        return slots[read];
    }
};

#include "default.hpp"

struct Session {
    // Main thread only, used for editor refresh and project state.
    Pattern pattern;
    std::string name;
    unsigned revision=0;
    Patterns queue;
    std::atomic<float> params[Count]{}, strikes[16]{}, peak{0};
    std::atomic<bool> play{false}, power{true};
    std::atomic<unsigned> midiHits{0};
    std::atomic<int> position{-1}, tempo{120};

    Session(){
        for(unsigned i=0;i<Knobs;i++) params[i]=Drums::defaults[i];
    }
    void setPattern(const Pattern& p, std::string label) {
        name=std::move(label);
        pattern=p;
        queue.publish(pattern);
        ++revision;
    }
};

struct Transport {
    bool playing=false;
    double bpm=0, quarters=NAN;
    int64_t samples=0;
};

// All fields below belong exclusively to the audio thread.
struct Player {
    Drums drums;
    float current[Count]{},gain=1;
    double rate=44100, phase=0, increment=0;
    int64_t next=0;
    int position=-1;
    bool running=false, synced=false, powered=true;

    void prepare(double fs, Session& session) {
        rate=fs;
        drums.init(float(fs));
        for(unsigned k=0;k<Count;k++) set(k,session.params[k].load());
        gain=current[Bypass] ? 0 : 1;
        running=false;
        session.position=position=-1;
    }
    void stop(Session& session) {
        drums.reset();
        session.position=position=-1;
        session.peak=0;
        running=false;
    }
    void set(unsigned k, float v) {
        current[k]=v;
        if(k<Knobs) drums.set(k,v);
    }
    void startBlock(Session& session) {
        if(powered!=session.power.load()){
            powered=session.power.load();
            stop(session);
        }
        for(unsigned i=0;i<Count;i++){
            const float v=session.params[i].load();
            if(current[i]!=v) set(i,v);
        }
        for(int i=0;i<16;i++) if(session.strikes[i].load()!=0){
            const float v=session.strikes[i].exchange(0);
            if(powered && v>0) drums.hit(i,v);
        }
    }
    // Timeline in sixteenth notes. Retain fractional samples at arbitrary
    // rates. Reconstruct the next edge on a seek or cycle wrap, including
    // negative project positions. Swing delays only odd edges.
    static double edge(int64_t n, int swing) {
        return double(n) + ((n & 1) ? (swing-50)*.02 : 0.);
    }
    void align(const Pattern& p, Session& session, const Transport& host={}, int offset=0) {
        const bool sync=current[Sync]!=0;
        const bool active=powered && (sync ? host.playing : session.play.load());
        const double tempo=sync && host.bpm>0 && host.bpm<10000 ? host.bpm : p.bpm;
        session.tempo=int(tempo+.5);
        increment=tempo/(15*rate);
        bool jump=!running || synced!=sync;
        if(jump) phase=0;
        synced=sync;
        running=active;
        if(!running){position=-1;return;}
        if(sync){
            const double time=std::isfinite(host.quarters) ? 4*host.quarters : double(host.samples)*increment;
            const double start=time+offset*increment;
            if(std::abs(start)<1e11){
                jump|=std::abs(start-phase)>increment;
                phase=start;
            }
        }
        if(jump){
            next=int64_t(std::floor(phase));
            while(edge(next,p.swing) < phase-increment*.5) ++next;
            position=(p.mode==2 ? int((next-1)&31) : p.mode*16+int((next-1)&15));
        }
    }
    void advance(const Pattern& p){
        if(!running) return;
        if(phase+increment*.5 >= edge(next,p.swing)){
            const int bank=p.mode==2 ? int((next&16)!=0) : p.mode;
            const int step=int(next&15);
            position=bank*16+step;
            const uint16_t mask=uint16_t(1u<<step);
            const float vel=(p.bits[bank][11]&mask) ? 2.f : 1.f;
            for(int i=0;i<11;i++) if(!(p.mute&(1<<i)) && (p.bits[bank][i]&mask)){
                int voice=(i>=2 && i<=6 && (p.variants&(1<<(i-2)))) ? i+9 : i;
                drums.hit(voice,vel);
            }
            ++next;
        }
        phase+=increment;
    }
    float sample() {
        if(!powered)return 0;
        gain+=std::clamp((current[Bypass] ? 0.f : 1.f)-gain,-.005f,.005f);
        return gain*drums.tick();
    }
};
} // namespace tr808
