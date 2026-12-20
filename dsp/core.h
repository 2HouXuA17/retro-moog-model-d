// One voice, shared by the AudioWorklet, Core Audio and VST3. No runtime library
// calls, allocation, locks, or exceptions on the render path.
#pragma once
#include "params.h"
#include "halfband.h"

namespace modeld {
using U32 = unsigned;
inline float minf(float a, float b) { return a < b ? a : b; }
inline float maxf(float a, float b) { return a > b ? a : b; }
inline float clamp(float x, float l, float h) {return minf(h,maxf(x,l));}
inline float absf(float x){return __builtin_fabsf(x);}
inline float clean(float x){return absf(x)<1e-19f ? 0.0f : x;}
inline float safe(int id, float v){
    const auto &a=p::info[id];
    if(!__builtin_isfinite(v))return a.initial;
    v=clamp(v,a.low,a.high);
    return a.divisions? __builtin_floorf(v+.5f) : v;
}
inline float lerp(float a,float b,float v){return a+(b-a)*v;}
inline float pow2(float h){
    // Center the fractional part on 0. No tables or calls into the JS host.
    const int e=int(__builtin_floorf(h+.5f));
    const float t=(h-e)*.69314718056f;
    const auto bits=U32(e+127)<<23;
    const float scale=__builtin_bit_cast(float,bits);
    return scale*(1.f+t*(1.f+t*(.5f+t*(1.f/6+t*(1.f/24+t*(1.f/120+t*(1.f/720+t/5040)))))));
}
inline float noteHz(float n){return 440.f*pow2((n-69.f)*(1.f/12));}
inline float sat(float v){
    // [7/6] Padé approximation to the differential pair characteristic.
    v=clamp(v,-4.85f,4.85f);
    float u=v*v;
    return v*(135135.f+u*(17325.f+u*(378.f+u))) /
             (135135.f+u*(62370.f+u*(3150.f+28.f*u)));
}
inline float prewarp(float x){
    // tan(x) over the bounded oversampled passband.
    float u=x*x;
    return x*(105.f-u*(10.f-u/15.f))/(105.f-u*(45.f-u));
}
inline float rate(float seconds,float dt){return 1.f-pow2(-1.44269504f*dt/seconds);}
inline float controlTime(float v,bool decay){
    // Exponential interpolation between printed time marks, with distinct end stops.
    constexpr float points[]={0,1,2,4,6,7.5f,8.5f,10};
    constexpr float a[]={-9.965784f,-6.643856f,-2.321928f,-.736966f,0,2,2.906891f,3.321928f};
    constexpr float d[]={-7.965784f,-6.643856f,-2.321928f,-.736966f,0,2.321928f,3.321928f,5.129283f};
    const float *q=decay?d:a;
    int k=0;while(k<6 && v>points[k+1])++k;
    return pow2(lerp(q[k],q[k+1],(v-points[k])/(points[k+1]-points[k])));
}
struct Envelope {
    double level=0;
    bool rising=false;
    float rise=0,fall=0;
    void trigger(){rising=true;}
    void update(float a,float d,float dt){
        // Capacitor charges towards a rail above the comparator threshold.
        rise=1.79175947f*dt/controlTime(a,false);
        rise=rise*(1.f-rise*(.5f-rise/6.f));
        fall=4.60517019f*dt/controlTime(d,true);
        fall=fall*(1.f-fall*(.5f-fall/6.f));
    }
    float tick(bool gate,bool release,float sustain,float fast){
        if(!gate){
            rising=false;level*=1.-(release?fall:fast);
        } else if(rising){
            level+=(1.2-level)*rise;
            if(level>=1){level=1;rising=false;}
        } else level+=(sustain-level)*fall;
        if(level<1e-10)level=0;
        return float(level);
    }
};
struct Oscillator {
    double phase=0;
    float value=0, last=0, fade=1;
    int wave=-1;
    static float blep(float t,float d){
        if(t<d){float a=t/d-1.f;return -a*a;}
        if(t>1.f-d){float a=1.f+(t-1.f)/d;return a*a;}
        return 0;
    }
    static float blamp(float t,float d){
        float a=minf(t,1.f-t);
        if(a>=d)return 0;
        a=1.f-a/d;
        return d*a*a*a*(1.f/3);
    }
    static float tri(float t,float d){
        float half=t<.5f?t+.5f:t-.5f;
        return 1.f-4.f*absf(t-.5f)+4.f*(blamp(t,d)-blamp(half,d));
    }
    static float sample(int shape,bool third,float t,float d){
        if(shape>=3){
            const float width=shape==3?.5f:(shape==4?.33f:.147f);
            float edge=t-width;
            if(edge<0)edge+=1;
            // AC coupled pulse. The peak-to-peak level is independent of pulse width.
            return (2.f*((t<width?1.f:0.f)-width)+blep(t,d)-blep(edge,d))*.87f;
        }
        if(shape==0)return tri(t,d)*1.09f;
        const float saw=2.f*t-1.f-blep(t,d);
        if(shape==2)return saw;
        return third?-saw:.66f*tri(t,d)+.69f*saw;
    }
    float tick(float freq,float dt,int shape,bool third){
        float step=clamp(freq*dt,0.00000001f,.245f);
        phase+=step;
        if(phase>=1)phase-=1;
        float t=float(phase);
        if(shape!=wave){
            if(wave>=0){last=value;fade=0;}
            wave=shape;
        }
        const float next=sample(shape,third,t,step);
        if(fade<1)fade=minf(1,fade+dt*800.f);
        value=lerp(last,next,fade);
        return value;
    }
};
struct Noise {
    U32 state=0x08d31a55;
    float poles[6]{},red=0;
    // Run noise at the internal rate. A boxcar spanning about 1/48000 s
    // keeps the same low-frequency power across the host's sample rates.
    float taps[8]{},scale=1;
    int width=4,pos=0;
    float white(){
        state^=state<<13;state^=state>>17;state^=state<<5;
        return float(int(state))*(1.f/2147483648.f);
    }
    float poleRate[6]{},redRate=0;
    void init(float dt){
        float factor=1.f/(48000.f*dt);
        width=int(clamp(factor+.5f,1,8));
        scale=__builtin_sqrtf(factor)/width;
        // Per-octave energy is approximated by six log-spaced lowpass branches.
        for(int i=0;i<6;i++)poleRate[i]=rate(1.f/(6.283185f*(19.f*float(1<<(2*i)))),dt);
        redRate=rate(.009f,dt);
    }
    float bandlimited(){
        taps[pos++]=white();
        if(pos==width)pos=0;
        float total=0;
        for(int i=0;i<width;i++)total+=taps[i];
        return total*scale;
    }
    float pink(float v){
        float sum=.056f*v;
        float w=4.8f;
        for(int i=0;i<6;i++){
            poles[i]+=poleRate[i]*(v-poles[i]);
            sum+=w*poles[i];w*=.5f;
        }
        red+=redRate*(v-red);
        return sum*.697f;
    }
};
struct Ladder {
    // Four implicit trapezoidal integrators with nonlinear input and output
    // transconductances. Solve the cyclic Jacobian directly, with no extra
    // unit delay around the resonance loop. z holds the trapezoid histories.
    float z[4]{},y[4]{};
    float process(float input,float g,float k){
        float a=y[0],b=y[1],c=y[2],d=y[3];
        for(int pass=0;pass<2;pass++){
            const float u=sat(input-k*d);
            const float v0=sat(a),v1=sat(b),v2=sat(c),v3=sat(d);
            const float d0=g*(1-v0*v0),d1=g*(1-v1*v1),d2=g*(1-v2*v2),d3=g*(1-v3*v3);
            const float r0=1/(1+d0),r1=1/(1+d1),r2=1/(1+d2),r3=1/(1+d3);
            const float m0=-g*k*(1-u*u)*r0,m1=d0*r1,m2=d1*r2,m3=d2*r3;
            const float t0=(z[0]-a+g*(u-v0))*r0;
            const float t1=(z[1]-b+g*(v0-v1))*r1+m1*t0;
            const float t2=(z[2]-c+g*(v1-v2))*r2+m2*t1;
            const float t3=(z[3]-d+g*(v2-v3))*r3+m3*t2;
            const float dd=t3/(1.f-m0*m1*m2*m3);
            const float da=m0*dd;
            a+=t0+da;b+=t1+da*m1;c+=t2+da*m1*m2;d+=dd;
        }
        y[0]=a;y[1]=b;y[2]=c;y[3]=d;
        for(int i=0;i<4;i++)z[i]=clamp(2*y[i]-z[i],-4,4);
        return d;
    }
};
template<int N>
struct Decimator {
    float buffer[64]{};
    int end=0;
    float step(float a,float b,const float *coeff){
        buffer[(end+1)&63]=a;
        end=(end+2)&63;
        buffer[end]=b;
        int center=end-(N*2-1);
        float result=.5f*buffer[center&63];
        for(int i=0;i<N;i++){
            int lag=2*i+1;
            result+=coeff[i]*(buffer[(center+lag)&63]+buffer[(center-lag)&63]);
        }
        return result;
    }
};
struct Keys {
    struct Entry {U32 order;float velocity;bool lifted;};
    Entry pressed[4][128]{};
    bool sustain[4]{};
    U32 counter=0;
    int key=-1,from=-1;
    float strength=1;
    bool choose(int policy){
        int k=-1,bank=-1;
        U32 order=0;
        for(int i=0;i<4;i++)for(int j=0;j<128;j++){
            auto& e=pressed[i][j];
            if(!e.order)continue;
            if(k<0||((policy==2||k==j)?e.order>order:(policy==1?j>k:j<k))){
                k=j;bank=i;order=e.order;strength=e.velocity;
            }
        }
        bool changed=k!=key||bank!=from;
        key=k;from=bank;return changed;
    }
    void pedal(int src,bool state){
        sustain[src]=state;
        if(!state)for(auto &e:pressed[src])if(e.lifted)e={};
    }
    void clear(int src){
        sustain[src]=false;
        for(auto &e:pressed[src])e={};
    }
};
enum Event {Set=0, NoteOn, NoteOff, Pedal, Pressure, Panic, ClearSource, Plug, HoldGate, Preview};
struct Engine {
    float param[p::Count]{},smooth[p::Count]{};
    Keys keys;
    Oscillator vco[3];
    Envelope filterEnv,ampEnv;
    Noise noise;
    Ladder filter;
    Decimator<6> high;
    Decimator<16> low;
    float dt=0,sub=0,slow=0,fast=0,release=0,dcRate=0,fbRate=0;
    double pitch=48; // Accumulate very slow glides without rounding the step to zero.
    float velocity=1,pressure=0,pressureSmooth=0;
    int tapSamples=0;
    float oscDrift[3]{},destDrift[3]{};
    float vca=0,filterLevel=0,signal=0,feedback=0,dc=0,fbDC=0;
    float overload=0,peak=0,lastExternal=0;
    float glideStep=1,lfoInc=0,refInc=0,cutBase=0;
    float pitchRatios[3]{},driftAlpha=0;
    double lfoPhase=0,refPhase=0;
    bool external=false,started=false,holdGate=false;
    int tickCount=0,driftCounter=0,oversampling=4;
    int phrase=0,playStep=0;
    double beats=0,stepEnd=0,offBeat=0;
    int previewNote=-1;
    void audition(int mode){
        if(phrase)send(ClearSource,0,0,2);
        phrase=(mode>=1&&mode<=5)?mode:0;
        playStep=0;beats=stepEnd=offBeat=0;previewNote=-1;
    }
    void transport(){
        // Each phrase is 2 bars. Gates can tie across the grid.
        struct Step {int note;float duration,gate;};
        static constexpr Step bass[]={{48,3,.49},{48,1,.7},{55,2,.55},{58,2,.95},{60,3,.5},{51,1,.53},{53,2,.69},{55,2,.85},{48,2,.6},{60,1,.6},{58,1,.7},{55,3,.68},{51,1,.5},{53,2,.72},{51,2,.6},{48,4,.79},{0}};
        static constexpr Step lead[]={{60,3,.93},{63,1,1.08},{65,2,.8},{67,4,1.08},{70,2,.95},{72,4,.76},{75,2,.7},{72,2,.8},{70,2,1.08},{67,4,.92},{65,2,.76},{60,4,.83},{0}};
        static constexpr Step pluck[]={{48,2,.62},{55,2,.75},{60,2,.56},{63,2,.65},{67,3,.78},{70,1,.62},{67,2,.73},{63,2,.74},{53,2,.71},{56,2,.68},{60,2,.77},{65,2,.6},{68,2,.69},{67,2,.81},{60,4,.86},{0}};
        static constexpr Step texture[]={{48,12,.9},{55,4,.85},{60,16,.84},{0}};
        static constexpr Step hits[]={{48,4,.42},{48,4,.4},{48,3,.4},{48,1,.3},{48,4,.6},{48,4,.5},{48,4,.5},{48,3,.3},{48,1,.4},{48,4,.5},{0}};
        const Step* score=phrase==1?bass:phrase==2?lead:phrase==3?pluck:phrase==4?texture:hits;
        if(previewNote!=-1&&beats>=offBeat){
            send(NoteOff,previewNote,0,2);previewNote=-1;
        }
        if(beats>=stepEnd){
            Step st=score[playStep++];
            if(!st.note){audition(0);return;}
            int prior=previewNote;
            previewNote=st.note;
            send(NoteOn,previewNote,.87f,2);
            if(prior!=-1&&prior!=previewNote)send(NoteOff,prior,0,2);
            offBeat=stepEnd+st.duration*st.gate;
            stepEnd+=st.duration;
        }
        beats+=dt*(phrase==1?6.8:phrase==5?8.0:6.4);
    }
    Engine(float sampleRate=48000){
        for(int i=0;i<p::Count;i++)smooth[i]=param[i]=p::info[i].initial;
        init(sampleRate);
    }
    void init(float sampleRate){
        dt=1.f/clamp(sampleRate,8000,384000);
        oversampling=sampleRate>=160000?1:(sampleRate>=80000?2:4);
        sub=dt/oversampling;
        slow=rate(.004f,dt);fast=rate(.0014f,dt);release=rate(.00215f,dt);
        dcRate=rate(.019894f,dt);fbRate=rate(.009947f,sub);
        driftAlpha=rate(.48f,dt);
        refInc=440*dt;
        noise.init(sub);
        vco[1].phase=.148;
        vco[2].phase=.633;
        update();
    }
    void reselect(bool attack){
        const bool old=keys.key>=0||holdGate;
        keys.choose(int(param[p::priority]));
        if(keys.key>=0){
            if(!started){pitch=float(keys.key);started=true;velocity=keys.strength;}
            if(!old||(attack&&param[p::multi]>.5f)){ampEnv.trigger();filterEnv.trigger();}
        }
    }
    void send(int action,int index=0,float value=0,int src=0){
        if(src<0||src>3||!__builtin_isfinite(value))return;
        switch(action){
        case Set:
            if(index<0||index>=p::Count)return;
            param[index]=safe(index,value);
            if(index==p::priority)reselect(false);
            if(index==p::power&&value<.5f){send(Panic);param[p::power]=0;}
            break;
        case NoteOn:
            if(index<0||index>127||!param[p::power])return;
            if(phrase&&src!=2)audition(0);
            keys.pressed[src][index]={++keys.counter,clamp(value,0,1),false};
            reselect(true);
            // A single click can arrive as on + off in the very first audio
            // block. Only give the onscreen/typing keyboard a minimum attack.
            tapSamples=src==0&&keys.key==index&&keys.from==0?int(.022f/dt):0;
            break;
        case NoteOff:
            if(index<0||index>127)return;
            if(keys.sustain[src])keys.pressed[src][index].lifted=true;
            else keys.pressed[src][index]={};
            reselect(false);
            if(keys.key>=0&&keys.from!=0)tapSamples=0;
            break;
        case Pedal:keys.pedal(src,value>=.5f);reselect(false);break;
        case Pressure:pressure=clamp(value,0,1);break;
        case Panic:
            for(int i=0;i<4;i++)keys.clear(i);
            holdGate=false;tapSamples=0;keys.choose(0);started=false;phrase=0;previewNote=-1;
            param[p::bend]=0;param[p::a440]=0;
            pressure=0;feedback=0;fbDC=0;
            ampEnv={};filterEnv={};filter={};break;
        case ClearSource:if(src==0)tapSamples=0;keys.clear(src);reselect(false);break;
        case Preview:audition(param[p::power]?index:0);break;
        case Plug:external=value>.5f;break;
        case HoldGate:
            if(!holdGate&&keys.key<0&&value>.5f){ampEnv.trigger();filterEnv.trigger();}
            holdGate=value>.5f;break;
        }
    }
    void snap(){
        for(int i=0;i<p::Count;i++)smooth[i]=param[i];
        update();
    }
    void update(){
        const float *q=smooth;
        filterEnv.update(q[p::fAttack],q[p::fDecay],dt);
        ampEnv.update(q[p::aAttack],q[p::aDecay],dt);
        glideStep=12*dt*1000.f*pow2(-1.32877124f*q[p::glide]);
        lfoInc=.05f*pow2(1.19657843f*q[p::lfoRate])*dt;
        cutBase=10.f*pow2((5+q[p::cutoff])*1.09657843f);
        constexpr float range[6]={1.f/512,.25f,.5f,1.f,2.f,4.f};
        pitchRatios[0]=range[int(param[p::range1])]*pow2(oscDrift[0]*q[p::drift]);
        pitchRatios[1]=range[int(param[p::range2])]*pow2(oscDrift[1]*q[p::drift]+q[p::freq2]/12.f);
        bool tracking=param[p::osc3Ctrl]>.5f;
        bool lo=param[p::range3]<.5f;
        pitchRatios[2]=range[int(param[p::range3])]*pow2(oscDrift[2]*q[p::drift]+q[p::freq3]*(tracking?1.f/12:.55f));
        if(!tracking)pitchRatios[2]*=lo?1024.f:130.81278f;
    }

