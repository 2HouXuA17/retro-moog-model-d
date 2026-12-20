#import "Panel.h"
using namespace modeld;
@implementation JPModelDPanel {
    std::shared_ptr<Session> _session;
    BOOL _plugin;
    NSTimer *_timer;
    NSURL *_page;
    float _last[p::Count];
    int _lastProgram;
    BOOL _lastInput;
    int _lastNote;
    BOOL _lastDemo;
    double _rate;
    int _idle;
}
- (instancetype)initWithFrame:(NSRect)rect session:(std::shared_ptr<Session>)session plugin:(BOOL)plugin page:(NSURL *)url {
    if(!(self=[super initWithFrame:rect]))return nil;
    self.wantsLayer=YES;
    self.layer.backgroundColor=[NSColor colorWithWhite:.095 alpha:1].CGColor;
    _session=session;_plugin=plugin;_page=url;
    _lastProgram=-1;
    _lastNote=-1;
    for(auto& v:_last)v=-999;
    WKWebViewConfiguration *config=[WKWebViewConfiguration new];
    if([NSProcessInfo.processInfo.arguments containsObject:@"--self-test"]||[NSProcessInfo.processInfo.arguments containsObject:@"--editor"])
        config.websiteDataStore=WKWebsiteDataStore.nonPersistentDataStore;
    WKUserContentController *controller=[WKUserContentController new];
    config.userContentController=controller;
    [controller addScriptMessageHandler:self name:@"modelD"];
    NSString *bootstrap=plugin?@"window.modelDPlugin=true":@"window.modelDPlugin=false";
    [controller addUserScript:[[WKUserScript alloc] initWithSource:bootstrap injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
    _web=[[WKWebView alloc] initWithFrame:self.bounds configuration:config];
    _web.autoresizingMask=NSViewWidthSizable|NSViewHeightSizable;
    _web.underPageBackgroundColor=[NSColor colorWithWhite:.095 alpha:1];
    _web.allowsMagnification=NO;
    _web.navigationDelegate=self;
    [self addSubview:_web];
    [_web loadFileURL:_page allowingReadAccessToURL:_page];
    __weak JPModelDPanel *w=self;
    _timer=[NSTimer timerWithTimeInterval:1./30 repeats:YES block:^(NSTimer* timer){[w refresh];}];
    [[NSRunLoop mainRunLoop] addTimer:_timer forMode:NSRunLoopCommonModes];
    return self;
}
- (void)closePanel {
    [_timer invalidate];_timer=nil;
    [_web.configuration.userContentController removeScriptMessageHandlerForName:@"modelD"];
    [_web stopLoading];_web.navigationDelegate=nil;
    _ready=NO;
    self.action=nil;self.automate=nil;
    if(_session){
        _session->enqueue({ClearSource,0,0,0});
        _session->enqueue({Preview,0,0,0});
    }
}
- (void)webView:(WKWebView*)webView decidePolicyForNavigationAction:(WKNavigationAction*)action decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *u=action.request.URL;
    decision(u.isFileURL&&[u.path isEqualToString:_page.path]?WKNavigationActionPolicyAllow:WKNavigationActionPolicyCancel);
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    _ready=NO;_session->enqueue({Panic,0,0,0});
    [_web loadFileURL:_page allowingReadAccessToURL:_page];
}
- (void)send:(NSDictionary *)data {
    if(!_ready)return;
    NSData *encoded=[NSJSONSerialization dataWithJSONObject:data options:0 error:nil];
    if(!encoded)return;
    NSString *payload=[[NSString alloc] initWithData:encoded encoding:NSUTF8StringEncoding];
    [_web evaluateJavaScript:[NSString stringWithFormat:@"window.receiveModelD?.(%@)",payload] completionHandler:nil];
}
- (void)refresh {
    if(!_ready)return;
    MidiPacket midi;
    while(_session->midiDisplay.pop(midi))[self send:@{@"midi":@[@(midi.b),@(midi.a),@(midi.v)]}];
    NSMutableDictionary *state=[NSMutableDictionary dictionary];
    if(_plugin){
        NSMutableArray *changes=[NSMutableArray array];
        for(int k=0;k<p::Count;k++){
            float now=_session->mirror[k].load();
            if(now!=_last[k]){_last[k]=now;[changes addObject:@[@(k),@(now)]];}
        }
        if(changes.count)state[@"params"]=changes;
        int program=_session->program.load();
        if(program!=_lastProgram){_lastProgram=program;state[@"program"]=@(program);}
        if(_lastInput!=_session->inputConnected){_lastInput=!_lastInput;state[@"input"]=@(_lastInput);}
    }
    Frame frame;
    bool haveFrame=false;
    while(_session->frames.pop(frame))haveFrame=true;
    double fs=_session->sampleRate;
    if(haveFrame||_rate!=fs){
        bool demo=!!frame.phrase;
        _idle=frame.level<1e-5f&&!demo&&frame.note<0&&frame.load<.005f?_idle+1:0;
        if(_idle<4||_lastDemo!=demo||_lastNote!=frame.note||fs!=_rate){
            _rate=fs;_lastDemo=demo;_lastNote=frame.note;
            state[@"rate"]=@(fs);state[@"demo"]=@(demo);state[@"peak"]=@(frame.level);
            state[@"overload"]=@(frame.load);state[@"note"]=@(frame.note);
            NSMutableArray *samples=[NSMutableArray arrayWithCapacity:384];
            for(float x:frame.samples)[samples addObject:@(std::round(x*32768)/32768.f)];
            state[@"scope"]=samples;
        }
    }
    if(state.count)[self send:state];
}
- (void)parameter:(NSArray *)a batch:(BOOL)batch {
    if(a.count!=4)return;
    Command c={[a[0] intValue],[a[1] intValue],[a[2] floatValue],[a[3] intValue]};
    if(c.op<0||c.op>Preview||c.source<0||c.source>3||!std::isfinite(c.value))return;
    if(c.op==Set){
        if(c.index<0||c.index>=p::Count)return;
        c.value=safe(c.index,c.value);
        _last[c.index]=c.value;
        if(self.automate){
            if(batch)self.automate(c.index,c.value,-1);
            self.automate(c.index,c.value,0);
            if(batch)self.automate(c.index,c.value,1);
        }
    }
    _session->enqueue(c);
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage*)message {
    if(![message.name isEqualToString:@"modelD"]||!message.frameInfo.mainFrame||![message.body isKindOfClass:NSDictionary.class])return;
    NSDictionary *d=message.body;
    if(d[@"ready"]){
        _ready=YES;_lastProgram=-1;_rate=0;_lastInput=NO;
        for(auto&v:_last)v=-999;
        [self send:@{@"init":@YES}];[self refresh];
    }
    if(d[@"gesture"]&&self.automate){
        int i=[d[@"gesture"] intValue];
        if(i>=0&&i<p::Count)self.automate(i,0,[d[@"begin"] boolValue]?-1:1);
    }
    if(d[@"program"])_session->program=std::clamp([d[@"program"] intValue],0,100000);
    if([d[@"list"] isKindOfClass:NSArray.class]){
        for(NSArray *a in d[@"list"])[self parameter:a batch:YES];
        if(d[@"snap"])_session->enqueue({99,0,0,0});
    }
    if(d[@"event"])[self parameter:d[@"event"] batch:NO];
    if(d[@"save"]&&d[@"text"]){
        NSSavePanel *sp=NSSavePanel.savePanel;
        sp.allowedContentTypes=@[UTTypeJSON];sp.nameFieldStringValue=[d[@"save"] lastPathComponent];
        [sp beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse status){
            if(status==NSModalResponseOK){
                NSError *error=nil;
                BOOL ok=[d[@"text"] writeToURL:sp.URL atomically:YES encoding:NSUTF8StringEncoding error:&error];
                [self send:ok?@{@"saved":@YES}:@{@"error":error.localizedDescription}];
            }
        }];
    }
    if(d[@"import"]){
        NSOpenPanel *op=NSOpenPanel.openPanel;
        op.allowedContentTypes=@[UTTypeJSON];op.allowsMultipleSelection=NO;
        [op beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse status){
            if(status!=NSModalResponseOK)return;
            NSNumber *size;
            [op.URL getResourceValue:&size forKey:NSURLFileSizeKey error:nil];
            NSString *s=size.longLongValue<100000?[NSString stringWithContentsOfURL:op.URL encoding:NSUTF8StringEncoding error:nil]:nil;
            [self send:s?@{@"fileName":op.URL.lastPathComponent,@"text":s}:@{@"error":@"无法读取音色文件"}];
        }];
    }
    if(self.action)self.action(d);
}
@end
