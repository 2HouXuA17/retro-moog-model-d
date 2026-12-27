#pragma once
#import <Foundation/Foundation.h>
#include "Session.hpp"

namespace tr808 {
// Canonical JSON shared by the WebKit editor and VST state chunk. Validate
// into a temporary object so a corrupt project never partially changes sound.
struct Kit {
    Pattern pattern;
    std::string name;
    float params[Knobs]{};

    static bool array(id value, NSUInteger size){
        return [value isKindOfClass:NSArray.class] && [value count]==size;
    }
    static bool number(id value, double min, double max, bool integer=true){
        if(![value isKindOfClass:NSNumber.class]) return false;
        const double n=[value doubleValue];
        return n>=min && n<=max && (!integer || std::floor(n)==n);
    }
    bool decode(NSDictionary *kit){
        if(![kit isKindOfClass:NSDictionary.class] ||
            ![kit[@"name"] isKindOfClass:NSString.class] || [kit[@"name"] length]>64 ||
            ![[kit[@"name"] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet] length] ||
            !number(kit[@"bpm"],40,250) || !number(kit[@"swing"],50,75) ||
            !number(kit[@"mode"],0,2) || !number(kit[@"variants"],0,31) ||
            !number(kit[@"mute"],0,2047) || !array(kit[@"params"],Knobs) ||
            !array(kit[@"patterns"],2)) return false;
        name=[kit[@"name"] UTF8String];
        pattern.bpm=[kit[@"bpm"] intValue];
        pattern.swing=[kit[@"swing"] intValue];
        pattern.mode=[kit[@"mode"] intValue];
        pattern.variants=[kit[@"variants"] intValue];
        pattern.mute=[kit[@"mute"] intValue];
        for(unsigned i=0;i<Knobs;i++){
            NSNumber *v=kit[@"params"][i];
            if(!number(v,0,1,false))return false;
            params[i]=v.floatValue;
        }
        for(int b=0;b<2;b++){
            NSArray *bank=kit[@"patterns"][b];
            if(!array(bank,12))return false;
            for(int i=0;i<12;i++){
                if(!number(bank[i],0,65535))return false;
                pattern.bits[b][i]=[bank[i] unsignedShortValue];
            }
        }
        return true;
    }
    static NSDictionary *encode(const Session& s){
        const auto &p=s.pattern;
        NSMutableArray *params=[NSMutableArray array];
        for(unsigned i=0;i<Knobs;i++)[params addObject:@(s.params[i].load())];
        NSMutableArray *patterns=[NSMutableArray array];
        for(const auto& bank:p.bits){
            NSMutableArray *rows=[NSMutableArray array];
            for(auto bits:bank)[rows addObject:@(bits)];
            [patterns addObject:rows];
        }
        return @{@"name":@(s.name.c_str()), @"params":params, @"patterns":patterns,
                 @"bpm":@(p.bpm), @"swing":@(p.swing), @"mode":@(p.mode),
                 @"variants":@(p.variants), @"mute":@(p.mute)};
    }
};
} // namespace tr808
