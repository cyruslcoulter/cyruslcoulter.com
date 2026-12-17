import {W,H,map,roofs,ceiling,cell,ground,groundAt,ledgeAt,adjacent,propBlocks} from './districts.js';
export const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const angle=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const key=p=>cell(p.x,p.y);
export const feet=p=>groundAt(p)+(p.jump||0)+(p.perch||0);
export const eye=p=>p.eye??(feet(p)+.79-(p.duck||0)*.31);

// Traverse only the cells between the two entities. Test the entire vertical
// interval inside each cell so a balcony, roof or stair can block the segment.
export function visible(p,b,z=feet(b)+.65,impact){
    const start=eye(p),dx=b.x-p.x,dy=b.y-p.y;
    let x=p.x|0,y=p.y|0;
    const ix=dx<0?-1:1,iy=dy<0?-1:1;
    const sx=1/Math.max(.000001,Math.abs(dx)),sy=1/Math.max(.000001,Math.abs(dy));
    let ax=(dx<0?p.x-x:x+1-p.x)*sx,ay=(dy<0?p.y-y:y+1-p.y)*sy;
    let t=0;
    while(t<1){
        if(x<0||y<0||x>=W||y>=H)return true;
        const k=y*W+x,end=Math.min(1,ax,ay);
        const lo=start+(z-start)*t,hi=start+(z-start)*end;
        const low=Math.min(lo,hi),high=Math.max(lo,hi);
        if(propBlocks(k,p.x,p.y,dx,dy,t,end,start,z)||low<(map[k]?roofs[k]:ground(x+.5,y+.5))||
            (ceiling[k]&&low<ceiling[k]+.18&&high>ceiling[k])){
            if(impact)Object.assign(impact,{x:p.x+dx*t,y:p.y+dy*t,z:lo});
            return false;
        }
        if(ax<ay){x+=ix;ax+=sx;}else{y+=iy;ay+=sy;}
        t=end;
    }
    return true;
}
export function move(p,dx,dy){
    const free=(x,y)=>{
        const a=cell(x-.2,y-.2), b=cell(x+.2,y-.2), c=cell(x-.2,y+.2), d=cell(x+.2,y+.2);
        const k=key(p);
        return adjacent(k,a)&&adjacent(k,b)&&adjacent(k,c)&&adjacent(k,d);
    };
    if(free(p.x+dx,p.y))p.x+=dx;
    if(free(p.x,p.y+dy))p.y+=dy;
}

// Resolve the player's feet independently of the navigation grid. Only short
// props, the rim of the fountain and balcony sills support a landing.
function support(x,y){
    const i=cell(x,y);
    if(map[i]===4&&Math.hypot(x-9,y-19)<.45)return Infinity;
    if(map[i]===2||map[i]===4||roofs[i]===Math.fround(1.94))return roofs[i];
    return Infinity;
}
export function locomotion(p,dt,dx,dy,jump){
    let z=feet(p),air=!!p.jump;
    if(jump&&!p.jumpHeld&&!air){p.vertical=4.95;air=true;p.zoom=false;}
    p.jumpHeld=!!jump;
    let vz=p.vertical-9.8*dt;
    let next=z+(vz+p.vertical)*dt*.5;
    const clearance=.965-p.duck*.27;
    // Test a footprint so the player can step off a crate without snapping
    // down or phasing into its side.
    function bounds(x,y){
        let low=0,high=Infinity;
        for(const a of [x-.175,x+.175])for(const b of [y-.175,y+.175]){
            const k=cell(a,b);
            if(ceiling[k])high=Math.min(high,ceiling[k]-clearance-.025);
            if(map[k])low=Math.max(low,support(a,b));
            else low=Math.max(low,ground(a,b)-.06,ledgeAt(a,b));
        }
        return [Math.max(ground(x,y),low),high];
    }
    function free(x,y){
        const [low,high]=bounds(x,y);
        return low<=Math.max(z,next)+(air ? .012 : .08)&&z<=high+.01;
    }
    if(free(p.x+dx,p.y))p.x+=dx;
    if(free(p.x,p.y+dy))p.y+=dy;
    const [low,high]=bounds(p.x,p.y);
    if(!Number.isFinite(low))return;
    if(next>high){next=high;vz=Math.min(vz,0);}
    if(next<=low||(!air&&z-low<=.09)){
        p.jump=0;p.vertical=0;p.perch=low-groundAt(p);
    }else{
        p.jump=next-groundAt(p);p.vertical=vz;p.perch=0;
    }
}
