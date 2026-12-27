#pragma once
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include "Kit.hpp"

namespace tr808 {
struct Hooks {
    virtual void begin(unsigned id)=0;
    virtual void edit(unsigned id,float value)=0;
    virtual void end(unsigned id)=0;
    virtual void dirty()=0;
};
}

@interface JPTR808View : NSView <WKScriptMessageHandler,WKNavigationDelegate>
- (instancetype)initWithFrame:(NSRect)frame page:(NSURL*)url session:(std::shared_ptr<tr808::Session>)session controller:(tr808::Hooks*)controller;
@property(nonatomic,copy) void(^action)(NSDictionary*);
@property(nonatomic,readonly) BOOL ready;
@property(nonatomic,readonly) WKWebView *web;
- (void)send:(NSDictionary*)data;
- (void)detach;
@end

@implementation JPTR808View {
    std::shared_ptr<tr808::Session> _session;
    tr808::Hooks *_controller;
    NSURL *_page;
    NSTimer *_timer;
    unsigned _revision;
    float _last[tr808::Count];
    double _editing[tr808::Count];
    int _lastPosition, _lastTempo;
    float _lastPeak;
}
- (instancetype)initWithFrame:(NSRect)frame page:(NSURL*)url session:(std::shared_ptr<tr808::Session>)session controller:(tr808::Hooks*)controller {
    if(!(self=[super initWithFrame:frame])) return nil;
    self.wantsLayer=YES;
    self.layer.backgroundColor=[NSColor colorWithWhite:.09 alpha:1].CGColor;
    _page=url;
    _session=session;
    _controller=controller;
    WKWebViewConfiguration *config=[WKWebViewConfiguration new];
    if([NSProcessInfo.processInfo.arguments containsObject:@"--self-test"] || [NSProcessInfo.processInfo.arguments containsObject:@"--editor"])
        config.websiteDataStore=WKWebsiteDataStore.nonPersistentDataStore;
    WKUserContentController *bridge=config.userContentController;
    [bridge addScriptMessageHandler:self name:@"drums"];
    [bridge addUserScript:[[WKUserScript alloc] initWithSource:(controller ? @"window.TR808Plugin=true" : @"window.TR808App=true")
        injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
    _web=[[WKWebView alloc] initWithFrame:self.bounds configuration:config];
    _web.underPageBackgroundColor=[NSColor colorWithWhite:.09 alpha:1];
    _web.autoresizingMask=NSViewWidthSizable|NSViewHeightSizable;
    _web.navigationDelegate=self;
    [self addSubview:_web];
    [_web loadFileURL:url allowingReadAccessToURL:url];
    __weak JPTR808View *weak=self;
    _timer=[NSTimer timerWithTimeInterval:1./30 repeats:YES block:^(NSTimer*){ [weak refresh]; }];
    [[NSRunLoop mainRunLoop] addTimer:_timer forMode:NSRunLoopCommonModes];
    return self;
}
- (void)endChanges:(double)now {
    for(unsigned i=0;i<tr808::Count;i++) if(_editing[i] && _editing[i]<=now){
        _controller->end(i);
        _editing[i]=0;
    }
}
- (void)detach {
    [_timer invalidate];
    _timer=nil;
    [_web.configuration.userContentController removeScriptMessageHandlerForName:@"drums"];
    [_web stopLoading];
    _web.navigationDelegate=nil;
    [self endChanges:INFINITY];
    _ready=NO;
    _controller=nullptr;
    self.action=nil;
}
- (void)webView:(WKWebView*)webView decidePolicyForNavigationAction:(WKNavigationAction*)action decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *u=action.request.URL;
    decision(u.isFileURL && [u.path isEqualToString:_page.path] ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    _ready=NO;
    [_web loadFileURL:_page allowingReadAccessToURL:_page];
}
- (void)send:(NSDictionary*)data {
    if(!_ready)return;
    [_web callAsyncJavaScript:@"window.fromHost?.(message)" arguments:@{@"message":data}
        inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
}
- (void)resetEditor {
    auto& s=*_session;
    _revision=s.revision;
    _lastPosition=-2;
    for(unsigned i=0;i<tr808::Count;i++) _last[i]=s.params[i].load();
    [self send:@{@"type":@"init", @"kit":_controller ? (id)tr808::Kit::encode(s) : NSNull.null, @"power":@(s.power.load()),
                 @"sync":@(_last[tr808::Sync]!=0), @"playing":@(s.position.load()>=0)}];
}
- (void)refresh {
    [self endChanges:NSProcessInfo.processInfo.systemUptime];
    if(!_ready)return;
    auto& s=*_session;
    if(_revision!=s.revision || _last[tr808::Sync]!=s.params[tr808::Sync].load()) [self resetEditor];
    for(unsigned i=0;i<tr808::Knobs;i++){
        const float value=s.params[i].load();
        if(value==_last[i]) continue;
        _last[i]=value;
        [self send:@{@"type":@"param",@"id":@(i),@"value":@(value)}];
    }
    const unsigned hits=s.midiHits.exchange(0);
    for(unsigned i=0;i<16;i++) if(hits&(1u<<i)) [self send:@{@"type":@"midiHit",@"voice":@(i)}];
    const int pos=s.position.load();
    const int bpm=s.tempo.load();
    const float peak=s.peak.exchange(0);
    if(pos!=_lastPosition || bpm!=_lastTempo || peak>0 || _lastPeak>0){
        _lastPosition=pos;
        _lastTempo=bpm;
        _lastPeak=peak;
        [self send:@{@"type":@"meter",@"step":@(pos<0 ? -1 : pos%16),@"bank":@(pos<0 ? int(s.pattern.mode==1) : pos/16),
            @"peak":@(peak),@"playing":@(pos>=0),@"bpm":@(bpm)}];
    }
}
- (void)edit:(unsigned)i value:(float)value {
    if(!_controller){
        _last[i]=value;
        _session->params[i]=value;
        return;
    }
    if(!_editing[i]) _controller->begin(i);
    if(!std::isinf(_editing[i])) _editing[i]=NSProcessInfo.processInfo.systemUptime+.16;
    _last[i]=value;
    _controller->edit(i,value);
}
- (void)loadKit:(NSDictionary*)data {
    tr808::Kit kit;
    if(!kit.decode(data))return;
    auto& s=*_session;
    for(unsigned i=0;i<tr808::Knobs;i++){
        // An incoming kit also carries the other 22 knobs. Don't overwrite
        // host automation that has not been reflected in the editor yet.
        if(std::abs(kit.params[i]-_last[i])>1e-6f) [self edit:i value:kit.params[i]];
    }
    if(kit.pattern!=s.pattern || kit.name!=s.name){
        s.setPattern(kit.pattern,kit.name);
        _revision=s.revision;
        if(_controller)_controller->dirty();
    }
}
- (void)save:(NSString*)filename data:(NSString*)base64 {
    if(![filename isKindOfClass:NSString.class] || ![base64 isKindOfClass:NSString.class])return;
    NSData *data=[[NSData alloc] initWithBase64EncodedString:base64 options:0];
    if(!data)return;
    NSSavePanel *panel=NSSavePanel.savePanel;
    panel.allowedContentTypes=[filename.pathExtension.lowercaseString isEqualToString:@"wav"] ? @[UTTypeWAV] : @[UTTypeJSON];
    panel.nameFieldStringValue=filename.lastPathComponent;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result){
        if(result!=NSModalResponseOK)return;
        NSError *error=nil;
        if(![data writeToURL:panel.URL options:NSDataWritingAtomic error:&error])
            [self send:@{@"type":@"error",@"message":error.localizedDescription}];
    }];
}
- (void)open {
    NSOpenPanel *panel=NSOpenPanel.openPanel;
    panel.allowedContentTypes=@[UTTypeJSON];
    panel.allowsMultipleSelection=NO;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result){
        if(result!=NSModalResponseOK)return;
        NSNumber *size=nil;
        [panel.URL getResourceValue:&size forKey:NSURLFileSizeKey error:nil];
        NSString *text=size && size.longLongValue<=100000 ? [NSString stringWithContentsOfURL:panel.URL encoding:NSUTF8StringEncoding error:nil] : nil;
        if(text) [self send:@{@"type":@"file",@"text":text}];
        else [self send:@{@"type":@"error",@"message":@"无法读取节奏文件，请选择小于 100 KB 的 JSON 文件"}];
    }];
}
- (void)userContentController:(WKUserContentController*)controller didReceiveScriptMessage:(WKScriptMessage*)message {
    if(!_timer || !message.frameInfo.mainFrame || ![message.body isKindOfClass:NSDictionary.class])return;
    NSDictionary *d=message.body;
    NSString *type=d[@"type"];
    if(![type isKindOfClass:NSString.class])return;
    if([type isEqualToString:@"ready"]){
        _ready=YES;
        [self resetEditor];
        [self refresh];
    } else if(_controller && [type isEqualToString:@"gesture"] && tr808::Kit::number(d[@"id"],0,tr808::Knobs-1) && tr808::Kit::number(d[@"begin"],0,1)){
        const unsigned i=[d[@"id"] unsignedIntValue];
        if([d[@"begin"] boolValue]){
            if(!_editing[i]) _controller->begin(i);
            _editing[i]=INFINITY;
        }else if(_editing[i]){
            _controller->end(i);
            _editing[i]=0;
        }
    } else if([type isEqualToString:@"kit"]) [self loadKit:d[@"kit"]];
    else if([type isEqualToString:@"hit"] && tr808::Kit::number(d[@"voice"],0,15) && tr808::Kit::number(d[@"velocity"],0,2,false)){
        _session->strikes[[d[@"voice"] intValue]]=[d[@"velocity"] floatValue];
    } else if([type isEqualToString:@"play"] && tr808::Kit::number(d[@"playing"],0,1)){
        _session->play=[d[@"playing"] boolValue];
    } else if([type isEqualToString:@"power"] && tr808::Kit::number(d[@"on"],0,1)){
        _session->power=[d[@"on"] boolValue];
        if(!_session->power.load())_session->play=false;
        if(_controller)_controller->dirty();
    } else if(_controller && [type isEqualToString:@"sync"] && tr808::Kit::number(d[@"sync"],0,1)){
        _session->play=false;
        [self edit:tr808::Sync value:[d[@"sync"] boolValue] ? 1.f : 0.f];
        [self resetEditor];
    } else if([type isEqualToString:@"save"]) [self save:d[@"name"] data:d[@"base64"]];
    else if([type isEqualToString:@"open"]) [self open];
    if(self.action)self.action(d);
}
@end
