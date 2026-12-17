// Sunmarket in world units. The simulation, radar and renderer share these cells.
// A building has a continuous height and finish across all of its faces.
export const W=61,H=53;
export const map=new Uint8Array(W*H),floor=new Float32Array(W*H);
export const roofs=new Float32Array(W*H),finish=new Uint8Array(W*H);
export const ceiling=new Float32Array(W*H),stairs=new Int8Array(W*H);
export const zones=Array(W*H).fill('Market Street');
export const cell=(x,y)=>Math.floor(x)+Math.floor(y)*W;
export const sites=[{x:10.5,y:19.5,id:'A',name:'Fountain Court'},{x:50.5,y:20.5,id:'B',name:'Orange Grove'}];
export const halls=[],towers=[],trees=[],awnings=[];
function area(x,y,w,h,fn){
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)fn(cell(i,j),i,j);
}
function zone(x,y,w,h,name){area(x,y,w,h,k=>zones[k]=name);}
function block(x,y,w,h,top,material,type=1){
    area(x,y,w,h,k=>{map[k]=type;roofs[k]=top;finish[k]=material;});
}
function tower(x,y,size,top,material,clock=false){
    block(x,y,size,size,top,material);
    towers.push({x:x+size/2,y:y+size/2,size,top,clock});
}
zone(1,1,59,9,'Moon Gate');
zone(1,43,59,9,'Sun Gate');
zone(1,11,18,15,'Fountain Court');
zone(42,11,18,15,'Orange Grove');
zone(22,14,17,20,'Clock Square');
zone(1,29,12,14,'Potters’ Lane');
zone(48,29,12,14,'Vineyard');
zone(23,35,15,7,'Silk Road');
for(const r of [[0,0,W,1],[0,H-1,W,1],[0,1,1,H-2],[W-1,1,1,H-2]])block(...r,2.2,1);
// Staggered blocks break up the three approaches to the square.
for(const r of [
    [1,1,8,6,4,0],[12,1,6,4,2.4,3],[20,1,5,7,3.4,2],[36,1,5,5,3,1],
    [44,1,5,7,3.7,0],[54,1,6,7,2.4,3],[3,10,4,4,3.5,2],[11,9,5,5,2.1,0],
    [19,11,4,4,3.2,3],[26,8,3,5,2.3,1],[32,8,4,4,2.5,0],[39,10,4,5,3.7,2],
    [47,11,5,4,2.6,3],[55,12,5,5,3.5,1],[1,18,4,6,3,3],[13,17,3,3,2.5,1],
    [23,18,4,4,2.6,0],[34,16,3,5,3.8,3],[45,18,2,4,2.5,2],[55,22,5,4,2.2,0],
    [3,27,5,3,3.5,1],[11,24,4,6,3,0],[24,26,3,4,2.3,3],[34,28,3,4,2.8,1],
    [46,25,4,5,3,3],[53,29,4,4,2.5,2],
    [1,34,4,6,2.9,0],[14,34,4,5,3,2],[21,35,5,3,3.7,1],[35,34,4,4,2.5,3],
    [43,34,3,5,3,0],[56,36,4,5,3.8,1],
    [5,43,6,4,2.4,3],[14,42,6,5,4.2,0],[23,41,5,5,2.8,2],[33,41,5,5,2.5,0],
    [41,43,6,3,2.5,1],[49,42,5,6,3.6,3],
    [1,49,8,3,3.5,1],[15,50,9,2,2.5,3],[37,49,8,3,3.5,0],[56,45,4,7,3.1,2]
])block(...r);
tower(29,23,3,6.4,1,true);
tower(8,12,2,4.1,0);
tower(51,26,2,4.8,3);
tower(12,44,2,4.2,2);
tower(39,6,2,4.5,0);

// Two covered indoor shortcuts with open doors on all four sides.
function hall(x,y,name,material){
    zone(x,y,7,8,name);
    area(x,y,7,8,(k,i,j)=>{
        const a=i-x,b=j-y;
        if(((a===0||a===6)&&b!==3&&b!==4)||((b===0||b===7)&&a!==3&&a!==4)){
            block(i,j,1,1,2.35,material);
        }else ceiling[k]=2.12;
    });
    for(const [a,b] of [[1,1],[5,6]])block(x+a,y+b,1,1,1.03,4,2);
    halls.push({x,y,name,material});
}
hall(6,33,'Ceramics',3);
hall(48,33,'Press House',0);

