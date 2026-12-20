// Smoke test for the packaged, dynamically loaded plugin. No soundcard required.
#include "public.sdk/source/vst/hosting/hostclasses.h"
#include "public.sdk/source/vst/hosting/parameterchanges.h"
#include "public.sdk/source/vst/hosting/eventlist.h"
#include "public.sdk/source/common/memorystream.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/gui/iplugview.h"
#include "../dsp/params.h"
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#include <cmath>
#include <cstdio>
#include <cstdlib>
using namespace Steinberg;
using namespace Steinberg::Vst;
using namespace modeld;
#define REQUIRE(expr) do {if(!(expr)){fprintf(stderr,"FAILED line %d: %s\n",__LINE__,#expr);exit(1);}}while(0)
static double energy(float *s,int a,int b){
    double m=0;for(int i=a;i<b;i++)m+=s[i]*s[i];return std::sqrt(m/(b-a));
}
static void spin(double seconds){
    auto until=[NSDate dateWithTimeIntervalSinceNow:seconds];
    while(until.timeIntervalSinceNow>0)[[NSRunLoop mainRunLoop] runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:.02]];
}
int main(int argc,char** argv){
    @autoreleasepool{
        const bool gui=argc>1;
        if(gui){[NSApplication sharedApplication];[NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];[NSApp finishLaunching];}
        NSURL *path=[NSURL fileURLWithPath:@"dist/Model D.vst3" isDirectory:YES];
        CFBundleRef bundle=CFBundleCreate(kCFAllocatorDefault,(__bridge CFURLRef)path);
        REQUIRE(bundle&&CFBundleLoadExecutable(bundle));
        auto entry=(bool(*)(CFBundleRef))CFBundleGetFunctionPointerForName(bundle,CFSTR("bundleEntry"));
        auto factory=(IPluginFactory*(*)())CFBundleGetFunctionPointerForName(bundle,CFSTR("GetPluginFactory"));
        auto leave=(bool(*)())CFBundleGetFunctionPointerForName(bundle,CFSTR("bundleExit"));
        REQUIRE(entry&&factory&&leave&&entry(bundle));
        auto api=factory();
        REQUIRE(api&&api->countClasses()==1);
        PClassInfo info{};REQUIRE(api->getClassInfo(0,&info)==kResultOk);
        IComponent *unit=nullptr;
        REQUIRE(api->createInstance(info.cid,IComponent::iid,(void**)&unit)==kResultOk);
        HostApplication host;
        REQUIRE(unit->initialize(&host)==kResultOk);
        IAudioProcessor *proc=nullptr;IEditController *ui=nullptr;
        REQUIRE(unit->queryInterface(IAudioProcessor::iid,(void**)&proc)==kResultOk);
        REQUIRE(unit->queryInterface(IEditController::iid,(void**)&ui)==kResultOk);
        REQUIRE(ui->getParameterCount()==p::Count+4);
        printf("Loaded %s, %d parameters\n",info.name,ui->getParameterCount());
        ProcessSetup setup={kRealtime,kSample32,512,48000};
        REQUIRE(proc->setupProcessing(setup)==kResultOk);
        unit->activateBus(kAudio,kOutput,0,true);unit->activateBus(kEvent,kInput,0,true);
        REQUIRE(unit->setActive(true)==kResultOk);
        REQUIRE(proc->setProcessing(true)==kResultOk);
        ProcessData data;data.numSamples=512;data.numOutputs=1;data.symbolicSampleSize=kSample32;
        AudioBusBuffers output;float l[512]{},r[512]{};float *buf[]={l,r};
        output.numChannels=2;output.channelBuffers32=buf;data.outputs=&output;
        EventList notes;
        Vst::Event n{};n.busIndex=0;n.type=Vst::Event::kNoteOnEvent;n.sampleOffset=137;
        n.noteOn={};n.noteOn.pitch=60;n.noteOn.noteId=13;n.noteOn.velocity=.82f;notes.addEvent(n);
        data.inputEvents=&notes;
        auto block=[&]{
            REQUIRE(proc->process(data)==kResultOk);
            for(int k=0;k<512;k++)REQUIRE(std::isfinite(l[k])&&l[k]==r[k]&&std::abs(l[k])<=1);
        };
        block();
        REQUIRE(energy(l,0,137)<1e-9);
        REQUIRE(energy(l,240,512)>.01);
        printf("Sample-offset note-on RMS %.6f. Latency %d samples\n",energy(l,240,512),proc->getLatencySamples());
        notes.clear();
        ParameterChanges changes(2);int32 idx=0;
        IParamValueQueue *lane=changes.addParameterData(p::cutoff,idx);
        lane->addPoint(0,.2,idx);lane->addPoint(255,.5,idx);lane->addPoint(511,.947,idx);
        data.inputParameterChanges=&changes;
        block();data.inputParameterChanges=nullptr;
        REQUIRE(std::abs(ui->getParamNormalized(p::cutoff)-.947)<.0001);
        MemoryStream state;REQUIRE(unit->getState(&state)==kResultOk);
        REQUIRE(ui->setParamNormalized(p::cutoff,.1)==kResultOk);
        block();REQUIRE(std::abs(ui->getParamNormalized(p::cutoff)-.1)<.0001);
        state.seek(0,IBStream::kIBSeekSet,nullptr);REQUIRE(unit->setState(&state)==kResultOk);
        block();REQUIRE(std::abs(ui->getParamNormalized(p::cutoff)-.947)<.0001);
        printf("Automation and project state OK, %lld bytes\n",(long long)state.getSize());
        n.type=Vst::Event::kNoteOffEvent;n.noteOff.pitch=60;n.noteOff.noteId=13;notes.addEvent(n);
        block();notes.clear();for(int i=0;i<160;i++)block();
        REQUIRE(energy(l,0,512)<1e-5);
        ui->setParamNormalized(p::osc1,0);ui->setParamNormalized(p::osc2,0);ui->setParamNormalized(p::osc3,0);
        ui->setParamNormalized(p::extOn,1);ui->setParamNormalized(p::external,.8);
        AudioBusBuffers input;float x[512]{};
        float* ins[]={x,x};input.numChannels=2;input.channelBuffers32=ins;
        unit->activateBus(kAudio,kInput,0,true);data.numInputs=1;data.inputs=&input;
        n.type=Vst::Event::kNoteOnEvent;n.noteOn.pitch=57;n.noteOn.noteId=14;n.noteOn.velocity=1;notes.addEvent(n);
        block();notes.clear();for(int i=0;i<50;i++)block();
        REQUIRE(energy(l,0,512)<.00012);
        for(int k=0;k<512;k++)x[k]=float(.2*sin(2*3.141592654*k/64.));
        for(int i=0;i<8;i++)block();
        REQUIRE(energy(l,0,512)>.001);
        printf("External input RMS %.6f\n",energy(l,0,512));
        unit->activateBus(kAudio,kInput,0,false);data.numInputs=0;data.inputs=nullptr;
        if(gui){
            auto editor=ui->createView(ViewType::kEditor);
            REQUIRE(editor!=nullptr);
            ViewRect rect;REQUIRE(editor->getSize(&rect)==kResultOk);
            NSWindow *window=[[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,rect.getWidth(),rect.getHeight()) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
            window.releasedWhenClosed=NO;
            [window orderBack:nil];
            REQUIRE(editor->attached((__bridge void*)window.contentView,kPlatformTypeNSView)==kResultOk);
            NSView *panel=window.contentView.subviews.firstObject;
            WKWebView *web=(WKWebView*)panel.subviews.firstObject;
            REQUIRE([web isKindOfClass:WKWebView.class]);
            for(int i=0;i<80;i++){spin(.02);block();}
            __block bool ok=false;
            [web evaluateJavaScript:@"[document.querySelectorAll('[data-note]').length,document.querySelector('[data-param=cutoff]').getAttribute('aria-valuenow'),document.querySelector('[data-param=osc1]').getAttribute('aria-checked'),window.modelDPlugin]" completionHandler:^(id result,NSError *e){
                printf("Editor %s\n",[[result description] UTF8String]);
                ok=!e&&[result[0] intValue]==44&&fabs([result[1] floatValue]-4.47)<.001&&[result[2] isEqualToString:@"false"]&&[result[3] boolValue];
            }];
            spin(.4);REQUIRE(ok);
            [web evaluateJavaScript:@"document.querySelector('[data-param=osc1]').click()" completionHandler:nil];
            spin(.18);block();
            REQUIRE(ui->getParamNormalized(p::osc1)==1.);
            __block bool png=false;
            [web takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *img,NSError *e){
                auto rep=[NSBitmapImageRep imageRepWithData:img.TIFFRepresentation];
                png=[[rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:@".build/host.png" atomically:YES];
            }];
            spin(.68);REQUIRE(png);
            rect.right=1430;editor->checkSizeConstraint(&rect);editor->onSize(&rect);
            REQUIRE(panel.frame.size.width==1430);
            editor->removed();editor->release();[window close];
            printf("Editor attach, audio ↔ view sync and resize OK\n");
        }
        proc->setProcessing(false);unit->setActive(false);
        ui->release();proc->release();unit->terminate();unit->release();api->release();
        REQUIRE(leave());
        CFRelease(bundle);printf("PASS\n");
    }
}
