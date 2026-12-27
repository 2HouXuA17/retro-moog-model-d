// Load the packaged VST, exercise its actual host interfaces. No soundcard.
#include "public.sdk/source/vst/hosting/hostclasses.h"
#include "public.sdk/source/vst/hosting/parameterchanges.h"
#include "public.sdk/source/vst/hosting/eventlist.h"
#include "public.sdk/source/common/memorystream.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "pluginterfaces/gui/iplugview.h"
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#include <cmath>
#include <cstdio>
#include <cstdlib>

using namespace Steinberg;
using namespace Steinberg::Vst;
#define REQUIRE(expr) do {if(!(expr)){fprintf(stderr,"FAILED line %d: %s\n",__LINE__,#expr);exit(1);}}while(0)

static double rms(float *buffer,int a,int b){
    double sum=0;
    for(int i=a;i<b;i++)sum+=buffer[i]*buffer[i];
    return std::sqrt(sum/(b-a));
}
static void spin(double sec){
    auto end=[NSDate dateWithTimeIntervalSinceNow:sec];
    while(end.timeIntervalSinceNow>0)
        [[NSRunLoop mainRunLoop] runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:.02]];
}

int main(int argc,char** argv){
 @autoreleasepool{
    const bool gui=argc==2 && strcmp(argv[1],"--editor")==0;
    if(gui){
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
        [NSApp finishLaunching];
    }
    NSURL *path=[NSURL fileURLWithPath:@"dist/TR-808.vst3" isDirectory:YES];
    CFBundleRef bundle=CFBundleCreate(kCFAllocatorDefault,(__bridge CFURLRef)path);
    REQUIRE(bundle && CFBundleLoadExecutable(bundle));
    auto entry=(bool(*)(CFBundleRef))CFBundleGetFunctionPointerForName(bundle,CFSTR("bundleEntry"));
    auto factory=(IPluginFactory*(*)())CFBundleGetFunctionPointerForName(bundle,CFSTR("GetPluginFactory"));
    auto leave=(bool(*)())CFBundleGetFunctionPointerForName(bundle,CFSTR("bundleExit"));
    REQUIRE(entry && factory && leave && entry(bundle));
    auto api=factory();
    REQUIRE(api && api->countClasses()==1);
    PClassInfo info{};
    REQUIRE(api->getClassInfo(0,&info)==kResultOk);
    IComponent *unit=nullptr;
    REQUIRE(api->createInstance(info.cid,IComponent::iid,(void**)&unit)==kResultOk);
    HostApplication host;
    REQUIRE(unit->initialize(&host)==kResultOk);
    IAudioProcessor *proc=nullptr;
    IEditController *ui=nullptr;
    REQUIRE(unit->queryInterface(IAudioProcessor::iid,(void**)&proc)==kResultOk);
    REQUIRE(unit->queryInterface(IEditController::iid,(void**)&ui)==kResultOk);
    REQUIRE(ui->getParameterCount()==25);
    ProcessSetup setup={kRealtime,kSample32,512,48000};
    REQUIRE(proc->setupProcessing(setup)==kResultOk);
    unit->activateBus(kAudio,kOutput,0,true);
    unit->activateBus(kEvent,kInput,0,true);
    REQUIRE(unit->setActive(true)==kResultOk);
    REQUIRE(proc->setProcessing(true)==kResultOk);
    ProcessData data;
    data.numSamples=512;
    data.numOutputs=1;
    data.symbolicSampleSize=kSample32;
    AudioBusBuffers output;
    float l[512]{},r[512]{};
    float *buf[]={l,r};
    output.numChannels=2;
    output.channelBuffers32=buf;
    data.outputs=&output;
    EventList notes;
    data.inputEvents=&notes;
    ProcessContext context{};
    context.sampleRate=48000;
    context.tempo=120;
    context.state=ProcessContext::kTempoValid|ProcessContext::kProjectTimeMusicValid|ProcessContext::kPlaying;
    data.processContext=&context;
    auto block=[&](int sample=0){
        context.projectTimeSamples=sample;
        context.projectTimeMusic=double(sample)/24000.;
        REQUIRE(proc->process(data)==kResultOk);
        for(int k=0;k<512;k++) REQUIRE(std::isfinite(l[k]) && l[k]==r[k] && std::abs(l[k])<=1);
        notes.clear();
    };
    auto reset=[&]{
        REQUIRE(proc->setProcessing(false)==kResultOk);
        REQUIRE(proc->setProcessing(true)==kResultOk);
    };
    block();
    REQUIRE(rms(l,0,512)==0);
    Vst::Event n{};
    n.busIndex=0;
    n.type=Vst::Event::kNoteOnEvent;
    n.sampleOffset=137;
    n.noteOn.noteId=13;
    n.noteOn.velocity=.82f;
    for(int pitch:{36,38,41,45,50,37,39,56,49,46,42,64,63,62,75,70,35,40,43,47,48,44,51}){
        reset();
        n.noteOn.pitch=pitch;
        notes.addEvent(n);
        block();
        REQUIRE(rms(l,0,137)==0 && rms(l,137,512)>.0001);
    }
    printf("%s MIDI: 16 voices and 7 aliases at sample offset 137 passed\n",info.name);

    ParameterChanges changes(1);
    int32 idx=0;
    auto *lane=changes.addParameterData(12,idx);
    lane->addPoint(0,.2,idx);lane->addPoint(255,.5,idx);lane->addPoint(511,.947,idx);
    data.inputParameterChanges=&changes;
    block();
    data.inputParameterChanges=nullptr;
    REQUIRE(std::abs(ui->getParamNormalized(12)-.947)<.0001);
    ui->setParamNormalized(23,1);
    MemoryStream state;
    REQUIRE(unit->getState(&state)==kResultOk);
    REQUIRE(ui->setParamNormalized(12,.1)==kResultOk);
    REQUIRE(ui->setParamNormalized(23,0)==kResultOk);
    block();
    REQUIRE(std::abs(ui->getParamNormalized(12)-.1)<.0001);
    state.seek(0,IBStream::kIBSeekSet,nullptr);
    REQUIRE(unit->setState(&state)==kResultOk);
    REQUIRE(std::abs(ui->getParamNormalized(12)-.947)<.0001 && ui->getParamNormalized(23)==1);
    MemoryStream truncated(state.getData(),state.getSize()-1);
    REQUIRE(unit->setState(&truncated)!=kResultOk);
    REQUIRE(std::abs(ui->getParamNormalized(12)-.947)<.0001);
    printf("Host automation, preset restore and malformed state rejection passed\n");

    // Replace factory sequence with two distinct banks. Step 2 of A should
    // arrive 9000 samples after project zero with 75%% swing at 120 BPM.
    NSMutableDictionary *kit=[NSJSONSerialization JSONObjectWithData:
        [NSData dataWithBytes:state.getData()+16 length:state.getSize()-16]
        options:NSJSONReadingMutableContainers error:nil];
    REQUIRE(kit);
    kit[@"name"]=@"测试节奏";
    kit[@"mode"]=@2;
    kit[@"swing"]=@75;
    kit[@"patterns"]=@[@[@2,@0,@0,@0,@0,@0,@0,@0,@0,@0,@0,@2],@[@1,@0,@0,@0,@0,@0,@0,@0,@0,@0,@0,@0]];
    auto load=[&]{
        NSData *data=[NSJSONSerialization dataWithJSONObject:kit options:0 error:nil];
        NSMutableData *chunk=[NSMutableData dataWithBytes:state.getData() length:12];
        int32 size=int32(data.length);
        [chunk appendBytes:&size length:4];
        [chunk appendData:data];
        MemoryStream stream(chunk.mutableBytes,chunk.length);
        REQUIRE(unit->setState(&stream)==kResultOk);
        reset();
    };
    load();
    block();
    REQUIRE(rms(l,0,512)==0);
    for(int sample=512;sample<8704;sample+=512){
        block(sample);
        REQUIRE(rms(l,0,512)==0);
    }
    block(8704);
    REQUIRE(rms(l,0,296)==0 && rms(l,296,512)>.01);
    reset();
    block(96000-101);
    REQUIRE(rms(l,0,101)==0 && rms(l,101,512)>.01);
    reset();
    block(-96000-101);
    REQUIRE(rms(l,0,101)==0 && rms(l,101,512)>.01);
    kit[@"mute"]=@1;
    load();
    block(96000);
    REQUIRE(rms(l,0,512)==0);
    kit[@"mute"]=@0;
    load();
    context.state &= ~ProcessContext::kPlaying;
    block(96000);
    REQUIRE(rms(l,0,512)==0);
    printf("Transport, host tempo, swing, A/B, project seeks, preroll and mute passed\n");
    if(gui){
        auto editor=ui->createView(ViewType::kEditor);
        REQUIRE(editor!=nullptr);
        ViewRect rect;
        REQUIRE(editor->getSize(&rect)==kResultOk);
        NSWindow *window=[[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,rect.getWidth(),rect.getHeight())
            styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
        window.releasedWhenClosed=NO;
        [window orderBack:nil];
        REQUIRE(editor->attached((__bridge void*)window.contentView,kPlatformTypeNSView)==kResultOk);
        NSView *panel=window.contentView.subviews.firstObject;
        WKWebView *web=(WKWebView*)panel.subviews.firstObject;
        REQUIRE([web isKindOfClass:WKWebView.class]);
        for(int i=0;i<100;i++){spin(.02);block();}
        __block bool ok=false;
        [web evaluateJavaScript:@"[window.TR808Plugin, typeof window.fromHost,document.body.innerText.includes('测试节奏')]"
                completionHandler:^(id result,NSError *e){
            printf("Editor %s\n",[[result description] UTF8String]);
            ok=!e && [result[0] boolValue] && [result[1] isEqualToString:@"function"] && [result[2] boolValue];
        }];
        spin(.3);
        REQUIRE(ok);
        [web evaluateJavaScript:@"window.webkit.messageHandlers.drums.postMessage({type:'hit',voice:0,velocity:1})" completionHandler:nil];
        spin(.15);
        block();
        REQUIRE(rms(l,0,512)>.01);
        // Switching via the panel must update both the host parameter and
        // the editor lockout, even when the transport itself is stationary.
        for(bool sync:{false,true}){
            [web evaluateJavaScript:@"document.querySelector('[aria-label=\"同步宿主\"]').click()" completionHandler:nil];
            spin(.2);
            block();
            REQUIRE((ui->getParamNormalized(23)>.5)==sync);
            __block int disabled=-1;
            [web evaluateJavaScript:@"document.querySelector('[data-param=\"23\"]').disabled"
              completionHandler:^(id value,NSError *err){if(!err)disabled=[value boolValue];}];
            spin(.2);
            REQUIRE(disabled==int(sync));
        }
        __block bool png=false;
        [web takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *img,NSError *e){
            auto rep=[NSBitmapImageRep imageRepWithData:img.TIFFRepresentation];
            png=[[rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:@".build/808/native/editor.png" atomically:YES];
        }];
        spin(.8);
        REQUIRE(png);
        rect.right=1430;
        editor->checkSizeConstraint(&rect);
        editor->onSize(&rect);
        REQUIRE(panel.frame.size.width==1430);
        editor->removed();
        editor->release();
        [window close];
        printf("Editor attach, audio ↔ view sync and resize passed\n");
    }
    proc->setProcessing(false);
    unit->setActive(false);
    ui->release();
    proc->release();
    unit->terminate();
    unit->release();
    api->release();
    REQUIRE(leave());
    CFRelease(bundle);
 }
}
