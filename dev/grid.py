import sys,glob
from PIL import Image
f=sorted(glob.glob(sys.argv[1]+'/*.png'))[:8];W=Image.new('RGB',(4*400,2*790),'#444')
for i,x in enumerate(f):W.paste(Image.open(x).convert('RGB'),((i%4)*400,(i//4)*790))
W.save(sys.argv[2])
