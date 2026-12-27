#import <AVFoundation/AVFoundation.h>
#import <CoreMIDI/CoreMIDI.h>
#include "../native/Panel.hpp"

namespace {
bool selfTest=false, passed=false;

struct Engine {
    std::shared_ptr<tr808::Session> session=std::make_shared<tr808::Session>();
    tr808::Player player;
    std::atomic<bool> midiEnabled{false};
    std::atomic<unsigned> renders{0}, audible{0};

    void render(float* left,float* right,unsigned count){
        auto& s=*session;
        auto& pattern=s.queue.acquire();
        player.startBlock(s);
        player.align(pattern,s);
        float peak=0;
        for(unsigned i=0;i<count;i++){
            player.advance(pattern);
            float sample=player.sample();
            peak=std::max(peak,std::abs(sample));
            left[i]=selfTest ? 0 : sample;
            if(right) right[i]=left[i];
        }
        s.position=player.position;
        if(peak>s.peak.load())s.peak=peak;
        if(selfTest){
            if(peak>.001)++audible;
            ++renders;
        }
    }

    static void receive(void *ctx,MIDITimeStamp,MIDIUniversalMessage message){
        auto& engine=*static_cast<Engine*>(ctx);
        if(!engine.midiEnabled.load() || message.type!=kMIDIMessageTypeChannelVoice1)return;
        const auto& cmd=message.channelVoice1;
        auto& s=*engine.session;
        if(cmd.status==kMIDICVStatusNoteOn && cmd.note.velocity && cmd.note.number<128 && s.power.load()){
            const int voice=tr808::midiVoice[cmd.note.number];
            if(voice<0)return;
            s.strikes[voice]=cmd.note.velocity/127.f;
            s.midiHits.fetch_or(1u<<voice);
        }
        if(cmd.status==kMIDICVStatusControlChange){
            const int cc=cmd.controlChange.index;
            const int param=cc==7 ? 21 : cc>=16 && cc<=26 ? cc-16 : cc>=70 && cc<=79 ? cc-59 : -1;
            if(param>=0)s.params[param]=cmd.controlChange.data/127.f;
        }
    }
};
} // namespace

