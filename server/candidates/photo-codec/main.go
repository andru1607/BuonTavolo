// Candidate: single-shot JPEG sanitizer, standard library only. Never deploy without sandbox review.
package main

import (
 "bytes"
 "errors"
 "image"
 "image/draw"
 "image/jpeg"
 "io"
 "os"
)

const maxBytes = 200000
const maxSide = 512

func sanitize(src []byte) ([]byte,error) {
 if len(src)<5 || len(src)>maxBytes || !bytes.HasPrefix(src,[]byte{255,216,255}) || !bytes.HasSuffix(src,[]byte{255,217}) {
  return nil,errors.New("invalid JPEG envelope")
 }
 cfg,err:=jpeg.DecodeConfig(bytes.NewReader(src))
 if err!=nil || cfg.Width<1 || cfg.Width>maxSide || cfg.Width!=cfg.Height {
  return nil,errors.New("invalid dimensions")
 }
 img,err:=jpeg.Decode(bytes.NewReader(src))
 if err!=nil || img.Bounds().Dx()!=cfg.Width || img.Bounds().Dy()!=cfg.Height {
  return nil,errors.New("invalid JPEG")
 }
 // Fresh pixels only: no source metadata, thumbnails, comments or appended bytes.
 clean:=image.NewRGBA(image.Rect(0,0,cfg.Width,cfg.Height))
 draw.Draw(clean,clean.Bounds(),img,img.Bounds().Min,draw.Src)
 for _,q:=range []int{85,70,55,40,30} {
  var out bytes.Buffer
  if err:=jpeg.Encode(&out,clean,&jpeg.Options{Quality:q});err!=nil {return nil,err}
  if out.Len()<=maxBytes {return out.Bytes(),nil}
 }
 return nil,errors.New("output too large")
}
func main(){
 src,err:=io.ReadAll(io.LimitReader(os.Stdin,maxBytes+1))
 if err!=nil {os.Exit(1)}
 out,err:=sanitize(src)
 if err!=nil {os.Exit(1)}
 if _,err=os.Stdout.Write(out);err!=nil {os.Exit(1)}
}
