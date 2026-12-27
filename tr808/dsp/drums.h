#pragma once

// Monophonic per drum. No heap allocation, locks, host calls, samples or tables of audio.
// Rate, resonance and decay targets informed by the TR-808 Service Notes (pp. 6, 7, 14).
// This is a signal model of the voices, not a component-level circuit simulation.
class Drums {
public:
    static constexpr float defaults[23]={
        .82f,.72f,.66f,.66f,.66f,.59f,.62f,.50f,.54f,.58f,.61f,
        .61f,.48f,.52f,.61f,.50f,.50f,.50f,.54f,.46f,.42f,.72f,.56f
    };

private:
    static float min(float a,float b) { return a<b?a:b; }
    static float clamp(float x) { return x>0?min(x,1):0; }
    static float abs(float x) { return __builtin_fabsf(x); }
    static float sat(float x) {
        x=x>3?3:(x<-3?-3:x);
        return x*(27+x*x)/(27+9*x*x);
    }
    // Keep the bus linear through normal levels. Round the peaks of dense accents.
    static float limit(float x) {
        float a=abs(x);
        if (a<.68f) return x;
        float excess=a-.68f;
        float out=.68f+excess/(1+excess*3.85f);
        return x<0?-out:out;
    }
    // Oscillator phases are in cycles. Fold to [-pi/2,pi/2] before evaluation.
    static float sine(float &phase,float inc) {
        phase+=inc;
        if (phase>=1) phase-=1;
        float x=(.25f-abs(abs(phase-.5f)-.25f))*6.28318531f;
        float u=x*x;
        float y=x*(1+u*(-.16666657f+u*(.00833296f+u*(-.00019807f+u*.00000260f))));
        return phase>.5f?-y:y;
    }
    static float blep(float t,float step) {
        if (t<step) { float a=t/step-1; return -a*a; }
        if (t>1-step) { float a=(t-1)/step+1; return a*a; }
        return 0;
    }
    static float square(float t,float step,float duty) {
        float falling=t-duty;
        return (falling<0?1.f:-1.f)+blep(t,step)-blep(falling<0?falling+1:falling,step);
    }
    // Trapezoidal state-variable section with unity peak gain in bandpass mode.
    struct Filter {
        float k=0,a=0,b=0,c=0,u=0,v=0,lo=0,mid=0,hi=0;
        void tune(float normalized,float q) {
            float f=min(normalized,.435f)*3.14159265f;
            float x=f*f;
            float g=f*(105-x*(10-x/15))/(105-x*(45-x));
            k=1/q;
            a=1/(1+g*(g+k));
            b=g*a;
            c=g*b;
        }
        void tick(float x) {
            float d=x-v;
            float y=a*u+b*d;
            lo=v+b*u+c*d;
            u=2*y-u;
            v=2*lo-v;
            mid=k*y;
            hi=x-lo-mid;
        }
    };
    struct Voice {
        float strength=0,accent=0,p=0,q=0;
        float env=1,edge=1,ring=1;
        float carry=0,last=0,crossfade=0;
        int age=0;
        bool choke=false;
        void trigger(float gain,float amount) {
            float previous=last;
            *this=Voice{};
            carry=previous;
            crossfade=Drums::abs(previous)>.0001f?1.f:0.f;
            strength=gain;
            accent=amount;
        }
    };
    struct Circuit {
        Voice voice[16];
        Filter snap,wire,clap,maraca,noiseLP,rumble,bell,metalLo,metalHi,cymHP,hatHP;
        float phase[6]={.089f,.33f,.218f,.81f,.131f,.695f};
        float bassLP=0,dc=0;
        unsigned noise=0x8a7e10cfu;
        float white() {
            noise^=noise<<13; noise^=noise>>17; noise^=noise<<5;
            return float(noise>>8)*(1.f/8388608)-1;
        }
    } s;
    float dt=1.f/48000,noiseGain=1,slew=0,fade=0,dcRate=0;
    float target[23]{},p[23]{},decay[16]{},edge[16]{},secondary[16]{};
    float bassRate=0,hatRelease=0;
    int hatGate=0,burst=0;
    bool started=false;
    // Time in ms to fall to 10% amplitude. Small-step Padé approximation to exp(-x).
    float fall(float ms) const {
        float x=2302.58509f*dt/ms;
        return 1-x/(1+x*(.5f+x/12));
    }
    void coefficients(int id) {
        switch (id) {
            case 11: bassRate=1-fall(1.85f/(1+29*p[11]*p[11])); break;
            case 12: decay[0]=fall(50+p[12]*(250+500*p[12])); break;
            case 14: secondary[1]=fall(64+89*p[14]); break;
            case 19: decay[8]=fall(350+p[19]*(950-100*p[19])); break;
            case 20: {
                float ms=90+p[20]*(930-420*p[20]);
                hatGate=int(.00084f*ms/dt);
                decay[9]=fall(ms*1.68f);
                break;
            }
        }
    }
    // A brief excitation plus a damped near-sine. The bend settles slightly flat
    // with a long decay. The lowpass shapes both the attack pulse and the body.
    float bass(Voice &v) {
        float bend=(76+26*v.accent)*v.edge;
        float hz=55.9f-4.6f*p[12]*p[12]+8.5f*v.ring+bend;
        float body=sine(v.p,hz*dt);
        float pulse=(v.age*dt<.00093f?.46f:-.13f)*v.edge;
        float input=sat(1.28f*body*v.env+(.28f+1.25f*p[11])*pulse);
        s.bassLP+=bassRate*(input-s.bassLP);
        return .96f*s.bassLP;
    }
    // Two bridged-T modes at the later board's pitches and gated, filtered noise.
    float snare(Voice &v) {
        float bend=1+.16f*v.edge;
        float low=sine(v.p,176*dt*bend);
        float high=sine(v.q,342*dt*bend);
        float skin=(.89f-.67f*p[13])*low+(.19f+.6f*p[13])*high;
        float buzz=(s.wire.lo+.23f*s.snap.mid)*p[14]*(.63f+.37f*p[14])*v.ring;
        return .71f*sat(1.15f*skin*v.env+1.85f*buzz+.18f*v.edge);
    }
    float tom(Voice &v,int i) {
        constexpr float low[]={80,120,165,165,250,370};
        constexpr float mid[]={90,135,185,185,280,400};
        constexpr float high[]={100,160,220,220,310,455};
        float t=2*p[15+i%3]-1;
        float hz=mid[i]+t*(t<0?mid[i]-low[i]:high[i]-mid[i]);
        float fundamental=sine(v.p,hz*dt*(1+.17f*v.edge+.044f*v.env));
        float strike=sine(v.q,hz*dt*(i<3?2.31f:2.86f));
        float tail=i<3?.30f*s.rumble.mid*v.ring:0;
        return .77f*sat(1.38f*fundamental*v.env+(.26f*strike+.15f)*v.edge+tail);
    }
    float rim(Voice &v) {
        float wood=sine(v.p,455*dt);
        float click=sine(v.q,1667*dt);
        return .69f*sat(2.45f*(.68f*wood+.59f*click+.21f*v.edge)*v.env);
    }
    float handclap(Voice &v) {
        // Three short bursts 10.5 ms apart, a softer fourth, and a shared diffuse tail.
        if (v.age==burst || v.age==2*burst) v.edge=1;
        if (v.age==3*burst) v.edge=.77f;
        float contour=.81f*v.edge+.39f*v.env;
        float band=s.clap.mid+.105f*s.maraca.hi;
        return .95f*sat(3.1f*contour*band);
    }
    float instrument(int i,Voice &v) {
        switch (i) {
            case 0: return bass(v);
            case 1: return snare(v);
            case 2: case 3: case 4: return tom(v,i-2);
            case 5: return rim(v);
            case 6: return handclap(v);
            case 7: return .75f*sat(1.5f*s.bell.mid*(.62f*v.edge+.38f*v.env));
            case 8: {
                float tone=p[18];
                float wash=s.cymHP.hi*v.env*(1.12f-.80f*tone);
                float sheen=s.hatHP.hi*((.22f+.90f*tone)*v.ring+.31f*v.edge);
                return .62f*(wash+sheen);
            }
            case 9: return .72f*s.hatHP.hi*(.82f*v.env+.18f*v.edge);
            case 10: return .84f*s.hatHP.hi*(.85f*v.env+.15f*v.edge);
            case 11: case 12: case 13: return tom(v,i-8);
            case 14: return .53f*sat(1.3f*sine(v.p,2490*dt)*v.env);
            default: return 1.04f*s.maraca.hi*(v.env-v.edge);
        }
    }
    // Six free-running Schmitt tones. Cymbal and hats share both the source and
    // the bright band, while cowbell draws only from the first two oscillators.
    void metal() {
        constexpr float hz[]={540.54f,800.0f,522.7f,369.6f,304.4f,205.3f};
        constexpr float duty[]={.521f,.475f,.536f,.459f,.477f,.531f};
        float sum=0;
        for (int i=0;i<6;++i) {
            float step=dt*hz[i];
            float &t=s.phase[i];
            t+=step;
            if (t>=1) t-=1;
            sum+=square(t,step,duty[i]);
            if (i==1) s.bell.tick(.59f*sum);
        }
        s.metalLo.tick(sum);
        s.metalHi.tick(sum);
        s.cymHP.tick(sat(1.50f*s.metalLo.mid));
        s.hatHP.tick(sat(2.35f*s.metalHi.mid));
    }
public:
    Drums() { init(48000); }
    void init(float rate) {
        dt=1/(rate>=8000 && rate<=768000?rate:48000);
        noiseGain=__builtin_sqrtf((1.f/48000)/dt);
        slew=1-fall(5.5f);
        fade=fall(1.15f);
        dcRate=1-fall(48);
        burst=int(.0105f/dt+.5f);
        hatRelease=fall(38);
        constexpr float times[]={300,61,200,130,100,13,150,112,800,450,50,180,100,80,25,31};
        constexpr float transients[]={9,7,23,19,14,2,8.7f,24,90,40,8,12,9,7,5,3.8f};
        for (int i=0;i<16;++i) {
            decay[i]=fall(times[i]);
            edge[i]=fall(transients[i]);
            secondary[i]=fall(i==8?410:i==0?122:times[i]*1.37f);
        }
        for (int i=0;i<23;++i) target[i]=defaults[i];
        reset();
    }
    void reset() {
        started=false;
        s=Circuit{};
        s.snap.tune(1650*dt,.71f);
        s.wire.tune(10800*dt,.68f);
        s.clap.tune(1080*dt,.84f);
        s.noiseLP.tune(16100*dt,.71f);
        s.maraca.tune(5650*dt,.63f);
        s.rumble.tune(370*dt,.48f);
        s.bell.tune(822*dt,1.08f);
        s.metalLo.tune(3440*dt,2.65f);
        s.metalHi.tune(7100*dt,2.08f);
        s.cymHP.tune(3100*dt,.79f);
        s.hatHP.tune(7250*dt,.83f);
        for (int i=0;i<23;++i) {
            p[i]=target[i];
            coefficients(i);
        }
    }
    void set(int id,float normalized) {
        if ((unsigned)id>=23 || !__builtin_isfinite(normalized)) return;
        target[id]=clamp(normalized);
        if (!started || id==22) {
            p[id]=target[id];
            coefficients(id);
        }
    }
    void hit(int voice,float velocity) {
        if ((unsigned)voice>=16 || !(velocity>0) || !__builtin_isfinite(velocity)) return;
        float amount=clamp(velocity-1)*p[22];
        s.voice[voice].trigger(min(velocity,1)+.75f*amount,amount);
        if (voice==10) s.voice[9].choke=true;
        if (voice==9) s.voice[10].choke=true;
    }
    float tick() {
        started=true;
        for (int i=0;i<22;++i) {
            if (p[i]==target[i]) continue;
            float d=target[i]-p[i];
            p[i]=abs(d)<.00001f?target[i]:p[i]+slew*d;
            coefficients(i);
        }
        float white=s.white()*noiseGain;
        s.snap.tick(white);
        s.wire.tick(s.snap.hi);
        s.noiseLP.tick(white);
        s.clap.tick(s.noiseLP.lo);
        s.maraca.tick(s.noiseLP.lo);
        s.rumble.tick(white);
        metal();

        float sum=0;
        for (int i=0;i<16;++i) {
            Voice &v=s.voice[i];
            if (v.strength==0) continue;
            float x=v.strength*instrument(i,v);
            // Retriggers such as a flam catch any residual value at the old phase.
            v.last=x+v.crossfade*(v.carry-x);
            if (v.crossfade>1e-9f) v.crossfade*=fade;
            else v.crossfade=0;
            sum+=p[i>=11?i-9:i]*v.last;
            ++v.age;
            v.env*=v.choke?fade:(i==9 && v.age>hatGate?hatRelease:decay[i]);
            if (v.edge>1e-9f) v.edge*=v.choke?fade:edge[i];
            if (v.ring>1e-9f) v.ring*=secondary[i];
            if (v.env<1e-6f && (i!=1 || v.ring<1e-6f) && (i!=8 || v.ring<1e-6f)) {
                v.strength=v.last=0;
                if (i==0) s.bassLP=0;
            }
        }
        s.dc+=dcRate*(sum-s.dc);
        if (abs(s.dc)<1e-15f) s.dc=0;
        return limit((sum-s.dc)*p[21]);
    }
};