@interface JPTR808App : NSObject<NSApplicationDelegate,NSWindowDelegate>
@end
@implementation JPTR808App {
    NSWindow *_window;
    JPTR808View *_panel;
    AVAudioEngine *_output;
    std::shared_ptr<Engine> _engine;
    MIDIClientRef _client;
    MIDIPortRef _port;
    NSSet<NSNumber*> *_links;
    NSString *_startupError;
    BOOL _restarting;
    BOOL _terminating;
}
- (void)error:(NSString*)text {
    if(selfTest)fprintf(stderr,"%s\n",text.UTF8String);
    if(_panel.ready)[_panel send:@{@"type":@"error",@"message":text}];
    else _startupError=text;
}
- (void)startOutput {
    if(_output){
        [[NSNotificationCenter defaultCenter] removeObserver:self name:AVAudioEngineConfigurationChangeNotification object:_output];
        [_output stop];
        _output=nil;
    }
    @try {
        _output=[AVAudioEngine new];
        double rate=[_output.outputNode inputFormatForBus:0].sampleRate;
        [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(outputChanged:)
            name:AVAudioEngineConfigurationChangeNotification object:_output];
        if(!(rate>=8000)){[self error:@"请在系统设置中选择可用的声音输出设备"];return;}
        auto engine=_engine;
        engine->player.prepare(rate,*engine->session);
        AVAudioFormat *format=[[AVAudioFormat alloc] initStandardFormatWithSampleRate:rate channels:2];
        AVAudioSourceNode *node=[[AVAudioSourceNode alloc] initWithFormat:format renderBlock:
            ^OSStatus(BOOL *silence,const AudioTimeStamp*,AVAudioFrameCount count,AudioBufferList *list){
                auto *left=static_cast<float*>(list->mBuffers[0].mData);
                auto *right=list->mNumberBuffers>1 ? static_cast<float*>(list->mBuffers[1].mData) : nullptr;
                engine->render(left,right,count);
                *silence=selfTest;
                return noErr;
            }];
        [_output attachNode:node];
        [_output connect:node to:_output.mainMixerNode format:format];
        [_output prepare];
        NSError *error=nil;
        if(![_output startAndReturnError:&error]) [self error:error.localizedDescription];
    } @catch(NSException *e){[self error:e.reason ? e.reason : @"无法启动音频设备"];}
}
- (void)outputChanged:(NSNotification*)notification {
    dispatch_async(dispatch_get_main_queue(),^{
        if(self->_terminating || self->_restarting || notification.object!=self->_output)return;
        self->_restarting=YES;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,250*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
            self->_restarting=NO;
            if(!self->_terminating)[self startOutput];
        });
    });
}
- (void)refreshMidi {
    if(!_port || _terminating)return;
    NSMutableSet *next=[NSMutableSet set];
    if(_engine->midiEnabled.load()){
        for(ItemCount i=0;i<MIDIGetNumberOfSources();i++){
            MIDIEndpointRef ep=MIDIGetSource(i);
            if(ep && ([_links containsObject:@(ep)] || MIDIPortConnectSource(_port,ep,nullptr)==noErr))
                [next addObject:@(ep)];
        }
    }
    for(NSNumber *old in _links) if(![next containsObject:old]) MIDIPortDisconnectSource(_port,old.unsignedIntValue);
    _links=next;
    [_panel send:@{@"type":@"midi",@"count":@(_links.count)}];
}
- (void)enableMidi:(BOOL)enabled {
    if(selfTest)return;
    _engine->midiEnabled=enabled;
    if(!enabled || _port){[self refreshMidi];return;}
    if(!_client){
        __weak JPTR808App *weak=self;
        OSStatus result=MIDIClientCreateWithBlock(CFSTR("TR-808"),&_client,^(const MIDINotification *note){
            if(note->messageID==kMIDIMsgSetupChanged || note->messageID==kMIDIMsgObjectAdded || note->messageID==kMIDIMsgObjectRemoved)
                dispatch_async(dispatch_get_main_queue(),^{[weak refreshMidi];});
        });
        if(result!=noErr){[self error:@"无法启动 Core MIDI"];return;}
    }
    auto engine=_engine;
    OSStatus result=MIDIInputPortCreateWithProtocol(_client,CFSTR("TR-808 In"),kMIDIProtocol_1_0,&_port,
        ^(const MIDIEventList *list,void*){
            MIDIEventListForEachEvent(list,Engine::receive,engine.get());
        });
    if(result!=noErr){[self error:@"无法建立 MIDI 输入端口"];return;}
    [self refreshMidi];
}
- (void)handle:(NSDictionary*)message {
    NSString *type=message[@"type"];
    if([type isEqualToString:@"ready"]){
        if(_startupError){[self error:_startupError];_startupError=nil;}
        if(selfTest)[self check];
        else if(_port)[self enableMidi:NO];
    }else if([type isEqualToString:@"midi"] && tr808::Kit::number(message[@"enabled"],0,1))
        [self enableMidi:[message[@"enabled"] boolValue]];
    else if([type isEqualToString:@"fullscreen"]) [_window toggleFullScreen:nil];
    else if(!_output.running && !_restarting && ([type isEqualToString:@"play"] || [type isEqualToString:@"hit"])) [self startOutput];
}
- (void)menu {
    NSMenu *main=[NSMenu new];
    auto make=^(NSString *title){
        NSMenuItem *item=[[NSMenuItem alloc] initWithTitle:title action:nil keyEquivalent:@""];
        [main addItem:item];
        item.submenu=[[NSMenu alloc] initWithTitle:title];
        return item.submenu;
    };
    NSMenu *app=make(@"TR-808");
    [app addItemWithTitle:@"关于 TR-808" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
    [app addItem:[NSMenuItem separatorItem]];
    [app addItemWithTitle:@"隐藏 TR-808" action:@selector(hide:) keyEquivalent:@"h"];
    [app addItemWithTitle:@"退出 TR-808" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenu *edit=make(@"编辑");
    [edit addItemWithTitle:@"剪切" action:@selector(cut:) keyEquivalent:@"x"];
    [edit addItemWithTitle:@"复制" action:@selector(copy:) keyEquivalent:@"c"];
    [edit addItemWithTitle:@"粘贴" action:@selector(paste:) keyEquivalent:@"v"];
    [edit addItemWithTitle:@"全选" action:@selector(selectAll:) keyEquivalent:@"a"];
    NSMenu *window=make(@"窗口");
    [window addItemWithTitle:@"最小化" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    [window addItemWithTitle:@"切换全屏" action:@selector(toggleFullScreen:) keyEquivalent:@"f"].keyEquivalentModifierMask=NSEventModifierFlagControl|NSEventModifierFlagCommand;
    [window addItemWithTitle:@"关闭" action:@selector(performClose:) keyEquivalent:@"w"];
    NSApp.mainMenu=main;
}
- (void)applicationDidFinishLaunching:(NSNotification*)notification {
    [self menu];
    _engine=std::make_shared<Engine>();
    [self startOutput];
    NSRect visible=NSScreen.mainScreen.visibleFrame;
    CGFloat width=std::clamp(std::min(visible.size.width*.94,(visible.size.height-62)*1.65),900.,1600.);
    NSRect rect=NSMakeRect(0,0,std::round(width),std::max(560.,std::round(width/1.65)));
    _window=[[NSWindow alloc] initWithContentRect:rect styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskResizable|NSWindowStyleMaskClosable|NSWindowStyleMaskMiniaturizable backing:NSBackingStoreBuffered defer:NO];
    _window.delegate=self;
    _window.releasedWhenClosed=NO;
    _window.title=@"TR-808";
    _window.contentMinSize=NSMakeSize(900,560);
    _window.appearance=[NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    _window.backgroundColor=[NSColor colorWithWhite:.1 alpha:1];
    _window.titlebarAppearsTransparent=YES;
    _window.collectionBehavior=NSWindowCollectionBehaviorFullScreenPrimary;
    NSURL *page=[NSBundle.mainBundle URLForResource:@"instrument" withExtension:@"html"];
    _panel=[[JPTR808View alloc] initWithFrame:rect page:page session:_engine->session controller:nullptr];
    __weak JPTR808App *weak=self;
    _panel.action=^(NSDictionary *message){[weak handle:message];};
    _window.contentView=_panel;
    [_window center];
    if(selfTest){
        [_window orderBack:nil];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,15*NSEC_PER_SEC),dispatch_get_main_queue(),^{
            if(!self->_terminating){fprintf(stderr,"WebKit bridge timeout\n");[NSApp terminate:nil];}
        });
    }else{
        [_window setFrameAutosaveName:@"TR-808"];
        [_window makeKeyAndOrderFront:nil];
        [NSApp activateIgnoringOtherApps:YES];
    }
}
- (void)windowDidEnterFullScreen:(NSNotification*)note {[_panel send:@{@"type":@"fullscreen",@"full":@YES}];}
- (void)windowDidExitFullScreen:(NSNotification*)note {[_panel send:@{@"type":@"fullscreen",@"full":@NO}];}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication*)app {return YES;}
- (void)applicationWillTerminate:(NSNotification*)notification {
    _terminating=YES;
    [[NSNotificationCenter defaultCenter] removeObserver:self];
    [_output stop];
    [_panel detach];
    if(_port)MIDIPortDispose(_port);
    if(_client)MIDIClientDispose(_client);
    if(selfTest && !passed)std::exit(1);
}
- (void)check {
    // The self-test never opens a CoreMIDI connection. A synthetic event list
    // exercises the same parser. All samples sent to the system are zero.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,400*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        [self->_panel.web evaluateJavaScript:@"window.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' '})); window.TR808App"
            completionHandler:^(id ok,NSError *error){
                if(![ok boolValue] || error)fprintf(stderr,"WebKit error\n");
            }];
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,1150*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        auto& engine=*self->_engine;
        auto& session=*engine.session;
        const bool played=session.revision && session.position.load()>0 && engine.audible.load()>0;
        printf("WebKit kit %s, %.0f Hz, step %d, audio blocks %u, nonzero %u\n",session.name.c_str(),engine.player.rate,
            session.position.load(),engine.renders.load(),engine.audible.load());
        engine.midiEnabled=true;
        MIDIEventList list{};
        auto *packet=MIDIEventListInit(&list,kMIDIProtocol_1_0);
        UInt32 words[]={MIDI1UPNoteOn(0,0,38,112),MIDI1UPControlChange(0,0,7,98)};
        MIDIEventListAdd(&list,sizeof(list),packet,0,2,words);
        MIDIEventListForEachEvent(&list,Engine::receive,&engine);
        const bool parsed=session.midiHits.load()==2 && std::abs(session.params[21].load()-98/127.f)<.00001;
        printf("Core MIDI synthetic note and CC %s\n",parsed ? "OK" : "FAILED");
        passed=played && parsed;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,220*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
            [self->_panel.web evaluateJavaScript:@"[Number(document.querySelector('[data-param=\"21\"]')?.getAttribute('aria-valuenow')), document.querySelectorAll('[data-step]').length, !!document.querySelector('.step.current')]" completionHandler:^(id state,NSError *error){
                const bool ok=!error && [state isKindOfClass:NSArray.class] && [state count]==3
                    && std::abs([state[0] doubleValue]-98/1.27)<.1 && [state[1] intValue]==16 && [state[2] boolValue];
                passed=passed && ok;
                printf("Native MIDI feedback and sequencer UI %s\n",ok ? "OK" : "FAILED");
                [NSApp terminate:nil];
            }];
        });
    });
}
@end

int main(int argc,const char *argv[]){
    @autoreleasepool {
        selfTest=argc==2 && strcmp(argv[1],"--self-test")==0;
        NSApplication *app=[NSApplication sharedApplication];
        [app setActivationPolicy:selfTest ? NSApplicationActivationPolicyAccessory : NSApplicationActivationPolicyRegular];
        JPTR808App *delegate=[JPTR808App new];
        app.delegate=delegate;
        [app run];
        (void)delegate;
    }
    return selfTest && !passed ? 1 : 0;
}
