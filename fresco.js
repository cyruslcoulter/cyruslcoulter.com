import {W,H,map,sites,cast,clamp,gear,angle,dist,wrap} from './sunmarket.js';

function canvas(w,h){
    const el=document.createElement('canvas');
    el.width=w;el.height=h;
    return el.getContext('2d');
}
const tau=2*Math.PI;
function poly(c,color,...xy){
    c.fillStyle=color;c.beginPath();c.moveTo(xy[0],xy[1]);
    for(let i=2;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1]);
    c.closePath();c.fill();
}
function rect(c,color,x,y,w,h){c.fillStyle=color;c.fillRect(x,y,w,h);}
function disk(c,color,x,y,r,ry=r){
    c.fillStyle=color;c.beginPath();c.ellipse(x,y,r,ry,0,0,tau);c.fill();
}
function altar(id,active){
    const c=canvas(180,232);
    const tint=active?'#ff6939':'#ffd157';
    disk(c,'#53233b66',90,216,88,13);
    poly(c,'#492542',20,216,43,175,139,175,161,216);
    rect(c,tint,26,200,130,6);
    rect(c,'#ffdf88',36,170,108,12);
    poly(c,tint,21,83,90,5,159,83,90,162);
    poly(c,active?'#9d2546':'#341d43',34,83,90,18,146,83,90,148);
    c.textAlign='center';c.font='bold 76px Georgia';c.fillStyle='#fff1aa';c.fillText(id,90,107);
    return c.canvas;
}
async function texture(file){
    const image=new Image();
    image.src='/'+file+'.webp';
    await image.decode();
    return image;
}
function region(sheet,x,y,w,h,width=w,height=h){
    const c=canvas(width,height);
    c.drawImage(sheet,x,y,w,h,0,0,width,height);
    return c.canvas;
}
function skylineStrip(image){
    const w=image.width,h=image.height,c=canvas(w*2,h);
    c.drawImage(image,0,0);
    c.translate(2*w,0);c.scale(-1,1);
    c.drawImage(image,0,0);
    return c.canvas;
}
function courier(sheet,team,back,frame){
    const x=[0,401,768,1152][team*2+Number(back)],y=team?139:80;
    const c=canvas(250,440);
    disk(c,'#36174086',125,428,91,10);
    const step=[0,1,0,-1][frame];
    const top=y,base=team?926:934;
    const split=Math.round((base-top)*.68);
    // The torso holds its pose on the beat. Each foot has an independent stride.
    const stride=Math.abs(step)*5;
    for(const side of [0,1]){
        const kick=(side?1:-1)*step;
        c.drawImage(sheet,x+side*186,top+split,186,base-top-split,
            16+109*side+kick*6,286+stride,109,142-stride-Math.max(kick,0)*17);
    }
    c.drawImage(sheet,x,top,372,split+1,16,5+stride,218,282);
    return c.canvas;
}
function held(c,item,t,flash,art){
    const kick=flash*1.9;
    const family=item.group;
    c.translate(0,kick*55);
    const k=1+(item.id%3)*.045;
    const size=(family===0?316:376)*k;
    const x=family===2?26:16,y=family===5?-48:family===0?45:18;
    if(flash>.02&&family!==5){
        c.save();
        c.translate(x+25,y+26);
        c.rotate(Math.floor(t*12)*.38);
        for(let i=0;i<10;i++){
            c.rotate(tau/10);
            const length=(i%2?98:55)*flash*9;
            poly(c,i%2?'#ff912a':'#fff473',0,0,length,-5,26,12,-8,28);
        }
        disk(c,'#fffadd',0,0,22);
        c.restore();
    }
    c.drawImage(art[family],x,y,size,size);
}
function floorTexture(paving){
    const c=canvas(512,512);
    c.drawImage(paving,0,0,885,887,0,0,512,512);
    const src=c.getImageData(0,0,512,512).data;
    const out=new Uint32Array(512*512*2);
    for(let i=0;i<262144;i++){
        const j=i*4;
        out[i]=(255<<24)|(src[j+2]<<16)|(src[j+1]<<8)|src[j];
        out[262144+i]=(255<<24)|((src[j+2]*.5+55)<<16)|((src[j+1]*.47)<<8)|(src[j]*.51);
    }
    return out;
}

