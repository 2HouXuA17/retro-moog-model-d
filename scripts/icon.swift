import AppKit
import Foundation

let space=CGColorSpaceCreateDeviceRGB()
func gray(_ v:CGFloat)->CGColor {CGColor(red:v,green:v,blue:v,alpha:1)}
let center=CGPoint(x:512,y:529)
func draw(size:Int)->Data {
    let c=CGContext(data:nil,width:size,height:size,bitsPerComponent:8,bytesPerRow:0,space:space,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.scaleBy(x:CGFloat(size)/1024,y:CGFloat(size)/1024)
    func disc(_ r:CGFloat)->CGPath {
        CGPath(ellipseIn:CGRect(x:center.x-r,y:center.y-r,width:r*2,height:r*2),transform:nil)
    }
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
    let orange=CGColor(red:1,green:0.45,blue:0.077,alpha:1)
    let tile=rect(96,96,832,832,182)
    c.saveGState()
    c.setShadow(offset:CGSize(width:0,height:-16),blur:28,color:gray(0).copy(alpha:0.42))
    fill(tile,gray(0.1));c.restoreGState()
    grad(tile,[0.52,0.14,0.105,0.035],929,98)
    grad(rect(101,103,822,817,177),[0.222,0.151,0.093],925,98)
    c.setLineCap(.round)
    func polar(_ r:CGFloat,_ a:CGFloat)->CGPoint{CGPoint(x:center.x+r*sin(a),y:center.y+r*cos(a))}
    for j in 0...20 {
        let a=CGFloat(j-10)*CGFloat.pi*0.079
        let color=(j==13) ? orange : gray(j%2==0 ? 0.94:0.65)
        c.setStrokeColor(color);c.setLineWidth(j%2==0 ? 12:7)
        c.move(to:polar(302,a));c.addLine(to:polar(j%2==0 ? 353:330,a));c.strokePath()
    }
    c.saveGState()
    c.setShadow(offset:CGSize(width:4,height:-38),blur:39,color:gray(0).copy(alpha:0.92))
    fill(disc(270),gray(0.045));c.restoreGState()
    grad(disc(272),[0.52,0.23,0.068,0.11],804,240)
    grad(disc(266),[0.12,0.045,0.08],801,243)
    for j in 0..<54 {
        let a=CGFloat(j)*CGFloat.pi/27
        c.setLineWidth(13);c.setStrokeColor(gray(0.155+0.09*cos(a+0.4)))
        c.move(to:polar(218,a));c.addLine(to:polar(246,a));c.strokePath()
    }
    grad(disc(227),[0.32,0.072,0.05],750,400)
    grad(disc(208),[0.012,0.09,0.25],737,310)
    grad(disc(191),[0.99,0.27,0.66,0.17,0.92],716,337)
    fill(disc(184),gray(0.18))
    for i in 0..<1600 {
        let a=CGFloat(i)*CGFloat.pi/800
        let g=0.68+0.14*cos(2*a+1.35)+0.06*cos(6*a-0.34)+0.06*cos(4*a+0.2)
        c.move(to:center);c.addLine(to:polar(181,a));c.addLine(to:polar(181,a+0.006))
        c.setFillColor(gray(g));c.fillPath()
    }
    if size>=128 {
        c.setLineWidth(0.65)
        c.setStrokeColor(gray(1).copy(alpha:0.22)!)
        for i in stride(from:4,through:181,by:3){c.addPath(disc(CGFloat(i)));c.strokePath()}
    }
    c.setLineWidth(25);c.setStrokeColor(orange)
    c.move(to:polar(208,0.744));c.addLine(to:polar(256,0.744));c.strokePath()
    fill(rect(449,195,126,21,10),orange)
    let image=c.makeImage()!
    return NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:])!
}
let dir=URL(fileURLWithPath:".build/AppIcon.iconset",isDirectory:true)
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
try chunk("icns",parts).write(to:URL(fileURLWithPath:"assets/AppIcon.icns"))
