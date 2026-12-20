#pragma once
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include "Realtime.hpp"

// The view drives native parameters. It never runs an AudioContext inside the host.
@interface JPModelDPanel : NSView <WKScriptMessageHandler,WKNavigationDelegate>
@property(nonatomic,strong,readonly) WKWebView *web;
@property(nonatomic,copy) void(^action)(NSDictionary *message);
@property(nonatomic,copy) void(^automate)(int index,float value,int phase);
@property(nonatomic,readonly) BOOL ready;
- (instancetype)initWithFrame:(NSRect)rect session:(std::shared_ptr<modeld::Session>)session plugin:(BOOL)plugin page:(NSURL *)url;
- (void)send:(NSDictionary *)data;
- (void)closePanel;
@end