export async function renderer(display,radar){
    const [backdrop,facades,paving,actors,gearArt]=await Promise.all(
        ['panorama','facades','paving','couriers','relics'].map(texture));
    const c=display.getContext('2d',{alpha:false,willReadFrequently:true}),m=radar.getContext('2d');
    const skyline=skylineStrip(backdrop);
    const walls=[0,444,888,1335].map(x=>region(facades,x+2,0,436,887));
    walls.push(region(paving,889,0,885,887));
    const figures=Array.from({length:16},(_,i)=>courier(actors,i>>3,i%8>=4,i%4));
    const art=Array.from({length:6},(_,i)=>region(gearArt,i%3*512+2,Math.floor(i/3)*512+2,508,508));
    const shrines=sites.map(s=>[altar(s.id,false),altar(s.id,true)]);
    const floor=floorTexture(paving);
    // Project the market's walls onto the paving once, including the corners.
    const scale=80, stride=W*scale;
    const shadows=canvas(stride,H*scale);
    shadows.scale(scale,scale);
    map.forEach((tile,i)=>{
        if(!tile)return;
        const x=i%W, y=Math.floor(i/W), dx=tile===2 ? .72 : 1.46,dy=dx*.64;
        poly(shadows,'black',x,y,x+1,y,x+1,y+1,x+1-dx,y+1+dy,x-dx,y+1+dy,x-dx,y+dy);
    });
    const ink=shadows.getImageData(0,0,stride,H*scale).data;
    const shade=new Uint8Array(stride*H*scale);
    for(let i=0;i<shade.length;i++)shade[i]=ink[i*4+3]>127;
    shadows.canvas.width=1;
    let w,h,z,data,pixels,vignette;
    function resize(){
        const ratio=Math.min(devicePixelRatio,1280/innerWidth,800/innerHeight);
        w=display.width=Math.floor(innerWidth*ratio);
        h=display.height=Math.floor(innerHeight*ratio);
        z=new Float32Array(w);
        data=c.createImageData(w,h);
        pixels=new Uint32Array(data.data.buffer);
        vignette=c.createRadialGradient(w/2,h/2,h*.23,w/2,h/2,Math.hypot(w,h)*.54);
        vignette.addColorStop(0,'#35122b00');vignette.addColorStop(1,'#300c3699');
    }
    resize();
    window.addEventListener('resize',resize);
    function draw(g,fx){
        const p=g.view, player=g.me;
        const item=gear[player.slots[player.slot]];
        const zoom=p===player&&p.zoom?item.zoom:1;
        const fov=Math.min(1.035,.69*w/h)/zoom;
        const lens=w/(2*fov);
        const mid=(h/2+(p.pitch||0)*lens)|0;
        const vx=Math.cos(p.face),vy=Math.sin(p.face);
        const rx=-vy*fov, ry=vx*fov;
        const sw=skyline.width*Math.atan(fov)/Math.PI;
        const sx=((p.face/tau+1.45)*skyline.width-sw/2)%skyline.width;
        const sh=lens*1.26;
        rect(c,'#351739',0,0,w,h);
        for(let i=-1;i<=1;i++)c.drawImage(skyline,(skyline.width*i-sx)*w/sw,mid-sh,skyline.width*w/sw+1,sh+1);
        const ground=clamp(mid+1,0,h);
        for(let y=ground;y<h;y++){
            const d=Math.min(50,lens*.68/(y-mid));
            const dx=2*rx*d/w,dy=2*ry*d/w;
            let a=p.x+(vx-rx)*d,b=p.y+(vy-ry)*d;
            for(let i=y*w;i<(y+1)*w;i++,a+=dx,b+=dy){
                const dark=shade[(a*scale|0)+(b*scale|0)*stride];
                pixels[i]=floor[(a*128&511)+(b*128&511)*512+(dark?262144:0)];
            }
        }
        if(ground<h)c.putImageData(data,0,0,0,ground,w,h-ground);
        for(let i=0;i<w;i++){
            const sweep=2*i/w-1;
            const hit=cast(p,vx+rx*sweep,vy+ry*sweep);
            z[i]=hit.d;
            const unit=lens/hit.d;
            const height=hit.tile===2?1.12:1.92+((hit.x*7+hit.y*13)%5)*.16;
            const top=mid-unit*(height-.68);
            const size=unit*height;
            const index=hit.tile===2?4:(hit.x*31+hit.y*7+Math.floor(hit.y/2))%4;
            const wall=walls[index];
            c.drawImage(wall,Math.min(wall.width-1,hit.u*wall.width|0),0,1,wall.height,i,top,1,size+1);
            if(hit.side)rect(c,'#2d17586e',i,top,1,size+1);
            if(hit.d>4)rect(c,hit.d>11?'#ffac8744':'#ffc39519',i,top,1,size+1);
        }
        const decals=[];
        function project(o){
            const a=o.x-p.x,b=o.y-p.y,d=a*vx+b*vy;
            return {d,x:w/2+(b*vx-a*vy)*lens/d,unit:lens/d};
        }
        function sprite(o,art,height,width,tag,flash,hit){
            const {x,d,unit}=project(o);
            if(d<.2||x+unit<0||x-unit>w)return;
            const left=x-unit*width/2,top=mid+unit*(.68-height);
            decals.push({d,paint(){
                let start=-1;
                const end=Math.min(w,Math.ceil(left+unit*width));
                for(let i=Math.max(0,Math.floor(left));i<=end;i++){
                    if(i<end&&z[i]>=d-.04){
                        if(start<0)start=i;
                    }else if(start>=0){
                        c.save();
                        c.beginPath();c.rect(start,0,i-start,h);c.clip();
                        c.drawImage(art,left,top,unit*width,unit*height);
                        if(flash)disk(c,'#fff7a1',x,top+unit*.51,unit*.08);
                        if(hit){
                            poly(c,'#ffdf91',x-unit*.48,top,x+unit*.1,top+unit*.3,x-unit*.25,top+unit*.22);
                            poly(c,'#fffaca',x+unit*.42,top+unit*.7,x-unit*.08,top+unit*.4,x+unit*.2,top+unit*.48);
                        }
                        c.restore();start=-1;
                    }
                }
                if(tag&&z[Math.floor(x)]>=d){
                    const col=tag==='ally'?'#81ffdc':'#ff455e';
                    poly(c,col,x-6,top-10,x+6,top-10,x,top-3);
                }
            }});
        }
        sites.forEach((s,i)=>sprite(s,shrines[i][+(g.lit===s)],1.28,1));
        for(const b of g.units){
            if(b===p||!b.hp)continue;
            const back=Math.abs(wrap(angle(p,b)-b.face))<1.45;
            const idx=b.team*8+(back?4:0)+(Math.floor(b.walk*10)%4);
            sprite(b,figures[idx],1.04,.62,b.team===p.team?'ally':'rival',b.flash,b.hit);
        }
        decals.sort((a,b)=>b.d-a.d).forEach(o=>o.paint());
        // A short, six-pose burst of painted feathers when a courier leaves the round.
        for(const burst of g.bursts){
            const {x,d,unit}=project(burst);
            if(d<.2||x<0||x>=w||z[x|0]<d)continue;
            const t=Math.floor((g.t-burst.time)*12)/6;
            c.save();
            c.translate(x,mid+unit*(.14+t*t*.23));
            c.scale(unit,unit);
            for(let i=0;i<14;i++){
                c.rotate(2.4);
                const tip=(.42+t*.64)*(1+Math.sin(i*9)*.28);
                const color=i%3?'#ffdc72':burst.team?'#50dcff':'#ff5248';
                poly(c,color,t*.87,0,tip,-.04*(1-t),tip+.13*(1-t),.05*(1-t));
            }
            c.restore();
        }
        if(g.cloud){
            const {x,d,unit}=project(g.cloud);
            if(dist(p,g.cloud)<1.56)rect(c,'#e7cae1cf',0,0,w,h);
            else if(d>0&&cast(p,g.cloud.x-p.x,g.cloud.y-p.y).d>=1){
                for(let i=0;i<15;i++)disk(c,'#debbdece',x+Math.sin(i*6.7)*unit,mid+Math.cos(i+g.t)*unit*.36,unit*.66);
            }
        }
        // Drifting petals cross the light in short, stepped arcs anchored to the street.
        const beat=Math.floor(g.t*12)/12;
        for(let i=0;i<170;i++){
            const t=beat+i*4.1;
            const petal={x:1+i*13.77%(W-2)+Math.sin(t*1.4)*.24,y:1+i*5.312%(H-2)+Math.sin(t)*.34};
            const {x,d,unit}=project(petal);
            if(d<.55||d>8||x<0||x>=w||z[x|0]<d)continue;
            const y=mid+(t*.21%2.8-2.12)*unit;
            const size=.02*unit;
            poly(c,i%2?'#ffce6b':'#ff5781',x,y,x+size*Math.cos(t*3),y-size*.6,x+size,y+size*.4);
        }
        rect(c,vignette,0,0,w,h);
        const ui=clamp(w/950,.68,1.28);
        c.save();
        c.translate(w/2,h/2);
        if(p===player&&p.hp){
            if(zoom>1.7){
                c.fillStyle='#150f21ed';c.beginPath();
                c.rect(-w/2,-h/2,w,h);c.arc(0,0,Math.min(w,h)*.435,0,tau);c.fill('evenodd');
                rect(c,'#211331ab',-w/2,-1,w,2);rect(c,'#211331ab',-1,-h/2,2,h);
            }else{
                c.save();
                const size=Math.min(h/560,w/420)*(p.zoom?1.2:1);
                const stride=Math.floor(p.walk*14)/14;
                const rise=Math.min(268*size,h*.49);
                c.translate((p.zoom?16:70)*size+Math.sin(stride*11)*size*5,h/2-rise-size*Math.cos(stride*19)*5);
                c.scale(size,size);
                if(p.refill){const amount=Math.sin(p.refill/item.load*Math.PI);c.translate(60*amount,125*amount);c.rotate(.61*amount);}
                if(p.slot===2&&p.flash){c.translate(-p.flash*900,120*p.flash);c.rotate(-p.flash*2);}
                held(c,item,g.t,p.flash,art);
                c.restore();
            }
            c.scale(ui,ui);
            const gap=5+p.bloom*160;
            for(let i=0;i<4;i++){
                c.rotate(Math.PI/2);
                rect(c,'#211126',gap-1,-2,10,4);rect(c,'#fff6cf',gap,-1,8,2);
                if(fx.hit>0)poly(c,fx.kill?'#ff485d':'#ffffad',7,7,15,10,17,17);
            }
            if(fx.hurt>0){
                c.rotate(fx.from-p.face);
                poly(c,'#ff3248',-34,-86,0,-102,34,-86,0,-94);
            }
        }
        c.restore();
        if(fx.hurt>0)rect(c,'#ff22422e',0,0,w,h);
        drawMap(g,p);
    }
    function drawMap(g,p){
        const s=6;
        m.clearRect(0,0,210,174);
        rect(m,'#1d1530dd',0,0,210,174);
        for(let i=0;i<map.length;i++){
            if(!map[i])rect(m,'#795565',i%W*s,Math.floor(i/W)*s,s,s);
        }
        m.textAlign='center';m.font='bold 13px sans-serif';
        for(const a of sites){
            disk(m,g.lit===a?'#ff4c45':'#ffcf70',a.x*s,a.y*s,10);
            m.fillStyle='#281832';m.fillText(a.id,a.x*s,a.y*s+5);
        }
        for(const b of g.units){
            if(!b.hp||p===b)continue;
            const ally=b.team===p.team;
            if(ally||g.ping||b.spot||dist(p,b)<8&&Math.abs(wrap(angle(p,b)-p.face))<.75&&g.clear(p,b))
                disk(m,ally?'#63f7df':'#ff4255',b.x*s,b.y*s,3.7);
        }
        m.save();m.translate(p.x*s,p.y*s);m.rotate(p.face);
        poly(m,'#fff9',0,0,29,-23,29,23);poly(m,'white',9,0,-5,-6,-3,0,-5,6);m.restore();
    }
    return draw;
}
