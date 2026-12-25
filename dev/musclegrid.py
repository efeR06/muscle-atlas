import sys,glob,os
from PIL import Image,ImageDraw
f=sorted(glob.glob(sys.argv[1]+'/*.png'));w,h=164,172;W=Image.new('RGB',(10*w,((len(f)+9)//10)*h));D=ImageDraw.Draw(W)
for i,x in enumerate(f):W.paste(Image.open(x).convert('RGB').resize((w,h)),((i%10)*w,i//10*h));D.text(((i%10)*w+4,i//10*h+2),os.path.basename(x)[:-4],fill='white')
W.save(sys.argv[2])
