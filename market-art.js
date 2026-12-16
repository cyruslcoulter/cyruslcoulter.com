import {W,H,map,roofs,finish,stairs,ceiling,cell,ground,sites,halls,galleries,towers,trees,awnings} from './districts.js';
const tau=2*Math.PI;
const colors=new Map();
function tint(n){
    if(!colors.has(n))colors.set(n,[(n>>16)/255,((n>>8)&255)/255,(n&255)/255]);
    return colors.get(n);
}

// Unindexed triangles allow hard edges and a different painted finish on each face.
export class Mesh {
    constructor(size){this.data=new Float32Array(size);this.n=0;}
    face(a,b,c,d,color,texture=15,light=1){
        const rgb=tint(color),u=(texture%4)*.25+.001,v=(texture>>2)*.25+.001;
        const out=this.data;
        for(let i=0;i<6;i++){
            const p=i===0||i===3?a:i===1?b:i===5?d:c;
            out[this.n++]=p[0];out[this.n++]=p[1];out[this.n++]=p[2];
            out[this.n++]=u+(p===b||p===c ? .248:0);
            out[this.n++]=v+(p===c||p===d ? .248:0);
            out[this.n++]=rgb[0]*light;out[this.n++]=rgb[1]*light;out[this.n++]=rgb[2]*light;
        }
    }
    flat(x,y,z,w,h,color,texture){
        this.face([x,y,z],[x+w,y,z],[x+w,y+h,z],[x,y+h,z],color,texture);
    }
    box(x,y,z,w,h,height,color,top=15,side=15){
        const X=x+w,Y=y+h,Z=z+height;
        this.flat(x,y,Z,w,h,color,top);
        this.flat(x,y,z,w,h,color,side);
        this.face([x,y,Z],[X,y,Z],[X,y,z],[x,y,z],color,side,.97);
        this.face([X,Y,Z],[x,Y,Z],[x,Y,z],[X,Y,z],color,side,.74);
        this.face([x,Y,Z],[x,y,Z],[x,y,z],[x,Y,z],color,side,.68);
        this.face([X,y,Z],[X,Y,Z],[X,Y,z],[X,y,z],color,side,.88);
    }
    ring(x,y,z,r,top,h,color,n=10){
        const pt=(i,r,z)=>[x+Math.cos(i*tau/n)*r,y+Math.sin(i*tau/n)*r,z];
        for(let i=0;i<n;i++){
            const a=pt(i,top,z+h),b=pt(i+1,top,z+h);
            this.face(a,b,pt(i+1,r,z),pt(i,r,z),color,15,.82+.22*Math.cos((i+.5)*tau/n+.85));
            if(top)this.face(a,b,[x,y,z+h],[x,y,z+h],color);
        }
    }
}
function courtyard(m,x,y,color){
    for(let i=0;i<12;i++){
        const t=i*tau/12;
        const p=(r,a)=>[x+r*Math.cos(a),y+r*Math.sin(a),.009];
        m.face(p(1.52,t),p(2.2,t+.26),p(1.52,t+.524),p(.6,t+.26),color);
    }
}
function towerTop(m,{x,y,size,top:z,clock}){
    const r=size*.5;
    m.box(x-r-.1,y-r-.1,z,size+.2,size+.2,.18,0xc67852);
    m.box(x-r,y-r,z+.18,size,size,1.75,0xffc06f,15,clock?10:11);
    m.box(x-r-.12,y-r-.12,z+1.88,size+.24,size+.24,.16,0x713448);
    m.ring(x,y,z+2,r*1.4,r*.55,1.15,clock?0x37708a:0xcf4c37,8);
    m.ring(x,y,z+3.15,r*.55,.03,.55,0xbd704f);
    m.ring(x,y,z+3.7,.13,0,.45,0xffd467);
}
export function architecture(m){
    for(let y=0;y<H;y+=4)for(let x=0;x<W;x+=4)m.flat(x,y,0,4,4,0xffffff,5);
    for(let k=0;k<map.length;k++){
        const x=k%W,y=k/W|0,z=roofs[k];
        if(stairs[k]){
            for(let j=0;j<3;j++){
                const top=ground(x+.5,y+(j+.5)/3);
                m.box(x,y+j/3,0,1,1/3,top,0xffdda7,5,9);
            }
        }else if(!map[k]&&ground(x,y)>0)m.box(x,y,0,1,1,ground(x,y),0xfbe4bb,8,1);
        if(map[k]===2)m.box(x,y,0,1,1,z,0xffffff,4,4);
        if(map[k]!==1)continue;
        m.flat(x,y,z,1,1,0xffdaaa,6);
        for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]){
            const nx=x+dx,ny=y+dy;
            const next=cell(nx,ny);
            if(nx<0||nx>=W||ny<0||ny>=H||roofs[next]>=z)continue;
            const X=x+.5+dx*.5,Y=y+.5+dy*.5;
            const side=(h,s)=>[X+dy*s,Y-dx*s,h];
            const indoors=ceiling[next]&&!ground(nx,ny);
            const color=indoors?0xb9a1b7:dx<0?0xb4a2cd:dy>0?0xe4b3af:0xffffff;
            const count=z>3.2?Math.round(z/2):1;
            for(let i=0;i<count;i++){
                const a=(i+1)*z/count,b=i*z/count;
                let material=finish[k];
                if(material===5)material=9;
                else if(indoors)material=11;
                else if((dy?x:y)%3===1)material=9;
                else if(i>0)material=1;
                m.face(side(a,-.5),side(a,.5),side(b,.5),side(b,-.5),color,material);
            }
        }
    }
    for(const t of towers)towerTop(m,t);
    // A and B stay in the same compass directions from both gates.
    for(const [x,y,z,sign] of [[30.5,40.42,2.12,1],[29.5,13.98,2.12,-1],[30.5,26.02,2.5,1],[30.5,22.98,2.5,-1]]){
        const point=(u,v)=>[x+sign*u,y,z+v];
        m.face(point(-1.34,.33),point(1.34,.33),point(1.34,-.33),point(-1.34,-.33),0xffffff,sign>0?7:12);
        for(const delta of [-1.1,1.1])m.ring(x+delta,y,z+.33,.017,.017,.32,0x482439,5);
    }
    for(const {x,y} of halls){
        m.box(x,y,2.12,7,8,.23,0xd5a382,6,9);
        m.flat(x+.05,y+.05,.012,6.9,7.9,0xf7cfa2,8);
        for(const sy of [y-.02,y+8.02]){
            m.face([x+2.7,sy,2.3],[x+5.3,sy,2.3],[x+5.3,sy,1.66],[x+2.7,sy,1.66],0xffffff,x<20?13:14);
        }
        for(const a of [x+1.5,x+5.5])for(const b of [y+2.5,y+5.5]){
            m.ring(a,b,1.74,.025,.025,.4,0x6c3835);
            m.ring(a,b,1.56,.09,.16,.24,0xffb43d,6);
            m.ring(a,b,1.54,.1,.12,.05,0x7b3542);
        }
        for(let i=0;i<6;i++){
            const a=x+1.39+i*.72,b=y+1.4;
            if(i>1&&i<5)continue;
            m.ring(a,b,.03,.18,.29,.42,0xc95a3c);
            m.ring(a,b,.45,.29,.11,.17,0xff9c5e);
            m.ring(a,b,.61,.13,.13,.05,0x752e35);
        }
    }
    for(const {x,y} of galleries){
        m.box(x,y+2,3.41,5,5,.14,0xe39a64,6,9);
        for(const a of [x,x+4.78])for(const b of [y+2,y+4.38,y+6.78]){
            m.box(a,b,1.94,.22,.22,1.48,0xe49b60,15,9);
        }
        for(const sy of [y-5,y+9]){
            for(let j=0;j<5;j++)for(const a of [x+2,x+3.9]){
                m.box(a,sy+j,0,.1,1,ground(a,sy+j+.5)+.12,0xffc77e);
            }
        }
    }
    for(const {x,y} of trees){
        m.ring(x,y,0,.35,.48,.55,0xcd6944);
        m.ring(x,y,.54,.49,.49,.09,0xfaaa56);
        m.ring(x,y,.63,.16,.085,1.19,0x673834);
        for(let i=0;i<6;i++){
            const a=x+Math.sin(i*2.4)*.39,b=y+Math.cos(i*2.4)*.38,h=1.3+i*.1;
            m.ring(a,b,h,.2,.53,.43,0x1f6152,7);
            m.ring(a,b,h+.43,.53,.16,.49,i%2?0x55804c:0x89a842,7);
            m.ring(a+.5*Math.sin(i),b+.5*Math.cos(i),h+.33,.09,.082,.16,0xff9727,7);
        }
    }
    // Brightly painted shutters and overhanging eaves above the gallery entrances.
    for(const {x,y} of galleries){
        for(const sy of [y+.02,y+8.98]){
            m.box(x+1.65,3<sy-y?sy-.3:sy,3.02,2.7,.32,.16,0x814144);
            for(const dx of [1.9,4.1]){
                m.box(x+dx,sy,1.62,.12,.16,1.5,0x573241);
                m.ring(x+dx+.06,sy+.09,2.72,.14,.14,.19,0xffb73e,6);
            }
        }
    }
    // Tiered tiled fountain, bright water and brass spout at A.
    m.ring(9,19,0,1.11,1.25,.53,0x397c91,12);
    m.ring(9,19,.53,1.28,1.28,.095,0xffd18a,12);
    m.ring(9,19,.625,1.14,1.14,.02,0x6ce4dd,12);
    m.ring(9,19,.645,.44,.17,.84,0xe7a361);
    m.ring(9,19,1.48,.23,.77,.29,0x2c8b94);
    m.ring(9,19,1.77,.8,.8,.08,0xffba67);
    m.ring(9,19,1.85,.73,.73,.03,0x79eee5);
    m.ring(9,19,1.88,.12,.05,.55,0xffc96c);
    for(let j=0;j<10;j++){
        const a=tau*j/10;
        m.ring(9+.67*Math.cos(a),19+.67*Math.sin(a),.66,.025,.047,1.18,0x76e4fc,5);
    }
    for(const s of sites)courtyard(m,s.x,s.y,s.id==='A'?0x33879a:0xc03b35);
    // Fabric spans the larger streets without blocking the paths below.
    for(const {x,y,w,color} of awnings){
        for(let j=0;j<w*2;j++){
            const px=x+j*.5;
            const a=3.4-.52*Math.sin(Math.PI*j/(w*2)),b=3.4-.52*Math.sin(Math.PI*(j+1)/(w*2));
            const dye=j%2?0xffd597:color?0x268888:0xcd334e;
            m.face([px,y,a],[px+.5,y,b],[px+.5,y+1.4,b-.35],[px,y+1.4,a-.35],dye);
            m.face([px,y+1.4,a-.35],[px+.5,y+1.4,b-.35],[px+.5,y+1.4,b-.55],[px,y+1.4,a-.55],dye);
        }
        for(const px of [x,x+w])m.ring(px,y+.7,0,.045,.045,3.51,0x562332,5);
    }
}

