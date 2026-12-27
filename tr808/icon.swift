import AppKit
import Foundation

let space=CGColorSpaceCreateDeviceRGB()
func gray(_ v:CGFloat)->CGColor {CGColor(red:v,green:v,blue:v,alpha:1)}
func draw(size:Int)->Data {
    let c=CGContext(data:nil,width:size,height:size,bitsPerComponent:8,bytesPerRow:0,space:space,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.scaleBy(x:CGFloat(size)/1024,y:CGFloat(size)/1024)
    func rect(_ x:CGFloat,_ y:CGFloat,_ w:CGFloat,_ h:CGFloat,_ r:CGFloat)->CGPath{
        CGPath(roundedRect:CGRect(x:x,y:y,width:w,height:h),cornerWidth:r,cornerHeight:r,transform:nil)
    }
    func grad(_ path:CGPath,_ values:[CGFloat],_ top:CGFloat,_ bottom:CGFloat){
        c.saveGState()
        c.addPath(path);c.clip()
        let g=CGGradient(colorsSpace:space,colors:values.map(gray) as CFArray,locations:nil)!
        c.drawLinearGradient(g,start:CGPoint(x:512,y:top),end:CGPoint(x:512,y:bottom),options:[.drawsAfterEndLocation,.drawsBeforeStartLocation])
        c.restoreGState()
    }
    func fill(_ p:CGPath,_ col:CGColor){
        c.addPath(p);c.setFillColor(col);c.fillPath()
    }
    let tile=rect(96,96,832,832,182)
    c.saveGState()
    c.setShadow(offset:CGSize(width:0,height:-16),blur:28,color:gray(0).copy(alpha:0.42))
    fill(tile,gray(0.1));c.restoreGState()
    grad(tile,[0.52,0.14,0.105,0.035],929,98)
    grad(rect(101,103,822,817,177),[0.222,0.151,0.093],925,98)
    func rgb(_ hex:Int, _ gain:CGFloat = 1)->CGColor {
        CGColor(red:CGFloat(hex>>16)*gain/255,green:CGFloat(hex>>8&255)*gain/255,blue:CGFloat(hex&255)*gain/255,alpha:1)
    }
    let palette=[0xff3523,0xff8115,0xffcc24,0xf8f2d9]
    for (idx,col) in palette.enumerated() {
        let x=CGFloat(182+idx*169)
        fill(rect(x-9,262,171,414,28),gray(0.035))
        fill(rect(x,276,153,392,19),rgb(col,0.44))
        fill(rect(x,302,153,365,19),rgb(col,0.80))
        fill(rect(x+6,322,141,344,16),rgb(col))
        fill(rect(x+9,645,135,15,6),gray(1).copy(alpha:0.4)!)
        func lens(_ r:CGFloat)->CGPath {
            CGPath(ellipseIn:CGRect(x:x+76.5-r,y:578-r,width:2*r,height:2*r),transform:nil)
        }
        fill(lens(29),gray(0.08))
        fill(lens(22),idx==0 ? rgb(0xff2410) : rgb(0x611d18))
        if idx==0 {
            c.saveGState()
            c.setShadow(offset:.zero,blur:42,color:rgb(0xff2106))
            fill(lens(18),rgb(0xffb944));c.restoreGState()
            fill(lens(10),rgb(0xfff9de))
        }
        fill(rect(x+4,732,145,21,4),rgb(col))
    }
    let image=c.makeImage()!
    return NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:])!
}
let dir=URL(fileURLWithPath:".build/808/AppIcon.iconset",isDirectory:true)
try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
for n in [16,32,128,256,512]{
    for scale in [1,2]{
        let name="icon_\(n)x\(n)"+(scale==1 ? "":"@2x")+".png"
        try draw(size:n*scale).write(to:dir.appendingPathComponent(name))
    }
}
func chunk(_ key:String,_ data:Data) -> Data {
    var size=UInt32(data.count+8).bigEndian
    var out=Data(key.utf8)
    withUnsafeBytes(of:&size){out.append(contentsOf:$0)}
    out.append(data)
    return out
}
var parts=Data()
for (tag,n,retina) in [("ic11",16,true),("ic12",32,true),("ic07",128,false),("ic08",256,false),("ic09",512,false),("ic13",128,true),("ic14",256,true),("ic10",512,true)]{
    let f=dir.appendingPathComponent("icon_\(n)x\(n)"+(retina ? "@2x":"")+".png")
    try parts.append(chunk(tag,Data(contentsOf:f)))
}
try chunk("icns",parts).write(to:URL(fileURLWithPath:"tr808/assets/AppIcon.icns"))
