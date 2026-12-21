package main
import (
 "bytes"
 "image"
 "image/color"
 "image/jpeg"
 "image/png"
 "testing"
)
func fixture(t *testing.T,w,h int) []byte {
 t.Helper()
 img:=image.NewRGBA(image.Rect(0,0,w,h))
 for y:=0;y<h;y++ {for x:=0;x<w;x++ {img.Set(x,y,color.RGBA{uint8(x*17+y),uint8(y*31+x),uint8(x*y),255})}}
 var b bytes.Buffer
 if err:=jpeg.Encode(&b,img,&jpeg.Options{Quality:75});err!=nil {t.Fatal(err)}
 return b.Bytes()
}
func segment(marker byte,payload []byte) []byte {
 n:=len(payload)+2
 return append([]byte{255,marker,byte(n>>8),byte(n)},payload...)
}
func TestFreshPixelsStripMetadata(t *testing.T){
 src:=fixture(t,128,128)
 secret:=[]byte("GD_SYNTHETIC_GPS_AND_COMMENT")
 tagged:=append([]byte{255,216},segment(225,append([]byte("Exif\x00\x00"),secret...))...)
 tagged=append(tagged,segment(254,secret)...)
 tagged=append(tagged,src[2:]...)
 // Trailing bytes after first EOI, followed by another EOI.
 tagged=append(tagged,secret...)
 tagged=append(tagged,255,217)
 out,err:=sanitize(tagged)
 if err!=nil {t.Fatal(err)}
 if bytes.Contains(out,secret)||bytes.Contains(out,[]byte("Exif")) {t.Fatal("metadata retained")}
 cfg,err:=jpeg.DecodeConfig(bytes.NewReader(out))
 if err!=nil||cfg.Width!=128||cfg.Height!=128||len(out)>maxBytes {t.Fatal("bad output")}
 if _,err:=jpeg.Decode(bytes.NewReader(out));err!=nil {t.Fatal(err)}
}
func TestRejectInvalid(t *testing.T){
 src:=fixture(t,32,32)
 var p bytes.Buffer
 if err:=png.Encode(&p,image.NewRGBA(image.Rect(0,0,8,8)));err!=nil {t.Fatal(err)}
 oversized:=append([]byte{255,216,255},make([]byte,maxBytes)...)
 oversized=append(oversized,255,217)
 for name,b:=range map[string][]byte{"empty":nil,"png":p.Bytes(),"oversize":oversized,"non-square":fixture(t,32,31),"wide":fixture(t,513,513),"truncated":append(append([]byte{},src[:len(src)/2]...),255,217),"fake":{255,216,255,0,255,217}} {
  t.Run(name,func(t *testing.T){if _,err:=sanitize(b);err==nil{t.Fatal("invalid input accepted")}})
 }
}
func TestMaxSquare(t *testing.T){
 out,err:=sanitize(fixture(t,512,512))
 if err!=nil||len(out)>maxBytes {t.Fatal("max square failed",err)}
}
