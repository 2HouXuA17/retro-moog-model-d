// Single-component VST3. The GUI and host both control the same native voice.
#include "public.sdk/source/vst/vstsinglecomponenteffect.h"
#include "public.sdk/source/main/pluginfactory.h"
#include "pluginterfaces/base/ibstream.h"
#include "pluginterfaces/base/ustring.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstmidicontrollers.h"
#include "base/source/fstreamer.h"
#import "Panel.h"

extern CFBundleRef ghInst;
namespace {
using namespace Steinberg;
using namespace Steinberg::Vst;
using namespace modeld;
static const FUID idModelD(0xE0998E15,0x4CB745F9,0xAD61A47E,0x46F1BD72);
enum : ParamID {PedalID=p::Count,PressureID,AllOffID,BypassID,NumIDs};
double norm(ParamID k,double v){
    if(k>=p::Count)return v;
    const auto& meta=p::info[k];
    return std::clamp((v-meta.low)/(meta.high-meta.low),0.,1.);
}
float plain(ParamID k,ParamValue v){
    if(k>=p::Count)return float(v);
    auto &m=p::info[k];
    return safe(int(k),float(m.low+v*(m.high-m.low)));
}
class PanelView final:public EditorView {
    __strong JPModelDPanel *view=nil;
    std::shared_ptr<Session> audio;
public:
    PanelView(EditController* controller,std::shared_ptr<Session> session):EditorView(controller),audio(session){
        rect=ViewRect(0,0,1190,724);
    }
    ~PanelView() override {if(view)removed();}
    tresult PLUGIN_API isPlatformTypeSupported(FIDString platform) override {
        return platform&&std::strcmp(platform,kPlatformTypeNSView)==0?kResultTrue:kResultFalse;
    }
    tresult PLUGIN_API attached(void *parent,FIDString type) override{
        if(!parent||!ghInst||view||isPlatformTypeSupported(type)!=kResultTrue)return kResultFalse;
        @autoreleasepool{
            NSURL *page=CFBridgingRelease(CFBundleCopyResourceURL(ghInst,CFSTR("instrument"),CFSTR("html"),nullptr));
            if(!page)return kResultFalse;
            NSView *container=(__bridge NSView*)parent;
            view=[[JPModelDPanel alloc] initWithFrame:NSMakeRect(0,0,rect.getWidth(),rect.getHeight()) session:audio plugin:YES page:page];
            auto ctrl=getController();
            view.automate=^(int k,float v,int phase){
                if(phase==-1)ctrl->beginEdit(k);
                if(phase==1)ctrl->endEdit(k);
                if(phase==0){
                    const double value=norm(k,v);
                    ctrl->EditController::setParamNormalized(k,value);
                    ctrl->performEdit(k,value);
                }
            };
            [container addSubview:view];
            return EditorView::attached(parent,type);
        }
    }
    tresult PLUGIN_API removed() override{
        if(view){
            [view closePanel];[view removeFromSuperview];view=nil;
        }
        return EditorView::removed();
    }
    tresult PLUGIN_API onSize(ViewRect *r) override{
        if(!r)return kInvalidArgument;
        if(view)[view setFrameSize:NSMakeSize(r->getWidth(),r->getHeight())];
        return EditorView::onSize(r);
    }
    tresult PLUGIN_API canResize() override{return kResultTrue;}
    tresult PLUGIN_API checkSizeConstraint(ViewRect *r) override{
        if(!r)return kInvalidArgument;
        int w=std::clamp(r->getWidth(),840,2600);
        r->right=r->left+w;r->bottom=r->top+int(w*.5)+int(w>1370?155:129);
        return kResultTrue;
    }
};
struct Lane {
    IParamValueQueue *queue=nullptr;
    ParamID id=0;
    int count=0,next=0,position=-1,start=-1;
    double value=0,last=0;
    bool discrete=false;
    bool advance(){
        start=position;last=value;
        while(next<count){
            if(queue->getPoint(next++,position,value)==kResultOk&&std::isfinite(value)){
                value=std::clamp(value,0.,1.);return true;
            }
        }
        return false;
    }
};
class ModelD final:public SingleComponentEffect,public IMidiMapping {
    std::shared_ptr<Session> audio=std::make_shared<Session>();
    std::atomic<bool> bypassed{false};
    float bypass=1;
    std::atomic<bool> side{false};
    double extras[4]{};
    bool active=false;
    void hostChange(ParamID k,double val){
        auto& e=audio->synth;
        if(k<p::Count){
            float v=plain(k,val);
            e.send(Set,int(k),v);
            audio->mirror[k].store(v,std::memory_order_relaxed);
        }else {
            extras[k-p::Count]=val;
            switch(k){
                case PressureID:e.send(Pressure,0,float(val),3);break;
                case PedalID:e.send(Pedal,0,float(val),3);break;
                case AllOffID:e.send(ClearSource,0,0,3);break;
                case BypassID:bypassed=val>=.5;break;
            }
        }
    }
    void eventIn(const Vst::Event &e){
        if(e.busIndex!=0)return;
        switch(e.type){
            case Vst::Event::kNoteOnEvent:
                audio->synth.send(e.noteOn.velocity>0?NoteOn:NoteOff,e.noteOn.pitch,e.noteOn.velocity,3);break;
            case Vst::Event::kNoteOffEvent:audio->synth.send(NoteOff,e.noteOff.pitch,0,3);break;
            case Vst::Event::kPolyPressureEvent:audio->synth.send(Pressure,e.polyPressure.pitch,e.polyPressure.pressure,3);break;
        }
    }
    template<class T>
    void run(ProcessData &d,T** out,T** in,int ch,int inch){
        Lane lanes[NumIDs]{};
        int nLanes=0;
        auto* params=d.inputParameterChanges;
        if(params)for(int i=0;i<params->getParameterCount()&&nLanes<NumIDs;i++){
            auto q=params->getParameterData(i);
            if(!q||q->getParameterId()>=NumIDs||q->getPointCount()<=0)continue;
            auto& l=lanes[nLanes];l.id=q->getParameterId();l.queue=q;l.count=q->getPointCount();
            l.value=l.id<p::Count?norm(l.id,audio->synth.param[l.id]):extras[l.id-p::Count];
            l.discrete=l.id<p::Count?p::info[l.id].divisions>0:l.id!=PressureID;
            if(l.advance())++nLanes;
        }
        const bool useSide=in&&inch>0&&side.load(std::memory_order_relaxed);
        audio->inputConnected=useSide;
        audio->synth.external=useSide;
        const int ne=d.inputEvents?d.inputEvents->getEventCount():0;
        int eventIndex=0;
        Vst::Event event{};
        bool eventPending=false;
        bool anySound=false;
        for(int s=0;s<std::max(1,d.numSamples);s++){
            for(int i=0;i<nLanes;i++){
                Lane& l=lanes[i];if(!l.queue)continue;
                while(l.position<=s||!d.numSamples){
                    hostChange(l.id,l.value);
                    if(!l.advance()){l.queue=nullptr;break;}
                }
                if(l.queue&&!l.discrete&&l.position>l.start){
                    const double t=double(s-l.start)/(l.position-l.start);
                    hostChange(l.id,l.last+t*(l.value-l.last));
                }
            }
            while(eventIndex<ne||eventPending){
                if(!eventPending&&d.inputEvents->getEvent(eventIndex++,event)!=kResultOk)continue;
                if(d.numSamples&&event.sampleOffset>s){eventPending=true;break;}
                eventPending=false;eventIn(event);
            }
            if(!d.numSamples)break;
            float input=0;
            if(useSide){
                for(int j=0;j<inch;j++)if(in[j]&&!(d.inputs[0].silenceFlags&(uint64(1)<<j))){
                    float f=float(in[j][s]);
                    input+=(std::isfinite(f)?clamp(f,-8,8):0)/inch;
                }
            }
            const float line=audio->synth.tick(input);
            bypass+=audio->synth.fast*((bypassed?0.f:1.f)-bypass);
            float v=bypass<.00001f?0.f:bypass*line;
            anySound|=v!=0;
            audio->emit(v);
            if(out)for(int i=0;i<ch;i++)if(out[i])out[i][s]=T(v);
        }
        if(d.outputs&&d.numOutputs>0)d.outputs[0].silenceFlags=anySound?0:((uint64(1)<<ch)-1);
    }
public:
    static FUnknown *create(void*){return static_cast<IComponent*>(new ModelD);}
    tresult PLUGIN_API queryInterface(const TUID iid,void** obj) override{
        if(FUnknownPrivate::iidEqual(iid,IMidiMapping::iid)){
            *obj=static_cast<IMidiMapping*>(this);addRef();return kResultOk;
        }
        return SingleComponentEffect::queryInterface(iid,obj);
    }
    uint32 PLUGIN_API addRef() override{return SingleComponentEffect::addRef();}
    uint32 PLUGIN_API release() override{return SingleComponentEffect::release();}
    tresult PLUGIN_API initialize(FUnknown *host) override{
        auto r=SingleComponentEffect::initialize(host);if(r!=kResultOk)return r;
        addEventInput(STR16("Keyboard"),16);
        addAudioInput(STR16("External input"),SpeakerArr::kStereo,kAux,0);
        addAudioOutput(STR16("Main"),SpeakerArr::kStereo);
        for(int i=0;i<p::Count;i++){
            const auto &a=p::info[i];
            String128 title{};UString(title,128).fromAscii(a.title);
            auto *q=new RangeParameter(title,i,nullptr,a.low,a.high,a.initial,a.divisions);
            q->setPrecision(a.divisions?0:3);parameters.addParameter(q);
        }
        parameters.addParameter(STR16("Sustain Pedal"),nullptr,1,0,ParameterInfo::kCanAutomate,PedalID);
        parameters.addParameter(STR16("Aftertouch"),nullptr,0,0,ParameterInfo::kCanAutomate,PressureID);
        parameters.addParameter(STR16("All Notes Off"),nullptr,1,0,ParameterInfo::kIsHidden,AllOffID);
        parameters.addParameter(STR16("Bypass"),nullptr,1,0,ParameterInfo::kCanAutomate|ParameterInfo::kIsBypass,BypassID);
        return kResultOk;
    }
    tresult PLUGIN_API getMidiControllerAssignment(int32 bus,int16 ch,CtrlNumber cc,ParamID& tag) override{
        if(bus!=0||ch<0||ch>15)return kResultFalse;
        switch(cc){
            case kPitchBend:tag=p::bend;break;
            case kCtrlModWheel:tag=p::mod;break;
            case kAfterTouch:tag=PressureID;break;
            case kCtrlSustainOnOff:tag=PedalID;break;
            case kCtrlAllNotesOff:case kCtrlAllSoundsOff:tag=AllOffID;break;
            case 5:tag=p::glide;break;
            case 7:tag=p::volume;break;
            case 65:tag=p::glideOn;break;
            case 71:tag=p::emphasis;break;
            case 72:tag=p::aDecay;break;
            case 73:tag=p::aAttack;break;
            case 74:tag=p::cutoff;break;
            case 75:tag=p::fDecay;break;
            case 76:tag=p::lfoRate;break;
            case 77:tag=p::contour;break;
            case 79:tag=p::aSustain;break;
            default:return kResultFalse;
        }
        return kResultOk;
    }
    tresult PLUGIN_API setParamNormalized(ParamID tag,ParamValue val) override{
        if(tag>=NumIDs||!std::isfinite(val))return kResultFalse;
        if(tag<p::Count)audio->enqueue({Set,int(tag),plain(tag,val),3});
        if(tag==BypassID)bypassed=val>=.5;
        return SingleComponentEffect::setParamNormalized(tag,val);
    }
    ParamValue PLUGIN_API getParamNormalized(ParamID tag) override{
        if(tag<p::Count)return norm(tag,audio->mirror[tag].load());
        if(tag==BypassID)return bypassed?1.:0.;
        return SingleComponentEffect::getParamNormalized(tag);
    }
    IPlugView* PLUGIN_API createView(FIDString which) override{
        if(which&&strcmp(which,ViewType::kEditor)==0)return new PanelView(this,audio);
        return nullptr;
    }
    tresult PLUGIN_API setupProcessing(ProcessSetup& setup) override{
        if(!std::isfinite(setup.sampleRate)||setup.sampleRate<=0)return kResultFalse;
        auto r=SingleComponentEffect::setupProcessing(setup);
        if(r==kResultOk)audio->prepare(setup.sampleRate);
        return r;
    }
    tresult PLUGIN_API canProcessSampleSize(int32 bits) override{
        return (bits==kSample32||bits==kSample64)?kResultTrue:kResultFalse;
    }
    tresult PLUGIN_API setBusArrangements(SpeakerArrangement *ins,int32 ni,SpeakerArrangement *outs,int32 no) override{
        auto supported=[](SpeakerArrangement x){return x==SpeakerArr::kMono||x==SpeakerArr::kStereo;};
        if(no!=1||!outs||!supported(outs[0])||ni>1||ni<0)return kResultFalse;
        if(ni&&(!ins||!supported(ins[0])))return kResultFalse;
        return SingleComponentEffect::setBusArrangements(ins,ni,outs,no);
    }
    tresult PLUGIN_API activateBus(MediaType type,BusDirection dir,int32 idx,TBool enable) override{
        auto r=SingleComponentEffect::activateBus(type,dir,idx,enable);
        if(r==kResultOk&&dir==kInput&&type==kAudio&&idx==0)side=!!enable;
        return r;
    }
    tresult PLUGIN_API setActive(TBool on) override {
        if(active&&!on)audio->synth.send(Panic);
        active=!!on;
        if(on){audio->restore();bypass=bypassed?0:1;}
        return kResultOk;
    }
    tresult PLUGIN_API setProcessing(TBool state) override{
        if(!state){audio->synth.send(ClearSource,0,0,3);audio->synth.send(Pressure,0,0,3);}
        return kResultOk;
    }
    uint32 PLUGIN_API getTailSamples() override{return uint32(std::max(44100.,audio->sampleRate.load())*85.);}
    uint32 PLUGIN_API getLatencySamples() override{
        return audio->synth.oversampling==4?18:audio->synth.oversampling==2?15:0;
    }
    tresult PLUGIN_API process(ProcessData& d) override{
        if(d.numSamples<0||d.numOutputs>1||d.numInputs>1)return kInvalidArgument;
        audio->begin();
        auto o=d.outputs&&d.numOutputs?&d.outputs[0]:nullptr;
        auto i=d.inputs&&d.numInputs?&d.inputs[0]:nullptr;
        int ch=o?std::clamp(o->numChannels,0,2):0,inch=i?std::clamp(i->numChannels,0,2):0;
        if(d.symbolicSampleSize==kSample32)run(d,o?o->channelBuffers32:nullptr,i?i->channelBuffers32:nullptr,ch,inch);
        else if(d.symbolicSampleSize==kSample64)run(d,o?o->channelBuffers64:nullptr,i?i->channelBuffers64:nullptr,ch,inch);
        else return kResultFalse;
        return kResultOk;
    }
    tresult PLUGIN_API getState(IBStream *s) override{
        if(!s)return kInvalidArgument;
        IBStreamer f(s,kLittleEndian);
        if(!f.writeInt32(0x4d444401)||!f.writeInt32(p::Count))return kResultFalse;
        for(int i=0;i<p::Count;i++)if(!f.writeFloat(audio->mirror[i].load()))return kResultFalse;
        if(!f.writeInt32(bypassed?1:0)||!f.writeInt32(audio->program.load()))return kResultFalse;
        return kResultOk;
    }
    tresult PLUGIN_API setState(IBStream *s) override{
        if(!s)return kInvalidArgument;
        IBStreamer f(s,kLittleEndian);int32 code=0,num=0,skip=0,program=0;
        if(!f.readInt32(code)||code!=0x4d444401||!f.readInt32(num)||num<=0||num>p::Count)return kResultFalse;
        float values[p::Count]{};
        for(int i=0;i<num;i++)if(!f.readFloat(values[i])||!std::isfinite(values[i]))return kResultFalse;
        if(!f.readInt32(skip)||!f.readInt32(program))return kResultFalse;
        for(int i=0;i<num;i++){
            float v=safe(i,values[i]);audio->mirror[i]=v;
            EditController::setParamNormalized(i,norm(i,v));
        }
        bypassed=skip!=0;audio->program=program;
        EditController::setParamNormalized(BypassID,bypassed?1:0);
        audio->enqueue({99,0,0,0});
        return kResultOk;
    }
};
} // namespace

BEGIN_FACTORY_DEF("Jeonpago","","")
    DEF_CLASS2(INLINE_UID_FROM_FUID(idModelD),Steinberg::PClassInfo::kManyInstances,kVstAudioEffectClass,
               "Model D",0,"Instrument|Synth","1.0.0",kVstVersionString,ModelD::create)
END_FACTORY
