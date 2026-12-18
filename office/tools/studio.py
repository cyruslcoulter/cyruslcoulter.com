"""Run blender -b -t 4 --python tools/studio.py. Dimensions in mm.
Drawing axes: viewer right, up, depth. Local origin is the desk centre at floor.
Separate subassemblies retain their design pivots after meshopt packing.
"""
import bpy,bmesh,os,sys,random,math
from math import sin,cos,pi
from mathutils import Vector,Matrix
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from model_props import mat,box_uv,finish,mesh_obj,empty,reset,OUT
random.seed(87)
R=random.uniform
def vec(p):return Vector((-p[0],-p[2],p[1]))*.001
def start(name):
    global batches,root
    reset();root=empty(name);batches={}
def batch(m,b=.65,parent=None):
    return batches.setdefault((m,b,parent),None) or new((m,b,parent))
def new(key):
    b=bmesh.new();batches[key]=b;return b
def block(m,x,y,z,w,h,d,b=.65,rot=0,parent=None):
    bm=batch(m,min(b,min(w,h,d)*.22),parent)
    vs=bmesh.ops.create_cube(bm,size=1)['verts']
    sc=Matrix.Diagonal(Vector([w*.001,d*.001,h*.001,1]))
    bmesh.ops.transform(bm,verts=vs,matrix=Matrix.Translation(vec((x,y,z)))@Matrix.Rotation(rot,4,'Z')@sc)
def rod(m,a,b,r,r2=None,n=16,bevel=0,parent=None):
    bm=batch(m,bevel,parent);v=vec(a);d=vec(b)-v
    pts=bmesh.ops.create_cone(bm,segments=n,radius1=r*.001,radius2=(r if r2==None else r2)*.001,depth=d.length,cap_ends=True)['verts']
    bmesh.ops.transform(bm,verts=pts,matrix=Matrix.Translation(v+d*.5)@Vector((0,0,1)).rotation_difference(d).to_matrix().to_4x4())
def ball(m,x,y,z,w,h,d):
    bm=batch(m,0)
    vs=bmesh.ops.create_uvsphere(bm,u_segments=24,v_segments=14,radius=1)['verts']
    bmesh.ops.transform(bm,verts=vs,matrix=Matrix.Translation(vec((x,y,z)))@Matrix.Diagonal(Vector([.0005*w,.0005*d,.0005*h,1])))
def curve(m,points,r,n=18):
    a,b,c,d=map(Vector,points)
    def bez(t):return a*(1-t)**3+b*3*t*(1-t)**2+c*3*t*t*(1-t)+d*t**3
    for j in range(n):rod(m,bez(j/n),bez((j+1)/n),r,n=8)
def print3(m,s,x,y,z,size,angle=0,italic=0,flat=False):
    font=bpy.data.curves.new('Stamp','FONT');font.body=s;font.align_x='CENTER';font.align_y='CENTER'
    font.shear=italic;font.size=size*.001;font.extrude=.00012;font.offset=.00012
    o=bpy.data.objects.new('Stamp',font);bpy.context.collection.objects.link(o)
    o.matrix_world=Matrix.Translation(vec((x,y,z)))@Matrix.Rotation(angle,4,'Y')@Matrix(((-1,0,0,0),(0,0,1,0),(0,1,0,0),(0,0,0,1)))
    if flat:o.matrix_world=Matrix.Translation(vec((x,y,z)))@Matrix.Rotation(pi,4,'Z')
    bpy.context.view_layer.update()
    me=bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    me.transform(o.matrix_world);batch(m,0).from_mesh(me)
    bpy.data.objects.remove(o,do_unlink=True)
def save(name):
    for (m,b,p),bm in batches.items():
        metal=1 if m in ['aluDark','brushed','chrome','metal','fins'] else 0
        obj=mesh_obj(m,bm,mat(m,(.05,)*3,.48,metal),p or root)
        box_uv(obj,0 if m.startswith('walnut') else None)
        finish(obj,b/1000,2)
        tri=obj.modifiers.new('Triangles','TRIANGULATE')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT,name+'.glb'),export_format='GLB',export_apply=True,export_normals=True,export_texcoords=True,export_tangents=True,export_yup=True,export_cameras=False,export_lights=False)
    print('FINISHED',name)

