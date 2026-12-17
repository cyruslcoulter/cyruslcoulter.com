import {furnishings,dressMarket} from './market-props.js';
import {W,H,map,roofs,finish,stairs,ceiling,cell,ground,sites,halls,galleries,towers,trees,awnings} from './districts.js';
const tau=2*Math.PI;
const colors=new Map();
function tint(n){
    if(!colors.has(n))colors.set(n,[(n>>16)/255,((n>>8)&255)/255,(n&255)/255]);
    return colors.get(n);
}

// Atlas UVs occupy [0,1). Imported trim sheets use [1,2), material IDs
// start at 16. The static builder indexes faces and reuses shared vertices.
export class Mesh {
    constructor(size,indexed=false){this.data=new Float32Array(size);this.n=0;this.indices=indexed?[]:null;}
    reserve(count){
        if(this.n+count<=this.data.length)return;
        const next=new Float32Array(Math.max(this.n+count,this.data.length*2));
        next.set(this.data);this.data=next;
    }
    face(a,b,c,d,color,texture=15,light=1){
        const rgb=tint(color),u=(texture%4)*.25+.001,v=(texture>>2)*.25+.001;
        this.reserve(48);
        const out=this.data;
        if(this.indices){
            const k=this.n/8;
            this.indices.push(k,k+1,k+2);
            if(d!==c&&a!==d)this.indices.push(k,k+2,k+3);
        }
        for(let i=0;i<6;i++){
            if(this.indices&&(i===3||i===4))continue;
            const p=i===0||i===3?a:i===1?b:i===5?d:c;
            out[this.n++]=p[0];out[this.n++]=p[1];out[this.n++]=p[2];
            out[this.n++]=texture>15?texture:u+(p===b||p===c ? .248:0);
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
    ring(x,y,z,r,top,h,color,n=10,material=15){
        const pt=(i,r,z)=>[x+Math.cos(i*tau/n)*r,y+Math.sin(i*tau/n)*r,z];
        for(let i=0;i<n;i++){
            const a=pt(i,top,z+h),b=pt(i+1,top,z+h);
            this.face(a,b,pt(i+1,r,z),pt(i,r,z),color,material,.92+.08*Math.cos((i+.5)*tau/n+.85));
            if(top)this.face(a,b,[x,y,z+h],[x,y,z+h],color,material);
        }
    }
}
function courtyard(m,x,y,color){
    for(let i=0;i<12;i++){
        const t=i*tau/12;
        const p=(r,a)=>[x+r*Math.cos(a),y+r*Math.sin(a),.009];
        m.face(p(1.44,t),p(2.06,t+.26),p(1.44,t+.524),p(.64,t+.26),color,19);
        m.face(p(1.52,t),p(2.16,t+.26),p(2.06,t+.26),p(1.44,t),0xffd08b,19);
        m.face(p(.53,t),p(.64,t+.26),p(.53,t+.524),p(.42,t+.26),0xffdc8e,19);
    }
}
function towerTop(m,{x,y,size,top:z,clock}){
    const r=size*.5;
    m.box(x-r-.1,y-r-.1,z,size+.2,size+.2,.18,0xc67852);
    m.box(x-r,y-r,z+.18,size,size,1.75,0xffdeab,17,clock?10:17);
    m.box(x-r-.12,y-r-.12,z+1.88,size+.24,size+.24,.16,0x713448);
    if(clock){
        for(const sign of [-1,1]){
            for(const s of [-1,1]){
                m.box(x+s*(r-.16)-.077,y+sign*r-.043,1.86,.154,.086,z-1.8,0xce945d,17,17);
            }
            const fy=y+sign*(r+.054);
            m.face([x-.45,fy,z-.44],[x+.45,fy,z-.44],[x+.45,fy,3.2],[x-.45,fy,3.2],0x205765,24);
            for(let j=0;j<8;j++){
                const q=j*tau/8;
                const p=(a,d)=>[x+Math.cos(a)*d,fy+.01*sign,4.52+Math.sin(a)*d];
                m.face(p(q,.13),p(q+.39,.36),p(q+.785,.13),p(q+.39,.07),0xffc060,21);
            }
        }
        for(const h of [3.01,z-.35])m.box(x-r-.048,y-r-.048,h,size+.096,size+.096,.11,0xf6d098,17,17);
    }
    m.ring(x,y,z+2,r*1.4,r*.55,1.15,clock?0x37708a:0xcf4c37,8);
    m.ring(x,y,z+3.15,r*.55,.03,.55,0xbd704f);
    m.ring(x,y,z+3.7,.13,0,.45,0xffd467);
}
// Street elevations use a consistent storey height. Doors, windows, sills
// and coping project real shadows instead of repeating a photograph per cell.
function elevation(m,x,y,dx,dy,z,style,indoor){
    const X=x+.5+dx*.5,Y=y+.5+dy*.5;
    const pt=(s,h,d)=>[X+dy*s+dx*d,Y-dx*s+dy*d,h];
    const face=(a,b,low,high,d,color,material=17)=>{
        m.face(pt(a,high,d),pt(b,high,d),pt(b,low,d),pt(a,low,d),color,material);
    };
    function relief(a,b,lo,hi,d,tint,mat=17,back=0){
        face(a,b,lo,hi,d,tint,mat);
        for(const s of [a,b])m.face(pt(s,hi,back),pt(s,hi,d),pt(s,lo,d),pt(s,lo,back),tint,mat,.86);
        for(const h of [lo,hi])m.face(pt(a,h,d),pt(b,h,d),pt(b,h,back),pt(a,h,back),tint,mat,h===lo?.63:1);
    }
    const i=dy?x:y,k=(dx?x:y),n=(i+k*9)%7;
    const wall=indoor?0xf5cb98:[0xf3c18c,0xffe1b6,0xde8161,0xe8aa75,0xcfa780,0xe7c49b][style];
    const trim=style%2?0x2c7479:0x38546b;
    const cream=0xffdeb0,oak=0x8f4c35;
    face(-.5,.5,0,z,0,wall);
    relief(-.5,.5,.005,.21,.018,0xaf785a);
    relief(-.5,.5,.21,.252,.029,cream);
    if(style===5){relief(-.5,.5,z-.09,z,.037,cream);return;}
    if(indoor){
        face(-.5,.5,.254,.66,.012,0xbbc7bf,8);
        relief(-.5,.5,.66,.72,.032,oak,18);
        if(i%2===0)relief(-.06,.06,0,z,.035,oak,18);
        return;
    }
    relief(-.51,.51,z-.17,z-.093,.065,0x884632,18);
    relief(-.54,.54,z-.095,z+.018,.112,0xb96140);
    if(z>2.55&&style!==2)relief(-.5,.5,1.69,1.76,.042,cream);
    const corner=!map[cell(x+dy,y-dx)]||!map[cell(x-dy,y+dx)];
    if(corner&&n%3===0){
        for(let j=0;j<z-.28;j+=.265)relief(-.15,.12+(j%.53>.1?.08:0),j,j+.25,.035,0xebbc94);
    }else if(!corner&&n%3===1){
        // Recessed arched gate with sandstone voussoirs and iron fittings.
        face(-.38,.38,0,1.03,.037,0x995333,18);
        const arc=(r,a,d)=>pt(r*Math.cos(a),1.02+r*Math.sin(a),d);
        for(let j=0;j<12;j++){
            const a=j*Math.PI/12,b=a+.256;
            m.face(arc(.38,a,.036),arc(.38,b+.006,.036),pt(0,1.02,.036),pt(0,1.02,.036),0x995333,18);
            m.face(arc(.37,a,.078),arc(.465,a,.078),arc(.465,b,.078),arc(.37,b,.078),j%3?cream:0xe5b790,17);
            m.face(arc(.37,a,.078),arc(.37,b,.078),arc(.37,b,.03),arc(.37,a,.03),oak,17);
        }
        for(const s of [-1,1]){
            relief(s*.375,s*.465,0,1.027,.078,cream);
            for(const h of [.2,.83])face(.16*s,.37*s,h,h+.04,.047,0x4d3933,21);
            relief(.048*s,.09*s,.54,.60,.064,0xc79443,21);
        }
        face(-.008,.008,0,1.395,.046,0x3e2b28);
        relief(-.42,.42,.01,.049,.108,cream);
    }else if(n===2||n===5||corner&&n%2===1){
        // Shuttered storefronts with short canvas shades, timber reveals
        // and chamfered stone counters.
        face(-.42,.42,.34,1.31,.021,0x462f30,18);
        for(const s of [-1,1]){
            relief(.386*s,.438*s,.31,1.34,.063,oak,18);
            face(.016*s,.361*s,.397,1.26,.034,n===2?trim:0xab623f,18);
            for(let j=0;j<3;j++)face(.018*s,.37*s,.48+j*.31,.523+j*.31,.04,0x623d2c,18);
        }
        relief(-.45,.45,.296,.381,.113,cream);
        m.face(pt(-.45,.381,.113),pt(.45,.381,.113),pt(.45,.402,.083),pt(-.45,.402,.083),cream,17);
        for(let j=0;j<7;j++){
            const a=-.476+.136*j,b=a+.136;
            const hue=j%2?0xffdea0:style%2?0x337882:0xc24735;
            m.face(pt(a,1.62,.02),pt(b,1.62,.02),pt(b,1.388,.318),pt(a,1.388,.318),hue,24);
            m.face(pt(a,1.389,.318),pt(b,1.389,.318),pt(b,1.311,.318),pt(a,1.311,.318),hue,24);
        }
        relief(-.48,.48,1.58,1.66,.095,oak,18);
    }
    function casement(h){
        relief(-.28,.28,h,h+.741,.039,0x533d36,18);
        face(-.236,.236,h+.048,h+.694,.042,0x537080,20);
        face(-.014,.014,h+.048,h+.7,.045,cream);
        face(-.24,.24,h+.422,h+.448,.045,cream);
        for(const s of [-1,1]){
            relief(.286*s,.472*s,h,h+.749,.067,trim,18);
            for(let j=0;j<4;j++)face(.304*s,.454*s,h+.069+j*.17,h+.093+j*.17,.069,0x142f40);
        }
        relief(-.32,.32,h-.057,h+.014,.108,cream);
        relief(-.319,.319,h+.742,h+.788,.07,cream);
    }
    if(!corner&&n%3===0)casement(.66);
    if(z>2.85&&n%2===0)casement(z-1.12);
    if(n===4&&z>3){
        relief(-.49,.49,z-1.24,z-1.16,.31,oak,18);
        for(let j=-4;j<=4;j++)face(.11*j-.009,.11*j+.009,z-1.16,z-.66,.288,0x343041,21);
        relief(-.49,.49,z-.699,z-.658,.301,0x333742,21,.28);
    }
}

function skyline(m){
    // Catenary runs, porcelain insulators and festival bunting.
    for(const [x,y,w,h,flags] of [[27.8,44,5.4,2.75,1],[27.8,42,5.4,2.57,0],[28.8,10,3.5,2.4,1],
        [15.6,18.7,7.7,2.66,1],[15.8,27,8.5,3.16,0],[46.7,19,8.6,2.6,1],[26.8,29,7.4,2.82,0],
        [26.8,20.4,7.4,3,1],[19.6,44.95,3.6,2.74,0],[10.8,45,3.45,2.63,1]]){
        const pt=(t,d=0)=>[x+w*t,y+.06*Math.sin(t*7),h-t*(1-t)*1.38-d];
        for(let j=0;j<24;j++){
            let t=j/24,u=(j+1)/24;
            m.face(pt(t),pt(u),pt(u,.016),pt(t,.016),0x42333b,21);
            if(flags&&!(j%2)){
                const tip=pt(t+.035,.21+.08*Math.sin(j));
                tip[1]+=.085;
                m.face(pt(t),pt(t+.067),tip,tip,[0xd54f36,0x2b8789,0xffc254][j%3],24);
            }
        }
        for(const a of [x,x+w]){
            m.ring(a,y,h-.49,.026,.022,.61,0x543b34,6);
            m.ring(a,y,h,.046,.046,.05,0xdad5aa,6);
        }
    }
    for(const [x,y] of [[25,43],[36,43],[14,44],[22,5],[34,17],[49,12],[6,45],[15,36]]){
        const z=roofs[cell(x,y)];
        m.box(x-.32,y-.28,z,.64,.56,.71,0xe3ac82,17,17);
        m.box(x-.37,y-.33,z+.66,.74,.66,.103,0x9a5746,17,17);
        for(const d of [-.15,.15])m.ring(x+d,y,z+.76,.104,.081,.24,0xb87055,12);
        m.ring(x+.55,y,z,.017,.012,1.74,0x403b40,6);
        for(let j=0;j<3;j++)m.box(x+.21,y,z+1.62-.16*j,.68,.025,.018,0x4b4743,21,21);
    }
}

export function architecture(m,models){
    const place=furnishings(m,models);
    dressMarket(m,place,halls);
    skyline(m);
    for(let y=0;y<H;y+=4)for(let x=0;x<W;x+=4)m.flat(x,y,0,4,4,0xffffff,x>=24&&x<36||y>=16&&y<24?19:16);
    for(let k=0;k<map.length;k++){
        const x=k%W,y=k/W|0,z=roofs[k];
        if(stairs[k]){
            for(let j=0;j<3;j++){
                const top=ground(x+.5,y+(j+.5)/3);
                m.box(x,y+j/3,0,1,1/3,top,0xf7dec5,16,17);
            }
        }else if(!map[k]&&ground(x,y)>0)m.box(x,y,0,1,1,ground(x,y),0xc49e7a,16,17);
        if(map[k]===2)place('crate',x+.5,y+.5,0,z,(x+y)%4*Math.PI*.5,0xffffff,1,1);
        if(map[k]!==1)continue;
        m.flat(x,y,z,1,1,0xd69468,18);
        for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]){
            const nx=x+dx,ny=y+dy;
            const next=cell(nx,ny);
            if(nx<0||nx>=W||ny<0||ny>=H||roofs[next]>=z)continue;
            elevation(m,x,y,dx,dy,z,finish[k],ceiling[next]&&!ground(nx,ny));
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
        m.box(x,y,2.12,7,8,.23,0xd5b896,17,17);
        m.flat(x+.05,y+.05,.012,6.9,7.9,0xf8f3e5,8);
        for(const sy of [y-.02,y+8.02]){
            m.face([x+2.7,sy,2.3],[x+5.3,sy,2.3],[x+5.3,sy,1.66],[x+2.7,sy,1.66],0xffffff,x<20?13:14);
        }
        for(const a of [x+1.5,x+5.5])for(const b of [y+2.5,y+5.5]){
            m.ring(a,b,1.74,.025,.025,.4,0x6c3835);
            m.ring(a,b,1.56,.09,.16,.24,0xffb43d,8,22);
            m.ring(a,b,1.54,.1,.12,.05,0x7b3542);
        }
    }
    for(const {x,y} of galleries){
        m.box(x,y+2,3.41,5,5,.14,0xffc290,17,17);
        for(const a of [x,x+4.78])for(const b of [y+2,y+4.38,y+6.78]){
            m.box(a,b,1.94,.22,.22,1.48,0xffcb94,17,17);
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
        const orange=x>40;
        place(orange?'orange':'elm',x,y,.6,orange?2.67:2.96,x*.44,orange?0x90ae58:0x72a87e);
        m.ring(x,y,.634,.432,.424,.035,0x654237,14);
        for(let j=0;j<13;j++){
            const a=tau*j/13;
            m.ring(x+.47*Math.cos(a),y+.47*Math.sin(a),.32,.023,.026,.18,0x459497,5);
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
    m.ring(9,19,0,1.11,1.25,.53,0x397c91,32,17);
    m.ring(9,19,.53,1.28,1.28,.095,0xffd18a,32,17);
    m.ring(9,19,.625,1.14,1.14,.02,0x6ce4dd,36,23);
    for(let j=0;j<48;j++){
        const t=tau*j/48;
        const pt=(a,z)=>[9+(1.122+z*.26)*Math.sin(a),19+(1.122+z*.26)*Math.cos(a),z];
        m.face(pt(t,.48),pt(t+.126,.48),pt(t+.126,.09),pt(t,.09),j%3?0x2896a8:0xefe2b9,17);
    }
    m.ring(9,19,.645,.44,.17,.84,0xe7a361,24,17);
    for(const [h,r] of [[.68,.47],[.765,.425],[1.36,.257],[1.425,.264],[1.722,.757]]){
        m.ring(9,19,h,r,r-.009,.048,0xedc385,28,21);
    }
    m.ring(9,19,1.48,.23,.77,.29,0x2c8b94,32,17);
    m.ring(9,19,1.77,.8,.8,.08,0xffba67,32);
    m.ring(9,19,1.85,.73,.73,.03,0x79eee5);
    m.ring(9,19,1.88,.12,.05,.55,0xffc96c);
    for(let j=0;j<10;j++){
        const a=tau*j/10;
        const pt=(t,d)=>[9+(.72+t*.29)*Math.cos(a+d),19+(.72+t*.29)*Math.sin(a+d),1.865-t*t*1.22];
        for(let j=0;j<10;j++)m.face(pt(j*.1,-.038),pt(j*.1,.038),pt((j+1)*.1,.028),pt((j+1)*.1,-.028),0xb2ffff,23);
        m.ring(...pt(1,0),.11,.046,.03,0xbdf5f4,9,23);
    }
    for(const s of sites)courtyard(m,s.x,s.y,s.id==='A'?0x33879a:0xc03b35);
    // Fabric spans the larger streets without blocking the paths below.
    for(const {x,y,w,color} of awnings){
        for(let j=0;j<w*2;j++){
            const px=x+j*.5;
            const a=3.4-.52*Math.sin(Math.PI*j/(w*2)),b=3.4-.52*Math.sin(Math.PI*(j+1)/(w*2));
            const dye=j%2?0xffd597:color?0x268888:0xcd334e;
            m.face([px,y,a],[px+.5,y,b],[px+.5,y+1.4,b-.35],[px,y+1.4,a-.35],dye,24);
            m.face([px,y+1.4,a-.35],[px+.5,y+1.4,b-.35],[px+.5,y+1.4,b-.55],[px,y+1.4,a-.55],dye,24);
        }
        for(const px of [x,x+w])m.ring(px,y+.7,0,.045,.045,3.51,0x562332,5);
    }
}

export function paintings(){
    const el=document.createElement('canvas');el.width=el.height=2048;
    const c=el.getContext('2d');
    c.fillStyle='#fff';c.fillRect(0,0,2048,2048);
    const at=n=>c.setTransform(1,0,0,1,n%4*512,(n>>2)*512);

    at(8);
    c.fillStyle='#917566';c.fillRect(0,0,512,512);
    for(let j=0;j<16;j++)for(let i=0;i<16;i++){
        c.save();c.translate(i*32,j*32);c.scale(.5,.5);
        c.fillStyle=(i+j)%2?'#acb7ab':'#dbc9b3';c.fillRect(1,1,62,62);
        c.fillStyle=(i+j)%2?'#7fb0ab':'#daa66a';
        c.translate(32,32);
        c.beginPath();
        for(let n=0;n<16;n++){
            const a=tau*n/16,r=n%2?13:26;
            c.lineTo(Math.cos(a)*r,Math.sin(a)*r);
        }
        c.fill();c.fillStyle='#355664';c.fillRect(-4,-4,8,8);
        c.restore();
    }
    at(10);c.fillStyle='#be7048';c.fillRect(0,0,512,512);
    c.translate(256,256);c.scale(.61,1);
    for(const [r,col] of [[233,'#55213c'],[211,'#ffda83'],[192,'#25334c']]){
        c.fillStyle=col;c.beginPath();c.arc(0,0,r,0,tau);c.fill();
    }
    c.fillStyle='#ffdb70';
    for(let i=0;i<12;i++){c.rotate(tau/12);c.fillRect(-7,-174,14,33);}
    c.rotate(-.63);c.fillRect(-9,-112,18,117);c.rotate(1.75);c.fillRect(-6,-156,12,171);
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
