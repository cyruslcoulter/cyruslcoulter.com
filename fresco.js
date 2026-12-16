import {modelArt} from './models.js';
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
// Pose each leg about its own hip and knee. Overlap the joints under the belt
// and knee pads. Foot contact and torso sway share a distance-driven phase.
function pose(c,body,b,t){
    const wave=Math.sin(b.phase)*b.blend;
    const lift=Math.abs(wave)*5;
    const breath=Math.sin(t*2.6+b.id)*1.3;
    c.clearRect(0,0,240,460);
    disk(c,'#26173280',120,439,83,9);
    for(const side of [-1,1]){
        const sx=side===1?96:0,hip=120+side*27,knee=120+side*38;
        const swing=wave*side,fold=Math.max(0,swing);
        c.save();
        c.translate(hip+wave*4,215-lift);
        c.rotate(.095*swing+side*.07*fold);
        c.translate(-hip,-215);
        c.drawImage(body,sx,210,96,105,24+sx,210,96,105);
        c.translate(knee,303);
        c.rotate(-swing*.12-side*fold*.12);
        c.scale(1,(136+lift-26*fold)/136);
        c.drawImage(body,sx,295,96,145,24+sx-knee,-8,96,145);
        c.restore();
    }
    c.save();
    c.translate(120+wave*4,215-lift);
    c.rotate(wave*.038+clamp(wrap(b.face-b.heading)*.045,-.08,.08));
    c.scale(1,1+breath/215);
    c.drawImage(body,0,0,192,222,-96,-215,192,222);
    c.restore();
    return c.canvas;
}
function held(c,item,t,flash,art){
    const model=art[item.id]??=modelArt(item);
    c.save();
    c.translate(0,flash*90);
    c.rotate(-flash*.48);
    if(item.slot===2&&flash)c.translate(-flash*900,120*flash);
    if(flash>.02&&item.slot!==2){
        c.save();
        c.translate(model.x,model.y);
        c.rotate(t*17);
        for(let i=0;i<9;i++){
            c.rotate(tau/9);
            poly(c,i%2?'#ff912a':'#fff473',0,0,(i%2?490:250)*flash,-4,19,8);
        }
        disk(c,'#fffadd',0,0,14);
        c.restore();
    }
    c.drawImage(model.image,0,0,420,360);
    c.restore();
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
    const [backdrop,facades,paving,actors]=await Promise.all(
        ['panorama','facades','paving','couriers'].map(texture));
    const c=display.getContext('2d',{alpha:false,willReadFrequently:true}),m=radar.getContext('2d');
    const skyline=skylineStrip(backdrop);
    const walls=[0,444,888,1335].map(x=>region(facades,x+2,0,436,887));
    walls.push(region(paving,889,0,885,887));
    const tiles=canvas(256,128);
    for(let i=0;i<8;i++)tiles.drawImage(facades,0,0,368,24,0,i*16,256,16);
    const roofPaint=tiles.canvas;
    const figures=Array.from({length:4},(_,i)=>region(actors,i*384,19,384,979,192,440));
    const rigs=Array.from({length:10},()=>canvas(240,460));
    const art=[];
    const roof=(x,y,tile)=>tile===2?1.12:1.92+((x*7+y*13)%5)*.16;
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
        const face=p===player||p.free?p.face:p.heading,eye=p.eye??.68;
        const vx=Math.cos(face),vy=Math.sin(face);
        const rx=-vy*fov, ry=vx*fov;
        const sw=skyline.width*Math.atan(fov)/Math.PI;
        const sx=((face/tau+1.45)*skyline.width-sw/2)%skyline.width;
        const sh=lens*1.26;
        const horizon=mid+(p.free?Math.max(0,eye-1)*lens/10:0);
        rect(c,'#351739',0,0,w,h);
        for(let i=-1;i<=1;i++)c.drawImage(skyline,(skyline.width*i-sx)*w/sw,horizon-sh,skyline.width*w/sw+1,sh+1);
        const ground=clamp(Math.floor(horizon)+1,0,h);
        for(let y=ground;y<h;y++){
            const d=Math.min(50,lens*eye/(y-mid));
            const dx=2*rx*d/w,dy=2*ry*d/w;
            let a=p.x+(vx-rx)*d,b=p.y+(vy-ry)*d;
            for(let i=y*w;i<(y+1)*w;i++,a+=dx,b+=dy){
                const dark=shade[(a*scale|0)+(b*scale|0)*stride];
                pixels[i]=floor[(a*128&511)+(b*128&511)*512+(dark?262144:0)];
            }
        }
        if(ground<h)c.putImageData(data,0,0,0,ground,w,h-ground);
        // Only the free camera needs a second surface behind a low roof.
        // Walk front to back, clipping each farther facade to the existing skyline.
        function flyColumn(i,dx,dy){
            let x=p.x|0,y=p.y|0;
            const ix=dx<0?-1:1,iy=dy<0?-1:1;
            const sx=1/Math.max(.000001,Math.abs(dx)),sy=1/Math.max(.000001,Math.abs(dy));
            let ax=(dx<0?p.x-x:x+1-p.x)*sx,ay=(dy<0?p.y-y:y+1-p.y)*sy;
            let clip=h,inside=!!map[y*W+x];
            z[i]=Infinity;
            while(clip>0){
                const side=ax<ay,d=Math.max(.001,side?ax:ay);
                if(side){x+=ix;ax+=sx;}else{y+=iy;ay+=sy;}
                if(x<0||y<0||x>=W||y>=H){
                    if(clip>horizon)rect(c,'#b0604a',i,horizon,1,clip-horizon+.5);
                    break;
                }
                const tile=map[y*W+x];
                if(!tile){inside=false;continue;}
                const height=roof(x,y,tile);
                if(inside&&eye<=height)continue;
                const top=mid+lens*(eye-height)/d,bottom=mid+lens*eye/d;
                if(top<clip){
                    const wall=walls[tile===2?4:(x*31+y*7+Math.floor(y/2))%4];
                    let u=side?p.y+dy*d:p.x+dx*d;
                    u-=Math.floor(u);
                    if(side?dx<0:dy>0)u=1-u;
                    const size=Math.min(clip,bottom)-top;
                    c.drawImage(wall,Math.min(wall.width-1,u*wall.width|0),0,1,wall.height*size/(bottom-top),i,top,1,size+1);
                    if(side)rect(c,'#2d17586e',i,top,1,size+1);
                    clip=top;
                }
                if(eye<=height){z[i]=d;break;}
                const far=mid+lens*(eye-height)/Math.min(ax,ay);
                if(far<clip){
                    const roofX=((side?y:x)*71+Math.floor((side?p.y+dy*d:p.x+dx*d)*204))&255;
                    c.drawImage(roofPaint,roofX,0,1,128,i,far,1,clip-far+1);
                    rect(c,'#f9be79',i,far,1,1);
                    clip=far;
                }
            }
        }
        function hidden(o){
            const n=Math.ceil(dist(o,p)*6);
            let inside=!!map[(p.y|0)*W+(p.x|0)];
            for(let i=1;i<n;i++){
                const f=i/n,x=p.x+(o.x-p.x)*f|0,y=p.y+(o.y-p.y)*f|0;
                const tile=map[y*W+x];
                if(!tile)inside=false;
                else if(!inside&&eye+(.65-eye)*f<roof(x,y,tile))return true;
            }
            return false;
        }
        for(let i=0;i<w;i++){
            if(p.free){const k=2*i/w-1;flyColumn(i,vx+rx*k,vy+ry*k);continue;}
            const sweep=2*i/w-1;
            const hit=cast(p,vx+rx*sweep,vy+ry*sweep);
            z[i]=hit.d;
            const unit=lens/hit.d;
            const height=roof(hit.x,hit.y,hit.tile);
            const top=mid-unit*(height-eye);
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
            if(d<.2||x+unit<0||x-unit>w||p.free&&hidden(o))return;
            if(tag)art=pose(rigs[o.id],art,o,g.t);
            const left=x-unit*width/2,top=mid+unit*(eye-height);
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
            const back=Math.abs(wrap(angle(p,b)-b.heading))<1.45;
            const idx=b.team*2+Number(back);
            sprite(b,figures[idx],1.08,.52,b.team===p.team?'ally':'rival',b.flash,b.hit);
        }
        decals.sort((a,b)=>b.d-a.d).forEach(o=>o.paint());
        // A brief burst of team-colored fragments.
        for(const burst of g.bursts){
            const {x,d,unit}=project(burst);
            if(d<.2||x<0||x>=w||z[x|0]<d)continue;
            const t=(g.t-burst.time)/.48;
            c.save();
            c.translate(x,mid+unit*(eye-.54+t*t*.23));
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
            if(eye<1.7&&dist(p,g.cloud)<1.56)rect(c,'#e7cae1cf',0,0,w,h);
            else if(d>0&&cast(p,g.cloud.x-p.x,g.cloud.y-p.y).d>=1){
                for(let i=0;i<15;i++)disk(c,'#debbdece',x+Math.sin(i*6.7)*unit,mid+(eye-.68+Math.cos(i+g.t)*.36)*unit,unit*.66);
            }
        }
        // Drifting petals cross the light in short, stepped arcs anchored to the street.
        const beat=Math.floor(g.t*12)/12;
        for(let i=0;i<170;i++){
            const t=beat+i*4.1;
            const petal={x:1+i*13.77%(W-2)+Math.sin(t*1.4)*.24,y:1+i*5.312%(H-2)+Math.sin(t)*.34};
            const {x,d,unit}=project(petal);
            if(d<.55||d>8||x<0||x>=w||z[x|0]<d)continue;
            const y=mid+(t*.21%2.8-2.8+eye)*unit;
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
                const size=Math.min(h/560,w/370)*(p.zoom?1.1:1);
                const sway=Math.sin(p.phase)*p.blend;
                const rise=Math.min((h>w?312:268)*size,h*.49);
                c.translate((p.zoom?10:w<h?6:64)*size+sway*size*6,h/2-rise-size*(Math.abs(sway)*7+Math.sin(g.t*2.6)*1.4));
                c.scale(size,size);
                if(p.refill){const amount=Math.sin(p.refill/item.load*Math.PI);c.translate(60*amount,125*amount);c.rotate(.61*amount);}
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
            if(!g.me.hp||ally||g.ping||b.spot||dist(p,b)<8&&Math.abs(wrap(angle(p,b)-p.face))<.75&&g.clear(p,b))
                disk(m,ally?'#63f7df':'#ff4255',b.x*s,b.y*s,3.7);
        }
        m.save();m.translate(p.x*s,p.y*s);m.rotate(p===g.me||p.free?p.face:p.heading);
        poly(m,'#fff9',0,0,29,-23,29,23);poly(m,'white',9,0,-5,-6,-3,0,-5,6);m.restore();
    }
    return draw;
}