def desk():
    start('Desk 2')
    block('walnutDesk',0,714,0,3000,52,750,1)
    block('felt',130,742,-156,1030,4,365)
    for x in [-1380,1380]:
        for z in [-300,300]:block('powder',x,354,z,52,676,52)
        for y in [38,657]:block('powder',x,y,0,52,46,650)
        for z in [-292,292]:block('rubber',x,14,z,44,8,48)
    block('powder',0,650,257,2730,36,44)
    block('aluDark',0,575,228,2590,4,181)
    for z in [140,315]:block('aluDark',0,606,z,2590,66,4)
    for i in range(28):block('plastic',1233,36+i*21,269,54,18,42)
    for i in range(6):curve('braid',[(1450-i*13,766,335),(1510,689,480),(1244,638,399),(1233+i*3,556,269)],3.7)
    # Single row at 12 degree intervals. Shallow arc towards the user.
    for i in range(4):
        a=(i-1.5)*pi/15
        x=150+2930*sin(a);z=303-2930*(1-cos(a))
        block('plastic',x,1102,z,609.6,356.2,9,.9,-a)
        block('aluDark',x+10*sin(a),1102,z+10*cos(a),260,175,17,.9,-a)
        k=150+(-605 if i<2 else 605)
        if i%2==0:
            block('powder',k,745,337,106,9,76)
            block('powder',k,706,380,88,82,12)
            block('powder',k,663,342,80,8,80)
            rod('brushed',(k,656,331),(k,692,331),10)
            rod('aluDark',(k,750,338),(k,1100,338),21,bevel=.7)
        arm=[(k,937+60*(i%2),338),((k+x)/2,1030,362),(x,1102,z+35)]
        for j in range(2):
            rod('aluDark',arm[j],arm[j+1],22,17,n=12,bevel=.7)
            rod('brushed',Vector(arm[j])+Vector((0,-21,0)),Vector(arm[j+1])+Vector((0,-21,0)),7)
        for u,v,w in arm:
            rod('powder',(u,v-30,w),(u,v+30,w),23,n=28,bevel=.7)
            rod('metal',(u,v+30,w),(u,v+34,w),11)
        block('powder',x,1102,z+25,115,115,11,.8,-a)
        curve('rubber',[(x,1051,z+22),(x,749,345),(k,851,381),(k,586,388)],3)
    # Low profile full size keyboard with independent caps, stepped rows and numpad.
    block('aluDark',150,750,-175,435,13,120,.9)
    layouts=[[1]*23,[1]*13+[2]+[1]*8,[1.5]+[1]*12+[1.5]+[1]*8,[1.75]+[1]*11+[2.25]+[0,0,0]+[1]*4,[2.25]+[1]*10+[2.75]+[0,1,0]+[1]*4,[1.25]*3+[6.25]+[1.25]*4+[1,1,1,2,1,1]]
    legends=["E123456789012psp+-+-*/-","~1234567890-=<IHPN/*-","TQWERTYUIOP[]|DEP789+","CASDFGHJKL;'E   456+","SZXCVBNM,./S ^ 123E","CMA AMFC<v>0.E"]
    for j,row in enumerate(layouts):
        pos=-64
        for k,w in enumerate(row):
            if w:
                key='escape' if j==0 and k==0 else 'keycap' if w==1 else 'plastic'
                block(key,pos+w*9.3,759+j*.36,-127-j*18.7,18.6*w-1.5,6.8,16.5,.9)
                if k<len(legends[j]) and legends[j][k]!=' ':
                    print3('legend',legends[j][k],pos+w*9.3,762.63+j*.36,-127-j*18.7,5.2,flat=True)
            pos+=18.6*(w or 1)
    ball('plastic',506,762,-163,66.8,38.2,124.2)
    for k in range(7):
        for j in range(5):
            x=(k-3)*7;y=(j-2)*6-19
            rod('reveal',(506+x,766,-163+y),(506+x,762+19.4*math.sqrt(1-(x/34)**2-(y/63)**2),-163+y),2.7,n=6)
    rod('reveal',(506,781,-163),(506,776,-119),.65,n=6)
    for x in [478,482]:block('rubber',x,771,-158,4,2,14,.4)
    rod('rubber',(502,778,-124),(510,778,-124),8,n=24)
    curve('braid',[(506,759,-101),(506,743,219),(710,750,180),(750,747,373)],1.6)
    curve('rubber',[(150,752,-121),(140,749,-38),(25,745,130),(10,744,357)],2)
    for x in [-1030,1280]:
        ball('plastic',x,797,101,113,114,116)
        rod('rubber',(x,793,86),(x,821,57),44,n=48)
        rod('copper',(x,818,59),(x,824,53),25,19,n=48)
        rod('metal',(x,823,54),(x,826,51),12,n=32)
    # Headset, strap, stand and Touch controllers beside the tower.
    block('powder',930,747,-169,221,12,158)
    rod('aluDark',(930,750,-169),(930,865,-169),13)
    ball('rubber',930,875,-168,178,91,110)
    ball('ceramic',930,875,-194,195,102,94)
    for x in [879,930,981]:
        ball('glassDark',x,875,-240+(x!=930)*6,20,61,11)
        for y in [862,886]:ball('lens',x,y,-245+(x!=930)*6,11,11,6)
    curve('white',[(850,876,-178),(798,880,-12),(1062,880,-12),(1010,876,-178)],9)
    for x in [746,811]:
        rod('white',(x,768,-310),(x,785,-228),19,25,n=32)
        ball('white',x,785,-224,68,53,68);ball('plastic',x,803,-224,61,23,62)
        ball('rubber',x-10,817,-225,20,11,20)
        for a in [-1,1]:ball('metal',x+12,812,-224+8*a,9,6,9)
    save('studio_desk')

