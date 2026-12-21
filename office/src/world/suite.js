import * as THREE from 'three';
import { STUDIO, HALL, SLAT, GLAZING, DISPLAY } from '../config.js';
import { StaticBuilder } from './builder.js';
import { boxUV } from '../engine/assets.js';
import { clonePatched } from '../engine/patches.js';
import { antiTile } from '../engine/antitile.js';

// The shell uses the same metre UVs and slat stock in both new spaces.
// The south and east walls finish on the inside face of the 16 mm board.
// paint: the 'studio_paint' set (tools/paint_maps.py), roller-stippled eggshell over
// skim plaster, normal + ORM in metres.
export function suiteMaterials(base, normal, orm, paint) {
    const m = {};
    for (const key of ['floor','rug','felt','walnut','walnutDesk','steel','steelMullion','brushed','reveal','plastic','rubber','ceramic','aluDark','keycap','mulch','pebble','stem','chairMesh','chairFabric','screenGlass']) {
        // Clones keep the hex-tiling and wear patches (engine/patches.js).
        m[key] = clonePatched(base[key]);
    }
    m.walnut.roughness = 1;
    m.brushed.anisotropy = .42;
    m.glass = base.glass.clone();
    m.glass.onBeforeCompile = base.glassPatch;
    m.glass.customProgramCacheKey = ()=>'studio-glass';
    // Navy eggshell (ORM roughness ~0.5, scaled to the tuned .625 mean sheen), roller
    // stipple and the plaster's trowel undulation in the normal. (Taped joints are
    // skimmed flush: no sheen line, which read as dark creases in low light.)
    m.board = new THREE.MeshStandardMaterial({color:0x1f2b45,roughness:1.25,metalness:0,
        normalMap:paint.normalMap,roughnessMap:paint.roughnessMap,aoMap:paint.aoMap,aoMapIntensity:.5,
        normalScale:new THREE.Vector2(1,1)});
    antiTile(m.board, { cell: 0.7, macro: 0.05, macroScale: 0.5 });
    // Skirting: same paint in semi-gloss, as trim is usually painted, flowing out
    // smoother (weaker stipple) and shinier.
    m.base = new THREE.MeshStandardMaterial({color:0x192238,roughness:.75,metalness:0,
        normalMap:paint.normalMap,roughnessMap:paint.roughnessMap,normalScale:new THREE.Vector2(.45,.45)});
    m.socket = new THREE.MeshStandardMaterial({color:0x303743,roughness:.47});
    m.powder = new THREE.MeshStandardMaterial({color:0x232529,roughness:1,roughnessMap:orm,aoMap:orm,metalnessMap:orm});
    return m;
}

export function ceiling(b,m,r,margin=.055) {
    const {minX:x,maxX:X,minZ:z,maxZ:Z,height:h}=r;
    const {width:w,depth:d,pitch}=SLAT;
    b.box([x,h-.018,z],[X,h,Z],m.felt);
    const n=Math.floor((Z-z-2*margin)/pitch);
    for(let i=0;i<n;i++){
        const at=(Z+z+(2*i+1-n)*pitch)*.5;
        b.box([x+margin,h-.021-d,at-w/2],[X-margin,h-.021,at+w/2],m.walnut,
            {radius:.0008,grainAxis:0,uvOffset:[i*.419,i*.731]});
    }
    for (const u of [x+margin,X-margin])
        b.box([u-.01,h-.065,z],[u+.01,h-.022,Z],m.walnut,{grainAxis:2});
}
export function floor(b,m,r) {
    const g = new THREE.PlaneGeometry(r.maxX-r.minX,r.maxZ-r.minZ);
    g.rotateX(-Math.PI/2);
    g.translate((r.maxX+r.minX)/2,0,(r.maxZ+r.minZ)/2);
    boxUV(g,{offset:[.37,.81]});
    b.add(g,m.floor);
}
function outlet(b,m,x,z,side){
    const piece=(a,h,w,d,t,mat)=>{
        const start=side===0?[x+a-w/2,h,z-d]:[x+d-t,h,z+a-w/2];
        const end=side===0?[x+a+w/2,h+.0001,z-d+t]:[x+d,h+.0001,z+a+w/2];
        end[1]=.6-h;
        b.box(start,end,mat,{radius:.0006});
    };
    piece(0,.242,.075,.004,.004,m.socket);
    piece(0,.266,.037,.006,.002,m.base);
    for(const h of [.28,.32]) for(const a of [-.007,.007]){
        const start=side===0?[x+a-.0015,h-.005,z-.007]:[x+.006,h-.005,z+a-.0015];
        b.box(start,[start[0]+(side?.001:.003),h+.005,start[2]+(side?.003:.001)],m.reveal);
    }
}