export function paintings(facades,paving){
    const el=document.createElement('canvas');el.width=el.height=2048;
    const c=el.getContext('2d');
    c.fillStyle='#fff';c.fillRect(0,0,2048,2048);
    const at=n=>c.setTransform(1,0,0,1,n%4*512,(n>>2)*512);
    for(const [i,x] of [0,444,888,1335].entries()){
        at(i);c.drawImage(facades,x+2,0,436,887,0,0,512,512);
    }
    for(const i of [4,5]){at(i);c.drawImage(paving,i===4?889:0,0,885,887,0,0,512,512);}
    at(6);
    for(let j=0;j<12;j++)c.drawImage(facades,0,0,368,19,0,j*43,512,43);

    at(8);
    for(let j=0;j<8;j++)for(let i=0;i<8;i++){
        c.fillStyle=(i+j)%2?'#337487':'#ffebac';c.fillRect(i*64,j*64,64,64);
        c.fillStyle=(i+j)%2?'#7fb0ab':'#daa66a';
        c.beginPath();c.arc(32+i*64,32+j*64,17,0,tau);c.fill();
    }
    at(9);c.drawImage(facades,463,97,100,720,0,0,512,512);
    at(10);c.fillStyle='#be7048';c.fillRect(0,0,512,512);
    c.translate(256,256);c.scale(.61,1);
    for(const [r,col] of [[233,'#55213c'],[211,'#ffda83'],[192,'#25334c']]){
        c.fillStyle=col;c.beginPath();c.arc(0,0,r,0,tau);c.fill();
    }
    c.fillStyle='#ffdb70';
    for(let i=0;i<12;i++){c.rotate(tau/12);c.fillRect(-7,-174,14,33);}
    c.rotate(-.63);c.fillRect(-9,-112,18,117);c.rotate(1.75);c.fillRect(-6,-156,12,171);
    at(11);c.drawImage(facades,0,332,431,552,0,0,512,512);
    for(const n of [7,12]){
        at(n);
        c.scale(1,4);c.fillStyle='#241933';c.fillRect(0,0,512,128);
        c.strokeStyle='#f4c478';c.lineWidth=3;c.strokeRect(8,7,496,114);
        c.font='bold 86px Georgia';c.textAlign='center';
        for(const side of [-1,1]){
            const a=side===(n===7?-1:1);
            c.fillStyle=a?'#75e5e4':'#ff9b62';
            c.fillText(a?'A':'B',256+side*88,94);
            c.beginPath();c.moveTo(256+side*213,64);c.lineTo(256+side*159,32);
            c.lineTo(256+side*159,96);c.fill();
        }
        c.fillStyle='#f4c478';c.fillRect(255,19,3,90);
    }
    for(const [n,text] of [[13,'CERAMICS'],[14,'PRESS HOUSE']]){
        at(n);c.fillStyle=n===13?'#103e54':'#60213d';c.fillRect(0,0,512,512);
        c.strokeStyle=c.fillStyle='#ffdaa3';c.lineWidth=7;c.strokeRect(10,18,492,476);
        c.font='bold 61px Georgia';c.textAlign='center';c.scale(1,3.6);c.fillText(text,256,91,458);
    }
    return el;
}
