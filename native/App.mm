#import <AVFoundation/AVFoundation.h>
#import <CoreMIDI/CoreMIDI.h>
#import "Panel.h"
#include "Recorder.hpp"
#include <thread>

using namespace modeld;
static NSURL *checkDir;
static void checkLog(NSString *line){
    if(!checkDir)return;
    NSURL *file=[checkDir URLByAppendingPathComponent:@"result.txt"];
    FILE *f=fopen(file.fileSystemRepresentation,"a");
    if(f){fprintf(f,"%s\n",line.UTF8String);fclose(f);}
}
static void midiRead(const MIDIPacketList *packets,Session* session){
    const MIDIPacket *p=&packets->packet[0];
    int status=0,count=0,a=0;
    for(UInt32 i=0;i<packets->numPackets;i++,p=MIDIPacketNext(p)){
        for(int j=0;j<p->length;j++){
            int b=p->data[j];
            if(b>=248)continue;
            if(b&128){status=(b<240?b:0);count=0;continue;}
            if(!status)continue;
            if((status&224)==192)session->midi(status,b,0);
            else if(count==0){a=b;count=1;}
            else{session->midi(status,a,b);count=0;}
        }
    }
}

@interface JPModelDApp : NSObject<NSApplicationDelegate,NSWindowDelegate>
@end
@implementation JPModelDApp {
    NSWindow *_window;
    JPModelDPanel *_panel;
    AVAudioEngine *_engine,*_inEngine;
    std::shared_ptr<Standalone> _io;
    MIDIClientRef _client;
    MIDIPortRef _port;
    NSString *_device;
    NSMutableSet<NSNumber *> *_links;
    NSTimer *_writeTimer;
    Recorder _wave;
    NSURL *_lastTake;
    BOOL _restarting;
    BOOL _ending;
    BOOL _requestInput;
    NSString *_startupProblem;
}
- (void)error:(NSString *)e {
    checkLog([@"ERROR " stringByAppendingString:e]);
    if(_panel.ready)[_panel send:@{@"error":e}];
    else _startupProblem=e;
}
- (void)startOutput {
    if(_engine){
        [[NSNotificationCenter defaultCenter] removeObserver:self name:AVAudioEngineConfigurationChangeNotification object:_engine];
        [_engine stop];_engine=nil;
    }
    @try{
        _engine=[AVAudioEngine new];
        const double fs=[_engine.outputNode inputFormatForBus:0].sampleRate;
        if(fs<8000){[self error:@"未检测到输出设备，请检查系统声音设置"];return;}
        _io->prepare(fs);
        auto io=_io;
        const bool silent=checkDir!=nil;
        AVAudioFormat *format=[[AVAudioFormat alloc] initStandardFormatWithSampleRate:fs channels:2];
        AVAudioSourceNode *synth=[[AVAudioSourceNode alloc] initWithFormat:format renderBlock:^OSStatus(BOOL *isSilence,const AudioTimeStamp *time,AVAudioFrameCount count,AudioBufferList *list){
            float *l=(float*)list->mBuffers[0].mData;
            float *r=list->mNumberBuffers>1?(float*)list->mBuffers[1].mData:nullptr;
            io->render(l,r,int(count));
            if(silent){memset(l,0,count*sizeof(float));if(r)memset(r,0,count*sizeof(float));}
            *isSilence=silent;
            return noErr;
        }];
        [_engine attachNode:synth];
        [_engine connect:synth to:_engine.mainMixerNode format:format];
        [_engine prepare];NSError *err=nil;
        if(![_engine startAndReturnError:&err]){
            [self error:[@"音频启动失败 · " stringByAppendingString:err.localizedDescription]];
            return;
        }
        checkLog([NSString stringWithFormat:@"Core Audio %.0f Hz",fs]);
        [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(config:) name:AVAudioEngineConfigurationChangeNotification object:_engine];
    }@catch(NSException *e){[self error:e.reason?:@"音频设备初始化失败"];}
}
- (void)config:(NSNotification *)n {
    dispatch_async(dispatch_get_main_queue(),^{
        if(self->_restarting||self->_ending||n.object!=self->_engine)return;
        self->_restarting=YES;
        if(self->_wave.active())[self finishTake];
        BOOL input=self->_io->inputConnected;
        [self stopInput];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,250*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
            self->_restarting=NO;
            if(self->_ending)return;
            [self startOutput];
            if(input)[self startInput];
        });
    });
}
- (void)stopInput {
    _requestInput=NO;_io->inputConnected=false;
    if(_inEngine){[_inEngine stop];_inEngine=nil;}
    [_panel send:@{@"input":@NO}];
}
- (void)startInput {
    if(_inEngine||_requestInput)return;
    _requestInput=YES;
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted){
        dispatch_async(dispatch_get_main_queue(),^{
            if(!self->_requestInput||self->_ending)return;
            self->_requestInput=NO;
            if(!granted){[self error:@"麦克风权限已关闭，可在系统隐私设置中允许音频输入"];return;}
            @try{
                AVAudioEngine *input=[AVAudioEngine new];
                AVAudioInputNode *source=input.inputNode;
                AVAudioFormat *fmt=[source outputFormatForBus:0];
                if(fmt.sampleRate<8000||!fmt.channelCount||fmt.commonFormat!=AVAudioPCMFormatFloat32){
                    [self error:@"当前设备没有可用的音频输入"];return;
                }
                auto io=self->_io;
                const double ratio=fmt.sampleRate/io->sampleRate.load();
                __block double phase=0;
                __block float last=0;
                AVAudioSinkNode *sink=[[AVAudioSinkNode alloc] initWithReceiverBlock:^OSStatus(const AudioTimeStamp* ts,AVAudioFrameCount samples,const AudioBufferList *buffers) {
                    const float *data=(float*)buffers->mBuffers[0].mData;
                    const int stride=int(buffers->mBuffers[0].mNumberChannels);
                    if(!data||stride<=0)return noErr;
                    for(unsigned i=0;i<samples;i++){
                        const float v=data[i*stride];
                        while(phase<1.){
                            io->externalInput.push(lerp(last,v,float(phase)));
                            phase+=ratio;
                        }
                        last=v;phase-=1.;
                    }
                    return noErr;
                }];
                [input attachNode:sink];[input connect:source to:sink format:fmt];
                NSError *err=nil;io->externalInput.discard();
                if(![input startAndReturnError:&err]){[self error:err.localizedDescription];return;}
                self->_inEngine=input;io->inputConnected=true;
                [self->_panel send:@{@"input":@YES}];
            }@catch(NSException *e){[self error:e.reason?:@"外部音频输入不可用"];}
        });
    }];
}
- (void)refreshMidi {
    if(!_port||_ending)return;
    NSMutableArray *sources=[NSMutableArray array];
    NSMutableSet *next=[NSMutableSet set];
    for(ItemCount i=0;i<MIDIGetNumberOfSources();i++){
        MIDIEndpointRef ep=MIDIGetSource(i);if(!ep)continue;
        SInt32 uid=0;
        MIDIObjectGetIntegerProperty(ep,kMIDIPropertyUniqueID,&uid);
        NSString *key=[NSString stringWithFormat:@"%d",uid?uid:int(ep)];
        CFStringRef display=nullptr;
        MIDIObjectGetStringProperty(ep,kMIDIPropertyDisplayName,&display);
        NSString *name=CFBridgingRelease(display)?:@"MIDI";
        [sources addObject:@{@"id":key,@"name":name}];
        if([_device isEqualToString:@"*"]||[_device isEqualToString:key]){
            if([_links containsObject:@(ep)]||MIDIPortConnectSource(_port,ep,NULL)==noErr)[next addObject:@(ep)];
        }
    }
    for(NSNumber *old in _links)if(![next containsObject:old]){
        MIDIPortDisconnectSource(_port,old.unsignedIntValue);
        _io->enqueue({ClearSource,0,0,1});
    }
    _links=next;
    [_panel send:@{@"ports":sources}];
}
- (void)startMidi {
    _device=@"*";_links=[NSMutableSet set];
    __weak JPModelDApp *w=self;
    OSStatus st=MIDIClientCreateWithBlock(CFSTR("Model D"),&_client,^(const MIDINotification *message){
        if(message->messageID==kMIDIMsgSetupChanged||message->messageID==kMIDIMsgObjectAdded||message->messageID==kMIDIMsgObjectRemoved)
            dispatch_async(dispatch_get_main_queue(),^{[w refreshMidi];});
    });
    if(st!=noErr){[self error:@"Core MIDI 暂时不可用"];return;}
    auto io=_io;
    #pragma clang diagnostic push
    #pragma clang diagnostic ignored "-Wdeprecated-declarations"
    st=MIDIInputPortCreateWithBlock(_client,CFSTR("Model D In"),&_port,^(const MIDIPacketList *p,void*){midiRead(p,io.get());});
    #pragma clang diagnostic pop
    if(st!=noErr){[self error:@"MIDI 输入端口不可用"];return;}
    [self refreshMidi];
}