// Each gallery sits one story up. Exterior stairs at both ends let it work
// as a through route. Low sills on the long sides define view balconies.
export const galleries=[];
function gallery(x,y,name,material){
    const z=1.6;
    zone(x,y,5,9,name);
    area(x,y,5,9,(k,i,j)=>{
        const a=i-x,b=j-y;
        if(a===0||a===4||((b===0||b===8)&&a!==2&&a!==3)){
            const sill=(a===0||a===4)&&b>=2&&b<=6;
            block(i,j,1,1,sill?z+.34:3.55,sill?5:material);
        }else{
            floor[k]=z;
            if(b>=2&&b<=6)ceiling[k]=3.41;
        }
    });
    for(const sign of [-1,1]){
        const entry=sign===1?y-5:y+9;
        area(x+2,entry,2,5,(k,i,j)=>{
            stairs[k]=sign;
            floor[k]=(sign===1?j-entry+.5:entry+4.5-j)*.32;
            zones[k]=name+' stairs';
        });
    }
    galleries.push({x,y,name,material});
}
gallery(17,21,'West Gallery',0);
gallery(39,21,'East Gallery',3);
for(const [x,y] of [[7,17],[14,22],[5,25],[17,9],[23,9],[26,16],[32,18],[37,24],[31,30],
    [28,34],[32,37],[44,24],[52,18],[47,32],[10,31],[14,40],[20,44],[26,48],[34,47],
    [44,40],[53,39],[23,32],[36,26],[11,7],[27,6],[33,4],[51,8],[45,15]]){
    if(!map[cell(x,y)])block(x,y,1,1,1.04,4,2);
}
for(const [x,y] of [[47,16],[50,17],[53,16],[48,23],[52,23],[54,20],[8,23],[6,20],
    [26,32],[34,32],[4,42],[42,41],[55,34],[17,32],[46,10],[26,10]]){
    block(x,y,1,1,1.15,6,3);
    trees.push({x:x+.5,y:y+.5});
}
block(8,18,2,2,.645,7,4);
for(const [x,y,w,color] of [[27,39,7,0],[2,31,6,1],[9,15,6,1],[48,9,6,0],[26,14,7,0],[46,31,7,1]]){
    awnings.push({x,y,w,color});
}
export function ground(x,y){
    const k=cell(x,y);
    return floor[k]+(stairs[k]||0)*(y-Math.floor(y)-.5)*.32;
}
export const groundAt=p=>ground(p.x,p.y);
export function adjacent(k,j){return !map[j]&&Math.abs(floor[j]-floor[k])<.34;}
export const paths=[[9,36],[51,36],[19,25],[41,25],[28,23],[33,24],[7,25],[53,27]].map(([x,y])=>({x:x+.5,y:y+.5}));

// Bounds for small, climbable props share their centers with the art pass.
// Keep the coarse navigation graph separate from the player footprint.
const pi=Math.PI;
export const stalls=[[24.5,46.17,0],[36.5,46.18,0],[22.3,8.17,0],[47.6,15.18,0],[14,41.81,pi],[5.2,14.18,0]];
export const carts=[[10.95,24.88,pi/2],[44.91,21.05,pi/2],[37.07,30.4,pi/2],[20.93,37.1,pi/2]];
export const benches=[[31.5,51.88,0],[9.5,1.14,pi],[3.6,24.14,0],[14,16.91,pi],[55.93,38.5,pi/2],[28.08,42.8,pi/2],[32.93,44,pi/2]];

const ledges=new Map();
function ledge(x,y,w,d,top){
    const box={x,y,w:w/2,d:d/2,top};
    for(let i=Math.floor(x-w/2);i<=x+w/2;i++)for(let j=Math.floor(y-d/2);j<=y+d/2;j++){
        const k=cell(i,j);
        if(!ledges.has(k))ledges.set(k,[]);
        ledges.get(k).push(box);
    }
}
for(const [x,y] of stalls){
    ledge(x,y,1.22,.61,Infinity);
    ledge(x+.91,y,.44,.44,.59);
    ledge(x-.82,y,.36,.33,.46);
}
for(const [x,y] of carts)ledge(x,y,.58,1.74,Infinity);
for(const [x,y,r] of benches)ledge(x,y,r===pi/2?.27:1.4,r===pi/2?1.4:.27,.27);
for(const {x,y} of halls){
    ledge(x+5.2,y+1.04,1.81,.44,1.042);
    ledge(x+2.06,y+6.91,1.5,.58,.442);
    ledge(x+1.28,y+6.5,.3,.3,.31);
}
export function ledgeAt(x,y){
    let height=0;
    const boxes=ledges.get(cell(x,y));
    if(boxes)for(const b of boxes){
        if(Math.abs(x-b.x)<b.w&&Math.abs(y-b.y)<b.d)height=Math.max(height,b.top);
    }
    return height;
}

// Segment against the same furniture bounds used by the movement solver.
// Only cells containing props need a slab intersection test.
export function propBlocks(k,x,y,dx,dy,lo,hi,z0,z1){
    const props=ledges.get(k);
    if(!props)return false;
    for(const b of props){
        const a=(b.x-x-b.w)/(dx||1e-12),c=(b.x-x+b.w)/(dx||1e-12);
        const d=(b.y-y-b.d)/(dy||1e-12),e=(b.y-y+b.d)/(dy||1e-12);
        const enter=Math.max(lo,Math.min(a,c),Math.min(d,e));
        const exit=Math.min(hi,Math.max(a,c),Math.max(d,e));
        if(enter<=exit&&z0+(z1-z0)*(z1>z0?enter:exit)<b.top)return true;
    }
    return false;
}