def rail():
    start('Rail')
    block('powder',0,0,0,2380,49,27)
    block('aluDark',0,-8,-17,2350,7,12)
    block('brushed',0,-4,-20,2350,2,9)
    for x in range(-1100,1101,200):rod('metal',(x,11,-13),(x,11,-18),4,n=6)
    for sign in [-1,1]:
        block('rubber',sign*1157,12,-24,25,28,29)
        rod('aluDark',(sign*1126,12,-29),(sign*1040,12,-29),8)
        rod('chrome',(sign*1040,12,-29),(sign*1010,12,-29),4)
    save('studio_rail')
    start('Hangers')
    for x in [-392,392]:
        block('powder',x,-54,-38,53,154,6)
        for dx in [-23,23]:
            rod('rubber',(x+dx,17,-11),(x+dx,17,-32),20,n=36,bevel=.8)
            rod('brushed',(x+dx,17,-32),(x+dx,17,-38),13,n=36,bevel=.6)
            rod('metal',(x+dx,17,-38),(x+dx,17,-46),6,n=6)
        for y in [-87,-113]:rod('chrome',(x,y,-39),(x,y,-45),5,n=6)
    save('studio_hangers')


def fan(x,y,z,axis,name,size=120):
    r=size/2
    def f(t,a,b):
        return Vector((t,a,b) if axis=='x' else (a,t,b))
    c=Vector((x,y,z))
    def point(t,a,b):return c+f(t,a,b)
    for k in [-1,1]:
        block('plastic',*point(0,k*(r-2),0),*f(24,4,size))
        block('plastic',*point(0,0,k*(r-2)),*f(24,size,4))
        for j in [-1,1]:
            block('rubber',*point(0,k*(r-7),j*(r-7)),*f(25,13,13))
            rod('metal',point(-14,k*(r-7),j*(r-7)),point(14,k*(r-7),j*(r-7)),2.7,n=6)
    for i in range(36):
        a=i*pi/18; b=a+pi/18
        for side in [-10,10]:
            rod('plastic',point(side,cos(a)*(r-2),sin(a)*(r-2)),point(side,cos(b)*(r-2),sin(b)*(r-2)),2,n=6)
    hub=empty('Rotor_'+axis+'_'+name,root,loc=vec(c))
    rod('rotor',f(-10,0,0),f(10,0,0),r*.32,n=32,bevel=.5,parent=hub)
    for i in range(7):
        a=i*2*pi/7
        bm=batch('rotor',0,hub)
        for j in range(7):
            t=j/6;rad=r*(.27+t*.64)
            seg=[]
            for v in range(5):
                s=v/4-.5; ang=a+t*t*.46+s*(.62-.21*t)
                seg.append(bm.verts.new(vec(f(s*14+8*s*s,cos(ang)*rad,sin(ang)*rad))))
                if j and v:bm.faces.new((prev[v-1],prev[v],seg[v],seg[v-1]))
            prev=seg

