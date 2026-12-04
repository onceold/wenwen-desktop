"""Bake the fox's expressive loops from the two 2x2 source sheets.

Run with Pillow and NumPy. All rig coordinates are in a 200-unit cell.
The desktop only decodes the resulting atlases; it needs no Python runtime.
"""
import json
import math
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ART = Path(__file__).resolve().parent
OUT = ART.parents[1] / "apps/desktop/renderer"
SIZE = 320
UNIT = SIZE / 200
ALPHA = Image.Resampling.LANCZOS


def sheet(name):
    im = Image.open(ART / name).convert("RGBA")
    w, h = im.width // 2, im.height // 2
    return [im.crop((i%2*w,i//2*h,(i%2+1)*w,(i//2+1)*h)).resize((SIZE,SIZE), ALPHA)
            for i in range(4)]


def translate(im, x, y):
    dst = Image.new("RGBA", im.size)
    dst.alpha_composite(im, (round(x*UNIT),round(y*UNIT)))
    return dst


def cleaned(im):
    # Remove low-alpha matte left by the sprite generator.
    im.putalpha(im.getchannel("A").point(lambda a: max(0,min(255,(a-20)*255/235))))
    return im


def detach_tail(im, seed):
    rgba = np.asarray(im).astype(float)
    r,g,b,a = rgba.transpose(2,0,1)
    # The blue rim also touches the scarf and paws. Limit the flood to
    # the tail side of the silhouette before expanding the matte edge.
    aperture = Image.new("L",im.size)
    if seed[0] > 100:
        contour=[(109,105),(122,85),(199,71),(199,191),(114,184),
                 (110,175),(112,162),(112,149),(108,130)]
    else:
        contour=[(0,65),(79,65),(87,105),(93,129),(88,150),
                 (84,167),(83,179),(76,189),(0,191)]
    ImageDraw.Draw(aperture).polygon([(round(x*UNIT),round(y*UNIT)) for x,y in contour],fill=255)
    blue = Image.fromarray(np.uint8((b-r>62)&(b-g>24)&(a>15)&(np.asarray(aperture)>0))*255).copy()
    ImageDraw.floodfill(blue,tuple(round(v*UNIT) for v in seed),127)
    mask = Image.fromarray(np.uint8(np.asarray(blue)==127)*255).filter(ImageFilter.MaxFilter(5))
    tail = Image.new("RGBA",im.size)
    tail.paste(im,mask=mask)
    body = im.copy()
    body.paste((0,0,0,0),(0,0,SIZE,SIZE),mask)
    return body,tail


# Ordered landmarks: tall ear, folded ear, left/right eyes, nose, cheeks,
# chin, forepaws, hips, left/right toes, and tail. Eye / hip / tail also
# register the live inter-action compositor.
rigs = {
 "front":[(34,11),(115,32),(55,90),(90,97),(72,98),(12,94),(122,108),(70,126),(46,155),(77,157),(77,157),(43,182),(87,183),(166,106)],
 "left":[(57,8),(117,20),(42,74),(65,83),(46,83),(25,91),(105,99),(68,119),(46,147),(78,150),(77,155),(48,181),(94,182),(161,109)],
 "right":[(52,15),(120,23),(104,82),(132,74),(124,82),(52,99),(144,86),(93,119),(67,146),(96,149),(87,155),(62,181),(108,182),(162,113)],
 "swayL":[(53,5),(114,30),(56,75),(93,90),(73,87),(21,83),(117,107),(75,121),(45,131),(92,153),(80,155),(55,182),(98,182),(169,124)],
 "swayR":[(72,17),(137,16),(119,86),(153,73),(139,88),(79,101),(173,88),(123,119),(115,146),(148,128),(122,151),(95,182),(141,182),(35,119)],
 "reach":[(47,44),(91,73),(50,115),(78,122),(61,123),(20,114),(111,132),(64,146),(38,170),(67,174),(122,123),(99,165),(140,166),(161,65)],
 "bow":[(34,66),(82,94),(34,137),(65,144),(49,146),(8,136),(102,149),(51,166),(12,174),(37,176),(128,107),(107,153),(154,167),(145,43)],
 "crouch":[(50,35),(92,57),(50,101),(78,108),(61,109),(20,102),(110,120),(63,138),(48,153),(72,155),(81,151),(60,171),(97,171),(157,109)],
 "leap":[(60,13),(104,30),(54,69),(80,75),(65,77),(26,72),(115,87),(69,101),(42,111),(65,120),(85,130),(46,145),(79,150),(155,97)],
}
widths = dict(front=116,left=88,right=91,swayL=100,swayR=100,reach=95,bow=96,crouch=91,leap=91)
look = sheet("look-and-sway.png")
sport = sheet("stretch-and-hop.png")
images = dict(zip(("left","right","swayL","swayR","reach","bow","crouch","leap"),
                  [cleaned(i) for i in look+sport]))
images["front"] = Image.open(OUT/"wenwen.png").convert("RGBA").resize((SIZE,SIZE),ALPHA)
images["swayL"], free_tail = detach_tail(images["swayL"],(165,125))
images["swayR"], _ = detach_tail(images["swayR"],(36,122))

# Feet remain on one floor line across gaze, swing, and bow poses. The hop
# atlas also has a common baseline, so only the flight trajectory lifts it.
offsets = dict(front=(0,0),left=(-7,1),right=(-14,1),swayL=(18,1),swayR=(-21,1),
               reach=(0,10),bow=(0,10),crouch=(-4,13),leap=(11,34))
for key,(dx,dy) in offsets.items():
    images[key] = translate(images[key],dx,dy)
    rigs[key] = np.array(rigs[key],dtype=float)+[dx,dy]


# Inverse landmark warp sampled on a regular grid. Soft constraints around
# the cell keep the surrounding transparent pixels stationary.
edge = np.array([[-18,-18],[100,-18],[218,-18],[-18,100],[218,100],
                 [-18,218],[100,218],[218,218]],dtype=float)
axis = np.linspace(0,200,41)
grid = np.stack(np.meshgrid(axis,axis),axis=-1).reshape(-1,2)
def kernel(a,b):
    d = ((a[:,None,:]-b[None,:,:])**2).sum(2)/10000
    return d*np.log(np.maximum(d,1e-12))


def warp(image,source,target):
    tgt = np.vstack([target,edge])
    diff = np.vstack([source-target,np.zeros_like(edge)])
    affine = np.column_stack((np.ones(len(tgt)),tgt/100))
    system = np.block([[kernel(tgt,tgt)+np.eye(len(tgt))*.001,affine],
                       [affine.T,np.zeros((3,3))]])
    coef = np.linalg.solve(system,np.vstack([diff,np.zeros((3,2))]))
    sample = np.column_stack((kernel(grid,tgt),np.ones(len(grid)),grid/100))
    nodes = ((grid + sample@coef)*UNIT).reshape(len(axis),len(axis),2)
    step = SIZE//(len(axis)-1)
    mesh = [((x*step,y*step,(x+1)*step,(y+1)*step),
             tuple(nodes[[y,y+1,y+1,y],[x,x,x+1,x+1]].ravel()))
            for y in range(len(axis)-1) for x in range(len(axis)-1)]
    return image.transform(image.size,Image.Transform.MESH,mesh,Image.Resampling.BILINEAR)


def smooth(t):
    return t*t*(3-2*t)


def sample_at(array,x,y):
    h,w=array.shape[:2]
    x=np.clip(x,0,w-1.001); y=np.clip(y,0,h-1.001)
    ix=x.astype(int);iy=y.astype(int)
    dx=(x-ix)[...,None];dy=(y-iy)[...,None]
    return ((1-dy)*((1-dx)*array[iy,ix]+dx*array[iy,ix+1])
            +dy*((1-dx)*array[iy+1,ix]+dx*array[iy+1,ix+1]))


def average(a,r):
    padded=np.pad(a,((r+1,r),(r+1,r)),mode="edge")
    integral=padded.cumsum(0).cumsum(1)
    k=2*r+1
    return (integral[k:,k:]-integral[k:,:-k]-integral[:-k,k:]+integral[:-k,:-k])/(k*k)


def registration(source,dest):
    # Refine the landmark registration at scarf edges, ears and the fur
    # outline. A coarse-to-fine local least-squares solve is bake-time only.
    def features(im,n):
        rgba=np.asarray(im.resize((n,n),ALPHA)).astype(float)/255
        a=rgba[:,:,3]
        return np.stack([a,(rgba[:,:,0]-.5)*a,(rgba[:,:,2]-.5)*a],axis=2)
    flow=None
    for n in (40,80,160,SIZE):
        a=features(source,n);b=features(dest,n)
        yy,xx=np.indices((n,n))
        if flow is None:flow=np.zeros((n,n,2))
        else:flow=2*sample_at(flow,xx/2,yy/2)
        gy,gx=np.gradient(b,axis=(0,1))
        for _ in range(5):
            x=xx+flow[:,:,0];y=yy+flow[:,:,1]
            delta=a-sample_at(b,x,y)
            dx=sample_at(gx,x,y);dy=sample_at(gy,x,y)
            def prod(u,v):return average((u*v).sum(2),3)
            aa=prod(dx,dx)+.00012;ab=prod(dx,dy);bb=prod(dy,dy)+.00012
            px=prod(delta,dx);py=prod(delta,dy);det=aa*bb-ab*ab
            for k,step in enumerate(((bb*px-ab*py)/det,(aa*py-ab*px)/det)):
                flow[:,:,k]=average(flow[:,:,k]+np.clip(step,-1.3,1.3),2)
    return np.clip(flow,-24,24)


@lru_cache(maxsize=6)
def residuals(a,b,body_only):
    ids=slice(None,-1) if body_only else slice(None)
    mid=(rigs[a][ids]+rigs[b][ids])/2
    one=warp(images[a],rigs[a][ids],mid)
    two=warp(images[b],rigs[b][ids],mid)
    return registration(two,one),registration(one,two)


def displace(im,flow,amount):
    y,x=np.indices((SIZE,SIZE))
    rgba=np.asarray(im.convert("RGBa"),dtype=float)
    result=sample_at(rgba,x+flow[:,:,0]*amount,y+flow[:,:,1]*amount)
    return Image.fromarray(np.uint8(np.clip(result,0,255)),"RGBa")


def morph(a,b,t,body_only=False):
    src,dst = rigs[a],rigs[b]
    mid = src*(1-t)+dst*t
    if t==0: frame=images[a].copy()
    elif t==1: frame=images[b].copy()
    else:
        ids = slice(None,-1) if body_only else slice(None)
        first=warp(images[a],src[ids],mid[ids])
        second=warp(images[b],dst[ids],mid[ids])
        f1,f2=residuals(a,b,body_only)
        mix=smooth(np.clip((t-.34)/.32,0,1))
        frame=Image.blend(displace(first,f1,t),displace(second,f2,1-t),mix).convert("RGBA")
    eyes=mid[2:4].mean(0)
    return frame,[*eyes,widths[a]*(1-t)+widths[b]*t,*mid[10],*mid[-1]]


manifest={}
def write(name,frames):
    cols=5
    atlas=Image.new("RGBA",(cols*SIZE,math.ceil(len(frames)/cols)*SIZE))
    for i,(image,_) in enumerate(frames):
        atlas.paste(image,((i%cols)*SIZE,(i//cols)*SIZE))
    atlas.save(OUT/("expression-"+name+".webp"),"WEBP",quality=91,method=5,exact=True)
    manifest[name]=[list(np.round(points,2)) for _,points in frames]


def bake():
    # The eye patch keeps the sitting silhouette entirely stationary. Upper
    # and lower lid contours meet before the closed drawing takes over.
    shut=Image.open(OUT/"wenwen-rest.png").convert("RGBA").resize((SIZE,SIZE),ALPHA)
    open_eye=images["front"]
    normal=morph("front","front",0)[1]
    frames=[]
    for t in np.linspace(0,1,9):
        frame=open_eye.copy()
        for left,top,right,bottom,lid in [(47,79,64,102,94),(82,86,99,108,99)]:
            box=tuple(round(v*UNIT) for v in (left,top,right,bottom))
            eye=open_eye.crop(box);w,h=eye.size
            skin=np.asarray(shut.crop(box)).copy()
            # Reconstruct the fur behind the narrow ink stroke, sampling the
            # same cheek immediately above and below the resting lid.
            center=round(lid*UNIT)-box[1];lo=max(0,center-7);hi=min(h-1,center+7)
            for row in range(lo+1,hi):
                u=(row-lo)/(hi-lo)
                skin[row]=skin[lo]*(1-u)+skin[hi]*u
            clean=Image.fromarray(skin)
            compressed=max(1,round(h*(1-.95*t)))
            clean.paste(eye.resize((w,compressed),ALPHA),(0,round(center*(1-compressed/h))))
            patch=Image.blend(clean,shut.crop(box),smooth(np.clip((t-.68)/.32,0,1)))
            frame.paste(patch,box[:2])
        frames.append((frame,normal))
    write("blink",frames)
    write("gaze",[morph("left","front",t) for t in np.linspace(0,1,13)]
          +[morph("front","right",t) for t in np.linspace(0,1,13)[1:]])
    write("stretch",[morph("reach","bow",t) for t in np.linspace(0,1,21)])
    write("hop",[morph("crouch","leap",t) for t in np.linspace(0,1,15)])
    # Build one oscillation. The tail passes behind the torso and arrives a
    # little after the shoulders; it is never dissolved through the face.
    frames=[]
    for i in range(48):
        phase=2*math.pi*i/48
        t=(1-math.cos(phase))/2
        body,points=morph("swayL","swayR",t,True)
        projection=math.cos(phase-.38)
        root_x=99+22*projection
        tail=Image.new("RGBA",(SIZE,SIZE))
        scaled=free_tail.resize((max(1,round(SIZE*abs(projection)*.94)),SIZE),ALPHA)
        if projection<0:scaled=scaled.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        anchor=(112/200 if projection>=0 else 1-112/200)*scaled.width
        tail.alpha_composite(scaled,(round(root_x*UNIT-anchor),round(UNIT*(1+4*math.sin(phase-.38)))))
        tail.alpha_composite(body)
        points[-2:] = [root_x+55*projection,127+4*math.sin(phase-.38)]
        frames.append((tail,points))
    write("sway",frames)
    (OUT/"expression-frames.js").write_text("const expressionFrames = "+json.dumps(manifest,separators=(",",":"))+";\n",encoding="utf-8")


if __name__=="__main__":
    bake()
