import TinyQueue from './tinyqueue.js';
import {W,H,map,cell,ground,ledgeAt,ceiling,stairs,roofs} from './districts.js';

const offsets=[1,W,-1,-W];
const size=W*H;
export const squared=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2;
const octile=(a,b)=>{
    const x=Math.abs(a.x-b.x),y=Math.abs(a.y-b.y);
    return Math.max(x,y)+.41421356*Math.min(x,y);
};
const crate=k=>map[k]===2||map[k]===4;
const clearance=(x,y)=>{
    for(const i of [-.19,.19])for(const j of [-.19,.19]){
        if(ledgeAt(x+i,y+j)>0)return false;
    }
    return true;
};

// Single immutable walk graph. Vertical links use the same stair gradients,
// cover heights and standing clearance as the shared character motor.
function build(){
    const cells=Array(size),nodes=[],high=[];
    for(let k=0;k<size;k++){
        const x=k%W+.5,y=Math.floor(k/W)+.5;
        if((map[k]&&!crate(k))||!clearance(x,y))continue;
        const z=crate(k)?roofs[k]:ground(x,y);
        if(ceiling[k]&&ceiling[k]-z<1)continue;
        const n=cells[k]={x,y,z,eye:z+.79,k,edges:[],cover:0,range:0};
        nodes.push(n);
        if(z>1.45&&!stairs[k])high.push(n);
    }
    function link(n,to,cost){
        const dz=to.z-n.z;
        if(Math.abs(dz)>1.16)return;
        // Stair cells slope along y only. Do not treat the sides as ramps.
        const slope=(stairs[n.k]||stairs[to.k])&&n.x===to.x&&Math.abs(dz)<.34;
        if((stairs[n.k]||stairs[to.k])&&!slope&&stairs[n.k]!==stairs[to.k])return;
        const jump=!slope&&dz>.08;
        if(jump&&((ceiling[n.k]&&ceiling[n.k]-to.z<1.01)||
            (ceiling[to.k]&&ceiling[to.k]-to.z<1.01)))return;
        n.edges.push({to:to.k,cost:cost+(jump?1.18:slope ? .08 : 0),jump});
    }
    for(const n of nodes){
        for(let i=0;i<4;i++){
            const d=offsets[i],v=offsets[(i+1)%4],a=cells[n.k+d],b=cells[n.k+v];
            const k=n.k+d+v,c=cells[k];
            if(!a||a.z>n.z+.5)n.cover++;
            if(!a)continue;
            if(clearance((n.x+a.x)/2,(n.y+a.y)/2))link(n,a,1);
            if(c&&b&&[a,b,c].every(t=>Math.abs(t.z-n.z)<.05)&&
                clearance((n.x+c.x)/2,(n.y+c.y)/2))link(n,c,Math.SQRT2);
            let count=1;
            while(count<18&&cells[n.k+d*count]&&cells[n.k+d*count].z<n.z+.6)count++;
            n.range=Math.max(n.range,count);
        }
    }
    return {cells,nodes,high};
}
let shared;
export function navigation(){return shared??=build();}
export function nearest(p){
    const {cells}=navigation();
    const center=cell(p.x,p.y);
    if(cells[center])return cells[center];
    let best,minimum=Infinity;
    for(let r=1;r<=6&&!best;r++){
        for(let x=-r;x<=r;x++)for(let y=-r;y<=r;y++){
            const n=cells[center+x+W*y];
            if(n&&squared(n,p)<minimum){best=n;minimum=squared(n,p);}
        }
    }
    return best;
}

// Adapted from Yuka AStar.search (MIT). Reuse storage between searches.
// Costs depend on personally remembered hazards, local traffic and route bias.
// Only nodes that the bot has physically sensed can be dynamically blocked.
export class Pathfinder {
    constructor(){
        this.graph=navigation();
        this.cost=new Float64Array(size);
        this.closed=new Uint32Array(size);
        this.seen=new Uint32Array(size);
        this.parent=new Int32Array(size);
        this.frontier=new TinyQueue([], (a,b)=>a.cost-b.cost);
        this.pool=[];
        this.epoch=0;
    }
    search(source,target,options={}){
        const start=nearest(source),goal=nearest(target);
        if(!start||!goal)return null;
        const {cost,seen,closed,parent,frontier,pool,graph:{cells}}=this;
        const {avoid,blocked,bias=0,preferCover=0,skill=1}=options;
        const epoch=++this.epoch;
        frontier.length=frontier.data.length=0;
        let count=0;
        function push(index,score){
            const row=pool[count]??={};
            count++;
            row.index=index;
            row.cost=score;
            frontier.push(row);
        }
        cost[start.k]=0;
        seen[start.k]=epoch;
        push(start.k,0);
        while(frontier.length){
            const current=frontier.pop().index;
            if(closed[current]===epoch)continue;
            closed[current]=epoch;
            if(current===goal.k){
                const path=[];
                for(let k=current;k!==start.k;k=parent[k])path.push(cells[k]);
                return path.reverse();
            }
            for(const edge of cells[current].edges){
                const k=edge.to;
                if(closed[k]===epoch||blocked?.has(k))continue;
                const n=cells[k];
                const costBias=bias?Math.max(0,bias*(n.x-goal.x)*.012):0;
                const g=cost[current]+edge.cost+(avoid?.get(k)||0)+costBias+
                    (edge.jump?(1-skill)*2:0)+(n.cover?0:preferCover);
                if(seen[k]===epoch&&g>=cost[k])continue;
                seen[k]=epoch;
                cost[k]=g;
                parent[k]=current;
                push(k,g+octile(n,goal)*1.065);
            }
        }
        return null;
    }
}

// A short swept footprint prevents smoothing through corners or over gaps.
export function corridor(a,b,blocked){
    const dx=b.x-a.x,dy=b.y-a.y;
    const steps=Math.ceil(Math.hypot(dx,dy)*5);
    for(let j=1;j<=steps;j++){
        const x=a.x+dx*j/steps,y=a.y+dy*j/steps;
        for(const u of [-.185,.185])for(const v of [-.185,.185]){
            const k=cell(x+u,y+v);
            if(map[k]||blocked?.has(k)||ledgeAt(x+u,y+v)>0||Math.abs(ground(x+u,y+v)-ground(a.x,a.y))>.08)return false;
        }
    }
    return true;
}
