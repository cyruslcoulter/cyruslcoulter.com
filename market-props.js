import {stalls,carts,benches} from './districts.js';
// CC0 meshes and packed trim sheets. Source list and layout in solstice-credits.md.
const names=['crate','elm','orange','barrel','bench','cart','stall','jar','urn','sack','shelf','table','chair','fruit','lamp','pan'];
export async function loadProps(){
    const response=await fetch('/market-props.bin');
    if(!response.ok)throw Error('Could not load the market furnishings.');
    const words=new Uint16Array(await response.arrayBuffer());
    const models={};
    let offset=0;
    for(const id of names){
        const n=words[offset++],count=words[offset++];
        const width=words[offset++]/10000,depth=words[offset++]/10000;
        const vertices=words.subarray(offset,offset+=n*5);
        const faces=words.subarray(offset,offset+=count);
        models[id]={width,depth,vertices,faces};
    }
    if(offset!==words.length)throw Error('Incomplete market mesh.');
    return models;
}

const left=[0,.5,0,.5,.75,.5,.5],top=[0,0,.5,.5,.5,.75,.5];
export function furnishings(m,models){
    return function place(id,x,y,z,h,angle=0,tone=0xffffff,width,depth){
        const model=models[id];
        const {vertices,faces}=model,c=Math.cos(angle),s=Math.sin(angle);
        const w=width||h*model.width,d=depth||h*model.depth;
        const base=m.n/8;
        m.reserve(vertices.length/5*8);
        const dst=m.data;
        for(let i=0;i<vertices.length;i+=5){
            const a=(vertices[i]/65535-.5)*w,b=(vertices[i+1]/65535-.5)*d;
            const t=vertices[i+2]/65535,mat=vertices[i+3]>>13;
            const scale=(mat<3?.5:.25)-.002;
            const tint=mat===0?0xfff6e4:mat===1?0x928d91:mat===4?0xdaba9a:tone;
            const light=.70+.3*Math.min(1,t*3.6);
            dst[m.n++]=x+c*a-s*b;
            dst[m.n++]=y+s*a+c*b;
            dst[m.n++]=z+t*h;
            dst[m.n++]=1.001+left[mat]+(vertices[i+3]&8191)/8191*scale;
            dst[m.n++]=.001+top[mat]+vertices[i+4]/65535*scale;
            dst[m.n++]=(tint>>16)*light/255;
            dst[m.n++]=((tint>>8)&255)*light/255;
            dst[m.n++]=(tint&255)*light/255;
        }
        for(let i=0;i<faces.length;i++)m.indices.push(base+faces[i]);
    };
}

// Keep the center of openings and both stair approaches clear.
export function dressMarket(m,place,halls){
    const pi=Math.PI;
    for(const [x,y,r] of stalls){
        place('stall',x,y,0,1.77,r,x<25?0xf48455:0x69cfca);
        place('fruit',x,y+.065*Math.cos(r),.59,.225,r,0xed4426);
        place('barrel',x+.91,y,0,.59,.21);
        place('sack',x-.82,y,0,.48,.32,0xd7b277);
    }
    for(const [x,y,r] of carts){
        place('cart',x,y,0,1.56,r,0xdf5559);
    }
    for(const [x,y,r] of benches){
        place('bench',x,y,0,.27,r);
    }
    for(const [x,y,r] of [[27.2,46.10,0],[33.8,46.10,0],[28.39,13.08,0],[32.68,12.08,0],[26,22.09,0],[35.13,21.1,0],[45.8,22.1,0],[12.04,27.98,pi]]){
        place('lamp',x,y,1.42,.40,r);
        m.ring(x,y+.14*Math.cos(r),1.447,.047,.046,.135,0xffc470,8,22);
    }
    for(const {x,y} of halls){
        place('shelf',x+5.2,y+1.04,.012,1.03,0,0x72bec4);
        place('table',x+2.06,y+6.91,.012,.43,pi);
        place('chair',x+1.28,y+6.5,.015,.61,.2);
        place('pan',x+1.91,y+6.84,.45,.14);
        place('urn',x+2.47,y+6.86,.45,.33,.4,0x6eecca);
        place('jar',x+2.18,y+1.15,.012,.37,0,0xc67041);
        place('urn',x+2.61,y+1.14,.012,.61,0,0xdd9360);
        for(let j=1;j<=6;j++){
            m.box(x+.95,y+j+.37,1.985,5.1,.105,.13,0x925842,18,18);
        }
        for(const sy of [y+.94,y+7]){
            for(const dx of [2.9,4.96])m.box(x+dx,sy,.02,.14,.08,1.99,0x91553c,18,18);
        }
    }
}