export function buildStudio(m) {
    const r = STUDIO, {minX:x,maxX:X,minZ:z,maxZ:Z,height:h} = r;
    const room=new THREE.Group(), b=new StaticBuilder('Studio shell');
    room.name='Office 2';
    floor(b,m,r);
    ceiling(b,m,r);
    const board=(a,c)=>b.box(a,c,m.board);
    const trim=(a,c)=>b.box(a,c,m.base,{radius:.0008});
    // A wall with an opening is cut on a full grid (every cut runs edge to edge), so
    // neighbouring panels share whole edges. Panels that met mid-edge left T-junction
    // cracks the dark behind the wall showed through, as thin lines up from the corners.
    const gridWall=(x0,x1,zs,ys,open)=>{
        for(let i=0;i<zs.length-1;i++)for(let j=0;j<ys.length-1;j++)
            if(!open(i,j))board([x0,ys[j],zs[i]],[x1,ys[j+1],zs[i+1]]);
    };
    board([x-.016,0,Z],[X+.016,h,Z+.016]);
    trim([x,.005,Z-.011],[X,.105,Z]);
    for (const [a,c] of [[z,.042],[1.158,Z]]) trim([X-.011,.005,a],[X,.105,c]);
    gridWall(X,X+.016,[z,.042,1.158,Z],[0,2.216,h],(i,j)=>i===1&&j===0);
    // Recessed OLED, 20 mm shadow reveal and bead on the plaster returns.
    const a=1.85-1.123*DISPLAY.scale, c=1.85+1.123*DISPLAY.scale, lo=1.45-.65*DISPLAY.scale, hi=1.45+.65*DISPLAY.scale;
    gridWall(x-.016,x,[z,a,c,Z],[0,lo,hi,h],(i,j)=>i===1&&j===1);
    b.box([x-.094,lo-.01,a-.01],[x-.091,hi+.01,c+.01],m.reveal);
    for(const p of [a,c]) {
        trim([x-.09,lo,p-.002],[x+.001,hi,p+.002]);
        b.box([x-.004,lo,p-.001],[x+.001,hi,p+.001],m.socket);
    }
    for(const y of [lo,hi]) trim([x-.09,y-.002,a],[x+.001,y+.002,c]);
    trim([x,.005,z],[x+.011,.105,Z]);
    // (No saw-cut floor joints: 3 mm reveals broke into dashes at a distance, and
    // Office 1 has none either.)
    const [rx,rz,rw,rd]=r.rug;
    b.box([rx-rw/2,.0008,rz-rd/2],[rx+rw/2,.012,rz+rd/2],m.rug,{radius:.004});
    outlet(b,m,-6.8,Z,0); outlet(b,m,x,1.71,1); outlet(b,m,x,-.36,1);
    // Glass sits on the same line as Office 1, with the same slab edge
    // outside it: a 0.38 m ledge below and the soffit edge above.
    b.box([x-.4,-.75,z-.45],[X+.4,-.0005,z-.07],m.steelMullion,{castShadow:false});
    b.box([x-.4,h,z-.45],[X+.4,h+.9,z-.07],m.steelMullion,{castShadow:false});
    for (const p of [x,X]) b.box([p-.03,-.75,z-.47],[p+.03,h+.9,z],m.steelMullion,{castShadow:false});
    const {mullionDepth:depth,mullionFace:face,headHeight:head,sillHeight:sill}=GLAZING;
    for(let i=0;i<=4;i++){
        const u=x+1.2*i;
        b.box([u-face/2,0,z-depth/2],[u+face/2,h,z+depth/2],m.steelMullion,{radius:.002});
        if (i===4) continue;
        const pane=new THREE.Mesh(new THREE.PlaneGeometry(1.2-face,h-head-sill),m.glass);
        pane.position.set(u+.6,(h-head+sill)/2,z);
        pane.name='Studio glazing'; pane.renderOrder=10; room.add(pane);
    }
    for(const [y,Y] of [[0,sill],[h-head,h]]) b.box([x,y,z-.08],[X,Y,z+.07],m.steelMullion);
    room.add(b.build());
    return room;
}

export function buildHall(m) {
    const b = new StaticBuilder('Passage');
    floor(b,m,HALL); ceiling(b,m,HALL,.035);
    // Recess each end for the latch-side buttons and the first leaf's pocket.
    for(const z of [0,1.2]){
        const side=z===0?-1:1;
        // Hall walls stop at the back of the studio's 16 mm board (x -4.484): ending on
        // its face (x -4.5) their end faces z-fought with it as full-height dark lines.
        const start=side===1?-4.075:-4.484, end=side===1?-2.85:-3.135;
        b.box([start,0,z-.008],[end,3,z+.008],m.board);
        b.box([start,.005,z-.013],[end,.105,z+.013],m.base);
        const x=side===1?start:end;
        b.box([x-.01,0,z+Math.min(0,.22*side)],[x+.01,3,z+Math.max(0,.22*side)],m.board);
        const A=side===1?-4.484:x,B=side===1?x:-2.7;
        b.box([A,0,z+.22*side-.008],[B,3,z+.22*side+.008],m.board);
    }
    for (const x of [-4.48,-2.73]) {
        // On the studio side the head and jambs start at the back of the studio's 16 mm
        // board: 1-2 mm behind its face they z-fought through it as lines at the door.
        const x0=x<-4?-4.484:x-.019;
        b.box([x0,2.218,0],[x+.019,3,1.2],m.board);
        for (const z of [.037,1.163]) b.box([Math.max(x0,x-.018),0,z-.01],[x+.018,2.22,z+.01],m.aluDark);
    }
    b.box([-2.85,0,1.19],[-2.84,3,2.4],m.reveal);
    // Ceilings over the door pockets, which sit outside the passage rectangle:
    // the first leaf's pocket beside Office 1 and the two side recesses.
    for (const [x0,z0,x1,z1] of [[-2.85,1.2,-2.7,2.4],[-3.135,-.23,-2.7,0],[-4.5,1.2,-4.075,1.43]])
        b.box([x0,2.982,z0],[x1,3,z1],m.felt,{castShadow:false});
    // Structural slab over the whole suite (studio, passage, pockets). Nothing above
    // the ceiling line may ever open onto the sky, whatever gap a joint leaves.
    b.box([-9.36,3.0005,-2.46],[-2.7,3.3,4.92],m.felt,{castShadow:false});
    return b.build();
}