def pc():
    start('XT PRO')
    block('powder',0,252,109,449,480,10)
    block('powder',0,23,0,450,12,230)
    for x in [-210,210]:
        for z in [-92,92]:block('rubber',x,9,z,28,18,34)
        for z in [-107,101]:block('powder',x,263,z,18,473,10)
        for y in [48,483]:rod('metal',(x,y,-107),(x,y,-115),4,n=8,bevel=.5)
    for y in [35,491,96]:
        block('powder',0,y,-106,446,14,10)
    for x in range(-220,221,5):block('powder',x,497,0,1.6,5,225,0)
    for z in range(-110,111,5):
        block('powder',0,497,z,444,5,1.6,0)
        block('powder',224,263,z,2,470,1.8,0)
        block('powder',0,108,z,434,4,1.6,0)
    for y in range(30,499,5):block('powder',224,y,0,2,1.8,225,0)
    for x in range(-215,216,5):block('powder',x,108,0,1.8,4,222,0)
    block('powder',0,67,-102,430,67,4)
    block('plastic',-140,66,2,150,80,144)
    print3('legend','MSI    MAG A750GL',-139,66,-104.5,11)
    for i in range(7):
        for j in range(4):
            block('powder',-222,124+20.32*i+j*4,2,4,1.6,143,0)
        for z in range(-68,71,7):block('powder',-222,130+20.32*i,z,4,18,2,0)
    for y in range(268,482,6):block('powder',-222,y,0,4,2,222,0)
    for i in range(3):fan(192,161+124*i,0,'x',str(i))
    fan(-194,351,5,'x','rear')
    for i in range(2):fan(-104+125*i,468,5,'y','top'+str(i))
    # Board and VRM, grommets, slots and three NVMe modules.
    block('pcb',-67,272,87,244,305,4)
    for y in [150,327]:block('rubber',83,y,102,37,88,6,4)
    block('plastic',-161,349,58,46,124,47)
    for y in [310,321,376,387]:
        rod('fins',(-181,y-14,34),(-141,y+19,34),1)
    print3('legend','msi',-161,346,33,19,.69,.25)
    block('aluDark',-67,411,69,118,27,31)
    for x in [10,17,24,31]:block('plastic',x,340,66,5,129,37)
    for y in [133,155,188,218]:block('plastic',-104,y,78,90,8,14)
    for y in [246,179,155]:
        block('pcb',-71,y,72,80,22,4)
        for x in [-99,-81,-63,-45]:block('rubber',x,y,68,15,14,4)
    block('aluDark',-78,247,65,116,23,7)
    for y in [130,157]:
        block('pcb',-143,y,41,146,2,78)
        block('aluDark',-210,y,41,14,15,74)
        for x in range(-191,-77,18):block('chip',x,y+4,13,12,7,7)
    for i in range(96):
        x=R(-185,48);y=R(127,415)
        block('chip',x,y,83,4,2,3,0)
    for x in [-97,-29]:
        for i in range(48):block('fins',x,293+i*2.43,2,43,1,150,0)
        block('aluDark',x,350,-74,42,119,3)
        for i in range(6):
            y=305+18*i
            rod('metal',(x-4,y,-75),(x-4,y,-79),3.7,2.6,n=12,bevel=.4)
        print3('metal','THERMALRIGHT',x+9,351,-76,7,-pi/2)
        fan(x+34,350,0,'x','cpu'+str(x))


    # Card, power loom and a telescoping anti-sag support.
    block('pcb',-59,235,0,308,4,121)
    block('aluDark',-59,239,-10,308,3,141)
    block('rubber',-59,222,-12,306,21,128)
    for x in range(-210,94,2):
        block('fins',x,222,-61,.8,19,38,0)
    block('plastic',-59,203,-18,308,17,131)
    block('brushed',-59,195,-82,280,1.5,4)
    for i in range(3):fan(-159+i*99,190,-12,'y','gpu'+str(i),93)
    print3('legend','GEFORCE RTX',-148,204,-84.1,13)
    print3('legend','msi',-64,204,-84.1,14,0,.3)
    # Small etched crest
    line=[(0,7),(-5,5),(-4,-2),(0,-6),(4,-2),(5,5),(0,7),(2,2),(-2,3),(2,-2),(-2,-1)]
    for a,b in zip(line,line[1:]):rod('legend',(-43+a[0],204+a[1],-84),(-43+b[0],204+b[1],-84),.45,n=6)
    rod('powder',(89,108,-74),(89,195,-74),5.6,n=28)
    for y in [111,126,190]:rod('plastic',(89,y,-74),(89,y+5,-74),8.6,n=26,bevel=.5)
    for i in range(24):
        x=89+8.7*cos(i*pi/12);z=-74+8.7*sin(i*pi/12)
        rod('metal',(x,126,z),(x,131,z),.42,n=5)
    block('plastic',-75,227,-86,18,19,19)
    for i in range(6):
        x=-82+2.8*i
        curve('braid',[(x,226,-92),(x+15,161,-105),(x-1,98,-88),(x+105,108,-17)],1.7)
        curve('braid',[(50,338+i*3,79),(104,321,34),(112,311,74),(86,303+i*4,103)],2)
        curve('braid',[(-69,51+i*7,0),(50,37,-59),(84,56,29),(77,124+i*4,91)],3.1)
    block('sleeve',-69,211,-96,20,6,7)
    save('studio_pc')