    static float level(float a){return a*(.036f+.0064f*a);}
    float tick(float input=0){
        if(phrase)transport();
        float *q=smooth;
        for(int i=0;i<p::Count;i++){
            const float delta=param[i]-q[i];
            q[i]=absf(delta)<.00001f?param[i]:q[i]+(i==p::bend||p::info[i].divisions?fast:slow)*delta;
        }
        if((tickCount++&7)==0)update();
        if(--driftCounter<=0){
            for(int j=0;j<3;j++)destDrift[j]=noise.white()*.0043f;
            driftCounter=int(.32f/dt);
        }
        for(int j=0;j<3;j++)oscDrift[j]+=driftAlpha*(destDrift[j]-oscDrift[j]);
        if(keys.key>=0){
            const double dist=keys.key-pitch;
            if(param[p::glideOn]>.5f&&(dist>glideStep||dist<-glideStep))
                pitch+=dist>0?glideStep:-glideStep;
            else pitch=keys.key;
            velocity+=fast*(keys.strength-velocity);
        }
        pressureSmooth+=slow*(pressure-pressureSmooth);
        const bool gate=(keys.key>=0||holdGate||tapSamples>0)&&param[p::power]>.5f;
        if(tapSamples>0)--tapSamples;
        const bool tail=param[p::decay]>.5f;
        filterLevel=filterEnv.tick(gate,tail,.1f*q[p::fSustain],release);
        const float amp=ampEnv.tick(gate,tail,.1f*q[p::aSustain],release);
        const float envelope=amp*(.82f+.18f*amp)*lerp(1,velocity,q[p::velocity]);
        vca=clean(vca+fast*(envelope-vca));
        lfoPhase+=lfoInc;if(lfoPhase>=1)lfoPhase-=1;
        const float lfo=lerp(1-4*absf(float(lfoPhase)-.5f),lfoPhase<.5?1.f:-1.f,q[p::lfoSquare]);
        refPhase+=refInc;if(refPhase>=1)refPhase-=1;
        float t=4*absf(float(refPhase)-.5f)-1;
        float u=t*t;
        const float tone=t*(1.5707963f+u*(-.6459641f+u*(.0796926f+u*(-.00468175f+.00016044f*u))));
        const float keyPitch=float(pitch)+q[p::transpose]+q[p::bend]*q[p::bendRange];
        const float basePitch=noteHz(keyPitch+q[p::tune]);
        const float gain1=level(q[p::vol1])*q[p::osc1],gain2=level(q[p::vol2])*q[p::osc2],gain3=level(q[p::vol3])*q[p::osc3];
        const float noiseGain=level(q[p::noise])*q[p::noiseOn]*1.62f;
        const float extLevel=level(q[p::external])*q[p::extOn];
        const float master=level(q[p::volume])*q[p::main];
        const float monitor=lerp(master,level(q[p::phones]),q[p::monitor]);
        const float tracking=(q[p::track1]+2*q[p::track2])/3.f;
        const float fc=cutBase*pow2((keyPitch-48.f)*(1.f/12)*tracking+filterLevel*(.4f*q[p::contour])+pressureSmooth*q[p::after]*3.f);
        const float resonance=.494f*q[p::emphasis];
        const float modDepth=q[p::mod]*(.19f+.81f*q[p::mod]);
        const float mix=.1f*q[p::mix];
        const float maxFc=minf(32000.f,.189f/sub);
        const float mixerGain=.49f;
        const float comp=2.08f*(1.f+.066f*resonance);
        const float tuner=tone*.285f*q[p::a440];
        const bool track3=param[p::osc3Ctrl]>.5f;
        const int wave1=int(param[p::wave1]),wave2=int(param[p::wave2]),wave3=int(param[p::wave3]);
        float frames[4]{};
        float overloadInput=0;
        for(int j=0;j<oversampling;j++){
            const float white=noise.bandlimited(),pink=noise.pink(white);
            const float noiseIn=lerp(white,pink,q[p::pink])*noiseGain;
            const float modNoise=lerp(pink,noise.red*11.f,q[p::pink]);
            const float modR=lerp(modNoise,lfo,q[p::sourceB]);
            const float modL=lerp(vco[2].value,filterLevel,q[p::sourceA]);
            const float mod=lerp(modL,modR,mix)*modDepth;
            const float pitchHz=basePitch*pow2(q[p::oscMod]*mod*1.94f);
            const float f3=track3?pitchHz*pitchRatios[2]:pitchRatios[2];
            const float x1=vco[0].tick(minf(22000,pitchHz*pitchRatios[0]),sub,wave1,false);
            const float x2=vco[1].tick(minf(22000,pitchHz*pitchRatios[1]),sub,wave2,false);
            const float x3=vco[2].tick(minf(22000,f3),sub,wave3,true);
            const float extIn=external ? 2.15f*lerp(lastExternal,input,float(j+1)/oversampling) : feedback*3.1f;
            const float ext=extIn*extLevel;
            overloadInput=maxf(overloadInput,absf(ext));
            float sum=(x1*gain1+x2*gain2+x3*gain3+noiseIn+1.6f*sat(ext*.625f))*mixerGain;
            sum=1.47f*sat(.68f*sum+.021f)-.030865f;
            // A very small noise floor seeds the free-running filter when all channels are muted.
            const float cutoff=clamp(fc*pow2(mod*q[p::filterMod]*4.5f),5.f,maxFc);
            const float g=prewarp(3.14159265f*cutoff*sub);
            const float filtered=filter.process(sum+white*.000001f,g,resonance);
            const float line=sat(comp*filtered*vca+tuner);
            fbDC+=fbRate*(line*master-fbDC);
            feedback=line*master-fbDC;
            frames[j]=line*monitor*q[p::power];
        }
        lastExternal=input;
        float out=frames[0];
        if(oversampling==4){
            const float first=high.step(frames[0],frames[1],lowPassA);
            const float second=high.step(frames[2],frames[3],lowPassA);
            out=low.step(first,second,lowPassB);
        } else if(oversampling==2)out=low.step(frames[0],frames[1],lowPassB);
        dc=clean(dc+dcRate*(out-dc));
        signal=clamp((out-dc)*.735f,-.944f,.944f);
        peak=clean(maxf(absf(signal),peak*(1-10*dt)));
        overload=clean(maxf(overloadInput,overload*(1-6*dt)));
        return signal;
    }
    void render(float *out,int count,const float *in=nullptr){
        for(int i=0;i<count;i++)out[i]=tick(in?clamp(in[i],-8,8):0);
    }
};
} // namespace modeld