- (void)startTake {
    if(_wave.active())return;
    if(!_engine.isRunning){[self error:@"无可用的输出设备，录音未启动"];[_panel send:@{@"recordEnded":@YES}];return;}
    NSFileManager *fm=NSFileManager.defaultManager;
    NSURL *music=[[fm URLsForDirectory:NSMusicDirectory inDomains:NSUserDomainMask] firstObject];
    NSURL *folder=checkDir?:[music URLByAppendingPathComponent:@"Model D Recordings" isDirectory:YES];
    NSError *error=nil;
    [fm createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:nil error:&error];
    NSDateFormatter *formatter=[NSDateFormatter new];
    formatter.locale=[NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
    formatter.dateFormat=@"yyyy-MM-dd HH.mm.ss.SSS";
    NSURL *dest=[folder URLByAppendingPathComponent:[NSString stringWithFormat:@"Model D %@.wav",[formatter stringFromDate:[NSDate date]]]];
    if(error||!_wave.open(dest.fileSystemRepresentation,_io->sampleRate)){
        [self error:@"无法创建 WAV 文件，请检查音乐目录的写入权限和磁盘空间"];
        [_panel send:@{@"recordEnded":@YES}];return;
    }
    _lastTake=dest;
    _io->capture.discard();_io->recordOverrun=false;_io->armed=true;
    __weak JPModelDApp *w=self;
    _writeTimer=[NSTimer timerWithTimeInterval:.05 repeats:YES block:^(NSTimer *timer){
        JPModelDApp *app=w;if(!app)return;
        if(!app->_wave.drain(app->_io->capture)||app->_io->recordOverrun)[app finishTake];
    }];
    [[NSRunLoop mainRunLoop] addTimer:_writeTimer forMode:NSRunLoopCommonModes];
}
- (void)finishTake {
    if(!_wave.active())return;
    [_writeTimer invalidate];_writeTimer=nil;
    _io->armed=false;
    for(int n=0;n<150&&_io->writing.load();n++)std::this_thread::sleep_for(std::chrono::microseconds(80));
    _wave.drain(_io->capture);
    const bool ok=_wave.finish();
    checkLog([NSString stringWithFormat:@"Capture bytes=%u overrun=%d file=%@",_wave.size,int(_io->recordOverrun.load()),_lastTake.lastPathComponent]);
    if(_ending||checkDir)return;
    [_panel send:@{@"recordEnded":@YES,@"take":_lastTake.path}];
    if(!ok||_io->recordOverrun)[self error:@"录音中断，已保留写入的部分，请检查磁盘空间。"];
}
- (void)saveTake {
    if(!_lastTake)return;
    NSSavePanel *sp=NSSavePanel.savePanel;
    sp.allowedContentTypes=@[UTTypeWAV];
    sp.nameFieldStringValue=_lastTake.lastPathComponent;
    NSURL *original=_lastTake;
    [sp beginSheetModalForWindow:_window completionHandler:^(NSModalResponse response){
        if(response!=NSModalResponseOK||[sp.URL isEqual:original])return;
        NSError *err=nil;
        NSData *file=[NSData dataWithContentsOfURL:original options:NSDataReadingMappedIfSafe error:&err];
        if(!file||![file writeToURL:sp.URL options:NSDataWritingAtomic error:&err])[self error:err.localizedDescription];
        else [self->_panel send:@{@"saved":@YES}];
    }];
}
- (void)handle:(NSDictionary *)msg {
    if(msg[@"ready"]){
        [self refreshMidi];
        if(_io->inputConnected)[_panel send:@{@"input":@YES}];
        if(_startupProblem){[self error:_startupProblem];_startupProblem=nil;}
        if(checkDir)[self check];
    }
    if(msg[@"listMidi"])[self refreshMidi];
    if(msg[@"midiDevice"]){_device=msg[@"midiDevice"];[self refreshMidi];}
    if(msg[@"channel"])_io->channel=[msg[@"channel"] intValue];
    if(msg[@"record"]){if([msg[@"record"] boolValue])[self startTake];else [self finishTake];}
    if(msg[@"saveTake"])[self saveTake];
    if(msg[@"input"]){if([msg[@"input"] boolValue])[self startInput];else [self stopInput];}
    if(msg[@"fullscreen"])[_window toggleFullScreen:nil];
}
- (void)panic:(id)sender {
    _io->enqueue({Panic,0,0,0});
    [_panel.web evaluateJavaScript:@"window.dispatchEvent(new Event('model-d-panic'))" completionHandler:nil];
}
- (void)menu {
    NSMenu *bar=[NSMenu new];
    auto make=^(NSString *title){
        NSMenuItem *top=[[NSMenuItem alloc] initWithTitle:title action:nil keyEquivalent:@""];
        [bar addItem:top];top.submenu=[[NSMenu alloc] initWithTitle:title];return top.submenu;
    };
    NSMenu *app=make(@"Model D");
    [app addItemWithTitle:@"关于 Model D" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
    [app addItem:[NSMenuItem separatorItem]];
    [app addItemWithTitle:@"隐藏 Model D" action:@selector(hide:) keyEquivalent:@"h"];
    [app addItemWithTitle:@"退出 Model D" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenu *edit=make(@"编辑");
    [edit addItemWithTitle:@"撤销" action:@selector(undo:) keyEquivalent:@"z"];
    [edit addItemWithTitle:@"剪切" action:@selector(cut:) keyEquivalent:@"x"];
    [edit addItemWithTitle:@"复制" action:@selector(copy:) keyEquivalent:@"c"];
    [edit addItemWithTitle:@"粘贴" action:@selector(paste:) keyEquivalent:@"v"];
    [edit addItemWithTitle:@"全选" action:@selector(selectAll:) keyEquivalent:@"a"];
    NSMenu *window=make(@"窗口");
    [window addItemWithTitle:@"最小化" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    [window addItemWithTitle:@"切换全屏" action:@selector(toggleFullScreen:) keyEquivalent:@"f"].keyEquivalentModifierMask=NSEventModifierFlagControl|NSEventModifierFlagCommand;
    [window addItemWithTitle:@"紧急停音" action:@selector(panic:) keyEquivalent:@"."].target=self;
    [window addItemWithTitle:@"关闭" action:@selector(performClose:) keyEquivalent:@"w"];
    [NSApp setMainMenu:bar];
}
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    [self menu];
    _io=std::make_shared<Standalone>();
    [self startOutput];
    if(!checkDir)[self startMidi];
    NSRect visible=NSScreen.mainScreen.visibleFrame;
    CGFloat width=std::min({CGFloat(1550),visible.size.width*.93,(visible.size.height-180)*1.92});
    width=std::max(width,CGFloat(900));
    NSSize size=checkDir?NSMakeSize(1360,818):NSMakeSize(width,std::round(width*.501+150));
    NSRect rect=NSMakeRect(0,0,size.width,size.height);
    _window=[[NSWindow alloc] initWithContentRect:rect styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskResizable|NSWindowStyleMaskClosable|NSWindowStyleMaskMiniaturizable backing:NSBackingStoreBuffered defer:NO];
    _window.delegate=self;_window.releasedWhenClosed=NO;
    _window.title=@"Model D";_window.contentMinSize=NSMakeSize(860,510);
    _window.appearance=[NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    _window.backgroundColor=[NSColor colorWithWhite:.11 alpha:1];
    _window.titlebarAppearsTransparent=YES;
    _window.collectionBehavior=NSWindowCollectionBehaviorFullScreenPrimary;
    NSURL *url=[NSBundle.mainBundle URLForResource:@"instrument" withExtension:@"html"];
    _panel=[[JPModelDPanel alloc] initWithFrame:rect session:_io plugin:NO page:url];
    __weak JPModelDApp *w=self;
    _panel.action=^(NSDictionary *message){[w handle:message];};
    _window.contentView=_panel;
    [_window center];
    if(checkDir){
        [_window orderBack:nil];
        checkLog(@"AppKit window ready");
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,15*NSEC_PER_SEC),dispatch_get_main_queue(),^{
            if(!self->_ending){checkLog(@"ERROR bridge timeout");[NSApp terminate:nil];}
        });
    }else{
        [_window setFrameAutosaveName:@"Model D Performance"];
        [_window makeKeyAndOrderFront:nil];[NSApp activateIgnoringOtherApps:YES];
    }
}
- (void)windowDidEnterFullScreen:(NSNotification *)n {[_panel send:@{@"full":@YES}];}
- (void)windowDidExitFullScreen:(NSNotification *)n {[_panel send:@{@"full":@NO}];}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app {return YES;}
- (void)applicationWillTerminate:(NSNotification *)notification {
    _ending=YES;
    [_engine stop];[self stopInput];[self finishTake];[_panel closePanel];
    if(_port)MIDIPortDispose(_port);
    if(_client)MIDIClientDispose(_client);
    [[NSNotificationCenter defaultCenter] removeObserver:self];
}
- (void)check {
    // This branch runs only under the explicit local diagnostic flag. Render into
    // the same source node and recording path, then silence the speaker buffers.
    checkLog(@"WebKit bridge ready");
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,450*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        [self startTake];
        [self->_panel.web evaluateJavaScript:@"document.querySelector('[aria-label=\"试听音色\"]').click(); [document.title,document.querySelectorAll('[data-note]').length,localStorage.length]" completionHandler:^(id value,NSError *e){
            checkLog([NSString stringWithFormat:@"DOM %@ %@",value,e?:@""]);
        }];
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,1100*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        [self->_panel.web evaluateJavaScript:@"[document.querySelector('.note-name')?.innerText,document.querySelector('.audio-status')?.innerText]" completionHandler:^(id value,NSError *e){
            checkLog([NSString stringWithFormat:@"Monitor %@ %@",value,e?:@""]);
        }];
        [self->_panel.web takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *image,NSError *err){
            if(!image){checkLog(err.localizedDescription);return;}
            NSBitmapImageRep *rep=[NSBitmapImageRep imageRepWithData:image.TIFFRepresentation];
            [[rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToURL:[checkDir URLByAppendingPathComponent:@"window.png"] atomically:YES];
        }];
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,1750*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        MIDIPacketList list{};auto p=MIDIPacketListInit(&list);
        const Byte bytes[]={0x90,69,120,0xb0,1,9};
        MIDIPacketListAdd(&list,sizeof(list),p,0,sizeof(bytes),bytes);
        midiRead(&list,self->_io.get());
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,2220*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        [self->_panel.web evaluateJavaScript:@"[document.querySelector('.note-name')?.innerText,document.querySelector('[data-param=mod]')?.getAttribute('aria-valuenow')]" completionHandler:^(id v,NSError *e){
            checkLog([NSString stringWithFormat:@"MIDI %@ %@",v,e?:@""]);
        }];
        self->_io->midi(128,69,0);
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,2900*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        [self finishTake];
        checkLog([NSString stringWithFormat:@"Audio callbacks %lu",self->_io->renders.load()]);
        [NSApp terminate:nil];
    });
}
@end

int main(int argc,const char *argv[]){
    @autoreleasepool{
        if(argc==3&&strcmp(argv[1],"--self-test")==0)
            checkDir=[NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[2]] isDirectory:YES];
        NSApplication *app=[NSApplication sharedApplication];
        [app setActivationPolicy:checkDir?NSApplicationActivationPolicyAccessory:NSApplicationActivationPolicyRegular];
        JPModelDApp *delegate=[JPModelDApp new];app.delegate=delegate;
        [app run];(void)delegate;
    }
    return 0;
}