def fig():
    start('Ficus lyrata')
    rod('ceramic',(0,0,0),(0,385,0),156,200,96,.95)
    rod('mulch',(0,383,0),(0,389,0),184,186,72)
    for i in range(66):
        a=i*2.4;r=math.sqrt(i)*21
        ball('pebble',cos(a)*r,390,sin(a)*r,R(24,54),R(16,29),R(20,41))
    for k in range(3):
        a=k*2.094
        v=Vector((cos(a),0,sin(a)))
        last=Vector((0,370,0))
        for j in range(11):
            y=510+j*(102-11*k)
            p=Vector((0,y,0))+v*(22+j*12)+Vector((R(-21,21),0,R(-21,21)))
            rod('stem',last,p,15-j,13-j);last=p
            if j<1:continue
            b=a+2.4*j
            d=Vector((cos(b),0,sin(b)));t=Vector((-sin(b),0,cos(b)))
            base=p+d*51+Vector((0,32,0))
            rod('stem',p,base,3.4,2)
            bm=batch('fig'+str(j%2),0)
            size=R(.9,1.18);rise=R(27,131)
            def at(u,s):
                width=(sin(pi*u)**.56)*(92+25*cos(u*3*pi))
                return base+size*(d*(237*u)+t*(width*s)+Vector((0,76*sin(u*3.37)+rise*u+17*s*s+8*s*sin(u*21),0)))
            for n in range(17):
                u=.002+.996*n/16; row=[]
                for i in range(7):
                    row.append(bm.verts.new(vec(at(u,i/3-1))))
                    if n and i:bm.faces.new((prev[i-1],row[i-1],row[i],prev[i]))
                if n:rod('vein',at(u-.06225,0),at(u,0),1.25-.85*u,n=5)
                if n%3==1 and n<14:
                    for s in [-.9,.9]:
                        for i in range(3):rod('vein',at(u+i*.047,s*i/3),at(u+(i+1)*.047,s*(i+1)/3),.66,n=4)
                prev=row
    save('studio_fig')

desk();rail();pc();fig()
