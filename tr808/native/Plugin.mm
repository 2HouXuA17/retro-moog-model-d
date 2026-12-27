#include "public.sdk/source/vst/vstsinglecomponenteffect.h"
#include "public.sdk/source/main/pluginfactory.h"
#include "pluginterfaces/base/ibstream.h"
#include "pluginterfaces/base/ustring.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstmidicontrollers.h"
#include "base/source/fstreamer.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "Panel.hpp"

extern CFBundleRef ghInst;
namespace {
using namespace Steinberg;
using namespace Steinberg::Vst;
using namespace tr808;
const FUID idTR808(0x751D29F8,0xBF4A4696,0x995DCC94,0x8FFA74F3);

class Editor final : public EditorView, public tr808::Hooks {
    __strong JPTR808View *panel=nil;
    std::shared_ptr<Session> session;
public:
    Editor(EditController *ctrl,std::shared_ptr<Session> s):EditorView(ctrl),session(s){
        rect=ViewRect(0,0,1260,765);
    }
    void begin(unsigned k) override {getController()->beginEdit(k);}
    void end(unsigned k) override {getController()->endEdit(k);}
    void edit(unsigned k,float v) override {
        getController()->setParamNormalized(k,v);
        getController()->performEdit(k,v);
    }
    void dirty() override {getController()->setDirty(true);}
    ~Editor() override { if(panel) removed(); }
    tresult PLUGIN_API isPlatformTypeSupported(FIDString type) override {
        return type && std::strcmp(type,kPlatformTypeNSView)==0 ? kResultTrue : kResultFalse;
    }
    tresult PLUGIN_API attached(void *parent,FIDString type) override {
        if(!parent || !ghInst || panel || isPlatformTypeSupported(type)!=kResultTrue)return kResultFalse;
        @autoreleasepool {
            NSURL *page=CFBridgingRelease(CFBundleCopyResourceURL(ghInst,CFSTR("instrument"),CFSTR("html"),nullptr));
            if(!page)return kResultFalse;
            panel=[[JPTR808View alloc] initWithFrame:NSMakeRect(0,0,rect.getWidth(),rect.getHeight())
                page:page session:session controller:this];
            [(__bridge NSView*)parent addSubview:panel];
            return EditorView::attached(parent,type);
        }
    }
    tresult PLUGIN_API removed() override {
        [panel detach];
        [panel removeFromSuperview];
        panel=nil;
        return EditorView::removed();
    }
    tresult PLUGIN_API onSize(ViewRect *r) override {
        if(!r)return kInvalidArgument;
        [panel setFrameSize:NSMakeSize(r->getWidth(),r->getHeight())];
        return EditorView::onSize(r);
    }
    tresult PLUGIN_API canResize() override {return kResultTrue;}
    tresult PLUGIN_API checkSizeConstraint(ViewRect *r) override {
        if(!r)return kInvalidArgument;
        r->right=r->left+std::clamp(r->getWidth(),900,3200);
        r->bottom=r->top+std::clamp(r->getHeight(),560,2200);
        return kResultTrue;
    }
};

static float valueFor(unsigned id,double value){
    return id>=Knobs ? float(value>=.5) : float(std::clamp(value,0.,1.));
}

struct Automation {
    IParamValueQueue *lane=nullptr;
    ParamID id=0;
    int32 next=0,offset=-1,previous=-1;
    double value=0,start=0;
    void advance(){
        previous=offset;
        start=value;
        while(next<lane->getPointCount()){
            if(lane->getPoint(next++,offset,value)==kResultOk && std::isfinite(value)){
                value=valueFor(id,value);
                return;
            }
        }
        lane=nullptr;
    }
};

class Instrument final : public SingleComponentEffect, public IMidiMapping {
    std::shared_ptr<Session> session=std::make_shared<Session>();
    Player player;
    void parameter(unsigned k, float v){
        if(k==Sync && player.current[k]!=v) session->play=false;
        session->params[k].store(v,std::memory_order_relaxed);
        player.set(k,v);
    }
    template<class T> void render(ProcessData& data,T** buffers,int channels){
        auto& s=*session;
        const auto& p=s.queue.acquire();
        player.startBlock(s);
        tr808::Transport clock;
        if(auto c=data.processContext){
            clock.playing=c->state & ProcessContext::kPlaying;
            clock.samples=c->projectTimeSamples;
            if(c->state & ProcessContext::kTempoValid)clock.bpm=c->tempo;
            if(c->state & ProcessContext::kProjectTimeMusicValid)clock.quarters=c->projectTimeMusic;
        }
        Automation lanes[Count]{};
        int count=0;
        auto *changes=data.inputParameterChanges;
        if(changes) for(int i=0;i<changes->getParameterCount() && count<Count;i++){
            auto *q=changes->getParameterData(i);
            if(!q || q->getParameterId()>=Count)continue;
            auto& a=lanes[count++];
            a.lane=q;
            a.id=q->getParameterId();
            a.value=player.current[a.id];
            a.advance();
        }

        auto *events=data.inputEvents;
        const int eventsCount=events ? events->getEventCount() : 0;
        int index=0;
        Vst::Event e{};
        bool waiting=false;
        float peak=0;
        for(int frame=0;frame<std::max(data.numSamples,1);frame++){
            const float previousSync=player.current[Sync];
            for(int i=0;i<count;i++){
                auto& a=lanes[i];
                while(a.lane && (a.offset<=frame || !data.numSamples)){
                    parameter(a.id,float(a.value));
                    a.advance();
                }
                if(a.lane && a.id<Knobs && a.offset>a.previous){
                    const double t=double(frame-a.previous)/(a.offset-a.previous);
                    parameter(a.id,float(a.start+t*(a.value-a.start)));
                }
            }
            while(index<eventsCount || waiting){
                if(!waiting && events->getEvent(index++,e)!=kResultOk)continue;
                if(e.sampleOffset>frame && data.numSamples){waiting=true;break;}
                waiting=false;
                if(e.busIndex || e.type!=Vst::Event::kNoteOnEvent || unsigned(e.noteOn.pitch)>=128)continue;
                const int voice=midiVoice[e.noteOn.pitch];
                if(player.powered && voice>=0 && e.noteOn.velocity>0){
                    player.drums.hit(voice,std::min(1.f,e.noteOn.velocity));
                    s.midiHits.fetch_or(1u<<voice);
                }
            }
            if(!data.numSamples) break;
            if(frame==0 || previousSync!=player.current[Sync])player.align(p,s,clock,frame);
            player.advance(p);
            const float mono=player.sample();
            peak=std::max(peak,std::abs(mono));
            for(int c=0;buffers && c<channels;c++) if(buffers[c]) buffers[c][frame]=T(mono);
        }
        s.position=player.position;
        // The metering timer consumes and clears this value. Never block audio.
        if(peak>s.peak.load())s.peak=peak;
        if(data.outputs && data.numOutputs) data.outputs[0].silenceFlags=peak>0 ? 0 : (1u<<channels)-1;
    }
public:
    static FUnknown* create(void*){return static_cast<IComponent*>(new Instrument);}
    tresult PLUGIN_API queryInterface(const TUID iid,void **obj) override{
        if(FUnknownPrivate::iidEqual(iid,IMidiMapping::iid)){
            *obj=static_cast<IMidiMapping*>(this);addRef();return kResultOk;
        }
        return SingleComponentEffect::queryInterface(iid,obj);
    }
    uint32 PLUGIN_API addRef() override { return SingleComponentEffect::addRef(); }
    uint32 PLUGIN_API release() override { return SingleComponentEffect::release(); }
    tresult PLUGIN_API initialize(FUnknown *host) override {
        auto r=SingleComponentEffect::initialize(host);
        if(r!=kResultOk)return r;
        @autoreleasepool {
            Kit kit;
            NSData *data=[NSData dataWithBytes:firstKit length:sizeof(firstKit)-1];
            if(!kit.decode([NSJSONSerialization JSONObjectWithData:data options:0 error:nil]))return kResultFalse;
            session->setPattern(kit.pattern,kit.name);
            for(unsigned i=0;i<Knobs;i++) session->params[i]=kit.params[i];
        }
        addEventInput(STR16("Drum Notes"),16);
        addAudioOutput(STR16("Main"),SpeakerArr::kStereo);
        processContextRequirements.needTransportState().needTempo().needProjectTimeMusic();
        for(unsigned i=0;i<Knobs;i++){
            String128 title{};
            UString(title,128).fromAscii(titles[i]);
            auto *q=new RangeParameter(title,i,STR16("%"),0,100,session->params[i].load()*100.);
            q->setPrecision(1);
            parameters.addParameter(q);
        }
        parameters.addParameter(STR16("Host Sync"),nullptr,1,0,ParameterInfo::kCanAutomate,Sync);
        parameters.addParameter(STR16("Bypass"),nullptr,1,0,ParameterInfo::kCanAutomate|ParameterInfo::kIsBypass,Bypass);
        return kResultOk;
    }
    tresult PLUGIN_API getMidiControllerAssignment(int32 bus,int16 ch,CtrlNumber cc,ParamID& tag) override {
        if(bus || ch<0 || ch>15)return kResultFalse;
        if(cc==7) tag=21;
        else if(cc>=16 && cc<=26) tag=cc-16;
        else if(cc>=70 && cc<=79) tag=cc-70+11;
        else return kResultFalse;
        return kResultOk;
    }
    tresult PLUGIN_API setParamNormalized(ParamID id,ParamValue val) override {
        if(id>=Count || !std::isfinite(val))return kResultFalse;
        float v=valueFor(id,val);
        if(id==Sync && session->params[id].load()!=v) session->play=false;
        session->params[id]=v;
        return SingleComponentEffect::setParamNormalized(id,v);
    }
    ParamValue PLUGIN_API getParamNormalized(ParamID id) override {
        return id<Count ? session->params[id].load() : 0.;
    }
    IPlugView *PLUGIN_API createView(FIDString type) override {
        return type && std::strcmp(type,ViewType::kEditor)==0 ? new Editor(this,session) : nullptr;
    }
    tresult PLUGIN_API setupProcessing(ProcessSetup& setup) override {
        if(!std::isfinite(setup.sampleRate)||setup.sampleRate<=0)return kResultFalse;
        auto r=SingleComponentEffect::setupProcessing(setup);
        if(r==kResultOk)player.prepare(setup.sampleRate,*session);
        return r;
    }
    tresult PLUGIN_API canProcessSampleSize(int32 bits) override {
        return bits==kSample32 || bits==kSample64 ? kResultTrue : kResultFalse;
    }
    tresult PLUGIN_API setBusArrangements(SpeakerArrangement *ins,int32 ni,SpeakerArrangement *outs,int32 no) override {
        if(ni || no!=1 || !outs || (outs[0]!=SpeakerArr::kStereo && outs[0]!=SpeakerArr::kMono))return kResultFalse;
        return SingleComponentEffect::setBusArrangements(ins,ni,outs,no);
    }
    tresult PLUGIN_API setActive(TBool on) override {
        if(!on)player.stop(*session);
        return kResultOk;
    }
    tresult PLUGIN_API setProcessing(TBool on) override {
        if(!on)player.stop(*session);
        return kResultOk;
    }
    uint32 PLUGIN_API getTailSamples() override {return uint32(std::clamp(processSetup.sampleRate,8000.,768000.)*10.);}
    tresult PLUGIN_API process(ProcessData& data) override {
        if(data.numSamples<0 || data.numOutputs>1 || data.numInputs)return kInvalidArgument;
        auto *out=data.outputs && data.numOutputs ? data.outputs : nullptr;
        const int ch=out ? std::clamp(out->numChannels,0,2) : 0;
        if(data.symbolicSampleSize==kSample32)render(data,out ? out->channelBuffers32 : nullptr,ch);
        else if(data.symbolicSampleSize==kSample64)render(data,out ? out->channelBuffers64 : nullptr,ch);
        else return kResultFalse;
        return kResultOk;
    }
    tresult PLUGIN_API getState(IBStream *stream) override {
        if(!stream)return kInvalidArgument;
        @autoreleasepool {
            auto& s=*session;
            NSMutableDictionary *settings=[Kit::encode(s) mutableCopy];
            settings[@"power"]=@(s.power.load());
            NSData *data=[NSJSONSerialization dataWithJSONObject:settings options:NSJSONWritingSortedKeys error:nil];
            IBStreamer io(stream,kLittleEndian);
            if(!data || !io.writeInt32(0x8080001) || !io.writeInt32(s.params[Sync].load()!=0)
                || !io.writeInt32(s.params[Bypass].load()!=0) || !io.writeInt32(int32(data.length))
                || io.writeRaw(data.bytes,data.length)!=data.length)return kResultFalse;
            return kResultOk;
        }
    }
    tresult PLUGIN_API setState(IBStream *stream) override {
        if(!stream)return kInvalidArgument;
        @autoreleasepool {
            IBStreamer io(stream,kLittleEndian);
            int32 code=0,sync=0,bypass=0,size=0;
            if(!io.readInt32(code) || code!=0x8080001 || !io.readInt32(sync) || !io.readInt32(bypass)
                || !io.readInt32(size) || size<=0 || size>100000)return kResultFalse;
            NSMutableData *data=[NSMutableData dataWithLength:size];
            if(io.readRaw(data.mutableBytes,size)!=size)return kResultFalse;
            Kit kit;
            NSDictionary *settings=[NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
            if(!kit.decode(settings) || (settings[@"power"] && !Kit::number(settings[@"power"],0,1)))return kResultFalse;
            session->power=!settings[@"power"] || [settings[@"power"] boolValue];
            session->play=false;
            session->setPattern(kit.pattern,kit.name);
            for(unsigned i=0;i<Knobs;i++)setParamNormalized(i,kit.params[i]);
            setParamNormalized(Sync,sync!=0);
            setParamNormalized(Bypass,bypass!=0);
            return kResultOk;
        }
    }
};
} // namespace
BEGIN_FACTORY_DEF("Jeonpago","","")
    DEF_CLASS2(INLINE_UID_FROM_FUID(idTR808),Steinberg::PClassInfo::kManyInstances,kVstAudioEffectClass,
               "TR-808",0,"Instrument|Drum","1.0.0",kVstVersionString,Instrument::create)
END_FACTORY
