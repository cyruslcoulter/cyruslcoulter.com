"""python tools/studio_maps.py /path/to/basisu, from office/."""
import sys,subprocess,tempfile
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
def export(name,*rgb):
    with tempfile.TemporaryDirectory() as d:
        f=Path(d)/'texture.png'
        Image.fromarray(np.clip(np.stack(rgb,-1)*255,0,255).astype('uint8')).save(f)
        subprocess.run([sys.argv[1],'-ktx2','-uastc','-mipmap','-linear','-file',str(f),'-output_file','assets/textures/studio_'+name+'.ktx2'],check=True)
rng=np.random.default_rng(3)
noise=rng.normal(size=(512,512))
height=gaussian_filter(noise,1.1,mode='wrap')*.19
x,y=np.gradient(height,.488)
n=np.sqrt(1+x*x+y*y)
export('stipple',.5+x/n*.5,.5+y/n*.5,.5+.5/n)
export('coat',1-abs(height),.45+noise*.018,np.zeros_like(noise))
# Orthographic bake onto the steel tray and motherboard, 2048 texels/metre.
y,x=np.indices((1024,1024))/2.048
x=(x+250)%500-250
ao=np.ones_like(x)
for a,b,w,h in [(0,102,220,10),(194,274,19,166),(182,340,32,67),(67,338,68,62),(63,215,154,21),(62,467,135,15),(0,493,225,10),(-218,253,12,227),(209,250,10,230)]:
    radius=np.hypot(np.maximum(0,abs(x-a)-w),np.maximum(0,abs(y-b)-h))
    ao*=1-.63*np.exp(-radius/17)
export('tray',ao,.51+rng.normal(0,.011,x.shape),np.zeros_like(ao))

