import sys,glob,os
from PIL import Image,ImageDraw
d,out,a,b=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]);ids=sorted({f[:-6] for f in glob.glob(d+'/*.png')})[a:b]
w,h=273,280;cols=2;W=Image.new('RGB',(cols*3*w,((len(ids)+cols-1)//cols)*h));D=ImageDraw.Draw(W)
for i,x in enumerate(ids):
  for n in range(3):W.paste(Image.open(f'{x}-{n}.png').convert('RGB').resize((w,h)),(((i%cols)*3+n)*w,(i//cols)*h))
  D.text(((i%cols)*3*w+6,(i//cols)*h+4),os.path.basename(x),fill='white')
W.save(out)
