import sys,re,math
from PIL import Image,ImageDraw,ImageFont,ImageFilter
S=sys.argv[1]; out=sys.argv[2]
P={m[0]:(float(m[1]),float(m[2])) for m in re.findall(r'LBL (\w+) \(([-\d.]+), ([-\d.]+)\)',open(S+'/a.log').read())}
im=Image.open(S+'/out/geral1.png').convert('RGB'); W,H=im.size
F='C:/Windows/Fonts/'
def f(n,s): return ImageFont.truetype(F+n,s)
ink=(66,42,24); gold=(176,132,62); par=(247,236,210)
ov=Image.new('RGBA',im.size,(0,0,0,0)); d=ImageDraw.Draw(ov)
def tag(key,title,sub,dx,dy,new=False):
    x,y=P[key]; ft=f('georgiab.ttf',50); fs=f('georgiai.ttf',32)
    w=max(d.textlength(title,ft),d.textlength(sub,fs))+72; h=118
    cx,cy=x+dx,y+dy; b=[cx-w/2,cy-h/2,cx+w/2,cy+h/2]
    d.line([(x,y),(cx,cy)],fill=par+(255,),width=7); d.ellipse([x-13,y-13,x+13,y+13],fill=par+(255,),outline=ink+(255,),width=4)
    d.rounded_rectangle([b[0]+6,b[1]+9,b[2]+6,b[3]+9],26,fill=(20,30,10,90))
    d.rounded_rectangle(b,26,fill=par+(246,),outline=(gold if not new else (92,132,150))+(255,),width=6)
    d.text((cx,cy-24),title,ink,ft,anchor='mm'); d.text((cx,cy+28),sub,(120,84,48) if not new else (52,98,120),fs,anchor='mm')
tag('casa','Mansão','como já está',-250,-190)
tag('sede','Escritório','como já está',190,-210)
tag('cachoeira','Cachoeira','do mapa de teste',330,-190)
tag('rio','Rio','contorna a mansão',-290,-110)
tag('mirante','Mirante','ideia nova',400,70,True)
tag('ponte','Ponte de pedra','ideia nova',330,300,True)
tag('lago','Lago e píer','ideia nova',330,90,True)
tag('portal','Entrada','ideia nova',150,-190,True)
im=Image.alpha_composite(im.convert('RGBA'),ov).convert('RGB')
# parchment frame with a soft edge
m=90
pap=Image.new('RGB',im.size,(240,226,194)); mask=Image.new('L',im.size,0)
ImageDraw.Draw(mask).rounded_rectangle([m,m,W-m,H-m],40,fill=255); mask=mask.filter(ImageFilter.GaussianBlur(14))
im=Image.composite(im,pap,mask); d=ImageDraw.Draw(im)
d.rounded_rectangle([44,44,W-44,H-44],46,outline=gold,width=7); d.rounded_rectangle([62,62,W-62,H-62],38,outline=ink,width=2)
# title
t='Nosso Mundo'; ft=f('georgiab.ttf',92); fs=f('georgiai.ttf',38); s='AI Mansion · esboço do mapa principal'
w=max(d.textlength(t,ft),d.textlength(s,fs))+120
x0,y0=130,H-130-210
d.rounded_rectangle([x0,y0,x0+w,y0+210],34,fill=par,outline=gold,width=7)
d.text((x0+w/2,y0+82),t,ink,ft,anchor='mm'); d.text((x0+w/2,y0+162),s,(120,84,48),fs,anchor='mm')
# compass: north is -Z; camera yaw 24, pitch 48
cx,cy=W-290,H-300; R=115
d.ellipse([cx-R-32,cy-R-32,cx+R+32,cy+R+32],fill=par,outline=gold,width=7)
y=math.radians(24); k=math.sin(math.radians(48))
def pr(a): # a: compass bearing, x east, z south
    X,Z=math.sin(a),-math.cos(a); return (X*math.cos(y)-Z*math.sin(y), (X*math.sin(y)+Z*math.cos(y))*k)
for i,n in enumerate(['N','L','S','O']):
    a=math.pi/2*i; u=pr(a); v=pr(a+math.pi/2)
    tip=(cx+u[0]*R*.78,cy+u[1]*R*.78)
    for sg,c in ((1,(168,52,40) if n=='N' else ink),(-1,(206,110,90) if n=='N' else (170,140,100))):
        d.polygon([tip,(cx,cy),(cx+v[0]*20*sg,cy+v[1]*20*sg)],fill=c)
    d.text((cx+u[0]*R*1.05,cy+u[1]*R*1.05),n,ink,f('georgiab.ttf',36),anchor='mm')
im.save(out+'/mapa-do-nosso-mundo.jpg',quality=92)
Image.open(S+'/out/norte1.png').convert('RGB').resize((1920,1200),Image.LANCZOS).save(out+'/detalhe-cachoeira.jpg',quality=90)
im.resize((1600,1000),Image.LANCZOS).save(S+'/out/prev.jpg')
