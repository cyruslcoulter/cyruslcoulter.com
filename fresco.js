import {W,H,map,sites,cast,clamp,gear,angle,dist,wrap} from './sunmarket.js';

function canvas(w,h){
    const el=document.createElement('canvas');
    el.width=w;el.height=h;
    return el.getContext('2d');
}
const tau=2*Math.PI;
let seed=711;
const r=n=>((seed=seed*16807%2147483647)/2147483647)*n;
function poly(c,color,...xy){
    c.fillStyle=color;c.beginPath();c.moveTo(xy[0],xy[1]);
    for(let i=2;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1]);
    c.closePath();c.fill();
}
function rect(c,color,x,y,w,h){c.fillStyle=color;c.fillRect(x,y,w,h);}
function disk(c,color,x,y,r,ry=r){
    c.fillStyle=color;c.beginPath();c.ellipse(x,y,r,ry,0,0,tau);c.fill();
}
function brush(c,w,h,count){
    for(let i=0;i<count;i++){
        let x=r(w),y=r(h),s=2+r(26);
        poly(c,i%2?'#ffedb519':'#54143811',x,y,x+s,y-r(7),x+s*.6,y+1,x-4,y+1+r(4));
    }
}
function sky(){
    const c=canvas(2600,640),g=c.createLinearGradient(0,0,0,640);
    ['#281441','#8d3262','#ea5154','#ff9856','#ffdf83','#ffb359'].forEach((s,i)=>g.addColorStop(i/5,s));
    rect(c,g,0,0,2600,640);
    for(let i=0;i<200;i++){
        let x=r(2600),y=r(510),s=30+r(350);
        poly(c,i%2?'#ffb26558':'#ff64764a',x,y,x+s,y-s*.15,x+s*.44,y-s*.04,x+s*.62,y-s*.07,x+s*.17,y+4);
    }
    disk(c,'#ffc364',1830,453,95);disk(c,'#ffef9c',1830,453,84);
    for(let layer=0;layer<2;layer++){
        const tint=layer?'#93405a':'#d15852';
        for(let x=0;x<2590;x+=30+r(50)){
            const h=520+layer*46-r(62);
            rect(c,tint,x,h,98,640-h);
            if(r(1)<.38) disk(c,tint,x+32,h,30,27);
            else{
                rect(c,tint,x,h-60,22,64);
                rect(c,tint,x-4,h-50,30,6);
                poly(c,tint,x-1,h-60,x+11,h-98,x+24,h-60);
                rect(c,'#ffbd67',x+9,h-43,4,9);
            }
        }
    }
    brush(c,2600,640,17000);
    return c.canvas;
}
function wall(id){
    const c=canvas(192,384);
    const paint=['#dc7750','#ef9452','#d75e49','#edaa68','#cc644a','#ffa85d'][id%6];
    rect(c,paint,0,0,192,384);
    for(let i=0;i<24;i++){
        let x=r(192),y=r(380);
        poly(c,i%2?'#ffe48b30':'#a1264133',x,y,x+24,y-8,x+16,y+18,x-12,y+42);
    }
    rect(c,'#972f43',0,311,192,73);
    rect(c,'#492241',0,357,192,27);
    rect(c,'#ffca69',0,310,192,5);
    rect(c,'#fbb15c',0,322,192,2);
    for(let i=0;i<192;i+=24)poly(c,'#ee8250',i,342,i+12,331,i+24,342,i+12,353);
    rect(c,'#5e2444',0,0,192,17);
    rect(c,'#ffd576',0,0,192,6);
    rect(c,'#79264066',0,16,192,21);
    for(let i=0;i<192;i+=64){
        rect(c,'#4c2540',i+23,14,16,19);
        rect(c,'#a04643',i+23,14,16,7);
    }
    if(id%4===1){
        // Inlaid cedar door
        for(const [width,col] of [[74,'#ffbf63'],[66,'#60213e'],[54,'#371933']]){
            disk(c,col,96,254,width,width*1.25);rect(c,col,96-width,254,width*2,130);
        }
        for(let i=0;i<8;i++)rect(c,i%2?'#803246':'#732844',45+i*13,246,11,137);
        for(const y of [243,337])rect(c,'#421e37',44,y,104,11);
        for(const x of [80,112])disk(c,'#ffbc54',x,286,6);
    }else if(id%4===2){
        // Hanging woven cloth
        rect(c,'#46223966',41,44,129,209);
        rect(c,'#5b253b',13,35,166,12);
        rect(c,'#125165',30,42,125,198);
        rect(c,'#27858a',40,42,105,181);
        for(let x=30;x<152;x+=10) rect(c,'#ffce78',x,237,6,15);
        poly(c,'#ffb345',50,139,92,68,135,139,92,207);
        poly(c,'#bd3344',63,139,92,88,122,139,92,188);
        disk(c,'#ffdc72',92,139,16);
    }else if(id%4===3){
        for(let i=0;i<3;i++){
            const x=24+53*i;
            rect(c,'#501d39',x,88,39,62);disk(c,'#501d39',x+19.5,88,19.5,29);
            rect(c,'#9a3a41',x,142,39,8);rect(c,'#3c1836',x-6,148,51,10);
            rect(c,'#e9a35e',x+17,63,5,79);
        }
        poly(c,'#6a1d4044',0,168,192,164,192,193,0,251);
        for(let x=0;x<192;x+=32){
            const color=x%64?'#b92c42':'#ffda80';
            rect(c,color,x,156,32,26);disk(c,color,x+16,181,16,12);
        }
    }
    if(id===12){
        rect(c,'#46203a',0,0,192,384);
        for(let i=0;i<6;i++)rect(c,i%2?'#873743':'#ac5040',6+i*30,12,28,355);
        for(let y of [8,345])rect(c,'#f0964b',0,y,192,26);
        poly(c,'#dd733d',3,31,23,31,187,335,163,335);
        poly(c,'#e98542',3,335,23,335,187,31,163,31);
        for(let x of [9,182])rect(c,'#e58640',x-5,0,10,384);
        for(let y of [21,357])for(let x of [10,180])disk(c,'#452136',x,y,6,10);
    }
    brush(c,192,384,1100);
    return c.canvas;
}
function courier(team,frame,back){
    const c=canvas(160,220);
    const hot=team===0;
    const base=hot?'#c32b40':'#147f9c', glow=hot?'#ff7431':'#34e4ec', shadow=hot?'#6b1339':'#143469';
    const bob=[-1,0,1,0][frame];
    disk(c,'#34133070',80,210,58,9);
    c.translate(0,Math.abs(bob)*3);
    for(let i of [-1,1]){
        c.save();c.translate(80+i*13,137);c.rotate(i*.17+bob*i*.25);
        poly(c,'#241735',-15,0,17,3,9,62,18,69,-14,69);
        rect(c,base,-13,44,24,7);c.restore();
    }
    poly(c,shadow,66,77,110,80,149,184,91,157,43,182,9,167);
    poly(c,base,57,78,113,86,132,166,71,139,16,163);
    poly(c,'#201634',43,80,116,75,108,149,58,150);
    poly(c,glow,7,152,48,79,79,59,134,81,151,122,108,92,55,105);
    poly(c,base,45,82,119,67,141,111,99,97,154,137,92,103,53,102,22,131);
    rect(c,'#ffad53',53,131,57,8);
    disk(c,'#25182f',78,48,35,39);
    poly(c,shadow,32,41,48,11,84,6,124,31,91,34,71,26);
    poly(c,base,34,36,48,10,91,3,123,22,68,15);
    poly(c,glow,68,18,127,3,99,35);
    if(!back){
        poly(c,'#ffb539',31,22,77,43,128,22,98,68,82,63,75,91,62,64);
        poly(c,'#2b1731',46,37,73,48,70,56,53,52);
        poly(c,'#2b1731',85,47,115,35,100,54,83,56);
        poly(c,'#fff3bf',76,47,82,67,75,88);
        disk(c,'#fffadd',63,49,5,3);disk(c,'#fffadd',95,48,5,3);
        poly(c,'#22203a',47,90,124,119,119,137,43,119);
        rect(c,'#ffb938',83,94,36,20);disk(c,'#391631',88,104,17);disk(c,glow,88,104,9);
    }else{
        poly(c,'#ffca60',55,94,82,78,108,94,82,133);
        poly(c,shadow,67,96,82,86,97,96,82,119);
    }
    return c.canvas;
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
function floorTexture(){
    const c=canvas(256,256);
    rect(c,'#efa365',0,0,256,256);
    for(let y=0;y<256;y+=64)for(let x=(y%128?-64:0);x<256;x+=128){
        rect(c,'#ac554557',x,y,128,2);rect(c,'#ac55454d',x,y,2,64);
        rect(c,'#ffd783',x+3,y+2,115,2);
    }
    brush(c,256,256,680);
    const src=c.getImageData(0,0,256,256).data;
    const out=new Uint32Array(256*256*2);
    for(let i=0;i<65536;i++){
        const j=i*4;
        out[i]=(255<<24)|(src[j+2]<<16)|(src[j+1]<<8)|src[j];
        out[65536+i]=(255<<24)|((src[j+2]+3)<<16)|((src[j+1]*.43)<<8)|(src[j]*.56);
    }
    return out;
}

// Inked, foreshortened casters. Draw in local space anchored at the grip.
function held(c,g,t,flash){
    const gold='#ffb742',ink='#22162f', light='#ffea97';
    const accent=['#ee4d4d','#29d4bd','#ff6339','#aa86ff','#50b9ff','#72ffe6'][g.group];
    c.save();
    c.translate(0,flash*84);
    poly(c,ink,26,300,84,181,162,192,234,300);
    poly(c,'#983548',85,215,144,191,210,300,122,300);
    if(g.slot===2){
        poly(c,ink,100,224,-115,-84,-69,42,158,207);
        poly(c,'#4fcbc5',100,217,-115,-84,-4,38,136,184);
        poly(c,'#e1fff7',109,193,-115,-84,-21,60);
        poly(c,gold,42,239,159,139,139,199);
    }else{
        const tip=g.slot===1?38:g.group===3?-87:-34;
        const w=[36,48,68,38,76][g.group]+g.id%3*6;
        const x=tip*.6;
        if(flash>.02){
            const a=Math.floor(t*18)%3;
            poly(c,'#ff8a28',x,tip+44,x-115,tip-39-a*13,x-33,tip-32,x-60,tip-149,x+22,tip-58,x+74,tip-96,x+39,tip+19);
            poly(c,'#fff4b0',x+14,tip+35,x-59,tip-34,x-11,tip-15,x-27,tip-94,x+39,tip-5);
        }
        poly(c,ink,x-w/2,tip,x+w/2,tip-27,105+w,115,173,241,59,226,x-w/2,tip+45);
        poly(c,'#49315c',x-w/2+5,tip,x+w/2,tip-20,94+w,127,64,144);
        poly(c,'#116079',x-w/2+5,tip+6,63,148,69,214,x-w/2+4,tip+40);
        poly(c,gold,x-w/2,tip,x+w/2,tip-23,x+w/2+10,tip-8,x-w/2+10,tip+18,x-w/2+11,tip+49,x-w/2,tip+43);
        poly(c,light,x-w/2,tip,x+w/2,tip-23,x+w/2,tip-17,x-w/2,tip+6);
        poly(c,accent,x,tip+12,104,119,78,122);
        poly(c,'#f48134',45,128,93+w,104,114+w,136,153,235,65,213);
        poly(c,ink,56,137,100+w,116,110+w,137,145,219,74,209);
        poly(c,gold,60,176,109,118,154,165,113,213);
        poly(c,'#331733',73,174,109,132,142,165,111,201);
        poly(c,accent,86,171,111,142,132,165,110,192);
        poly(c,light,86,171,111,142,108,167);
        if(g.group===3){
            rect(c,ink,60,52,68,63);disk(c,gold,89,70,46);disk(c,ink,89,70,39);
            disk(c,'#2f4c7f',89,70,31);disk(c,accent,78,59,13,7);
        }
        if(g.group===4) {disk(c,ink,41,179,44,53);disk(c,gold,41,179,34,43);disk(c,ink,41,179,27,35);}
    }
    poly(c,ink,20,297,-52,238,-20,171,31,152,57,198,38,209,72,269);
    poly(c,'#753044',-44,235,-12,177,14,174,-18,235,46,286,9,284);
    poly(c,gold,-46,243,34,203,43,218,-36,263);
    poly(c,'#ce3241',-87,300,-41,251,46,226,92,300);
    c.restore();
}

export function renderer(display,radar){
    const c=display.getContext('2d',{alpha:false}),m=radar.getContext('2d');
    const skyline=sky(),walls=Array.from({length:13},(_,i)=>wall(i));
    const figures=Array.from({length:16},(_,i)=>courier(i>>3,i%4,i%8>=4));
    const shrines=sites.map(s=>[altar(s.id,false),altar(s.id,true)]);
    const floor=floorTexture();
    const shade=new Uint8Array(W*H*64);
    for(let i=0;i<shade.length;i++){
        const x=i%(W*8)/8,y=Math.floor(i/(W*8))/8;
        for(let k=0;k<14;k++){
            if(map[Math.floor(y-k*.058)*W+Math.floor(x+k*.09)]){
                shade[i]=1;break;
            }
        }
    }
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
        const sw=2600*Math.atan(fov)/Math.PI;
        const sx=(p.face/tau*2600+2600-sw/2)%2600;
        const sh=lens*1.32;
        rect(c,'#351739',0,0,w,h);
        for(let i=-1;i<=1;i++)c.drawImage(skyline,(2600*i-sx)*w/sw,mid-sh,2600*w/sw+1,sh+1);
        const ground=clamp(mid+1,0,h);
        for(let y=ground;y<h;y++){
            const d=Math.min(50,lens*.68/(y-mid));
            const dx=2*rx*d/w,dy=2*ry*d/w;
            let a=p.x+(vx-rx)*d,b=p.y+(vy-ry)*d;
            for(let i=y*w;i<(y+1)*w;i++,a+=dx,b+=dy){
                const dark=shade[(a*8|0)+(b*8|0)*W*8];
                pixels[i]=floor[(a*128&255)+(b*128&255)*256+(dark?65536:0)];
            }
        }
        if(ground<h)c.putImageData(data,0,0,0,ground,w,h-ground);
        for(let i=0;i<w;i++){
            const sweep=2*i/w-1;
            const hit=cast(p,vx+rx*sweep,vy+ry*sweep);
            z[i]=hit.d;
            const unit=lens/hit.d;
            const height=hit.tile===2?1.12:2.1+((hit.x*7+hit.y*13)%5)*.26;
            const top=mid-unit*(height-.68);
            const size=unit*height;
            const index=hit.tile===2?12:(hit.x*31+hit.y*7)%12;
            c.drawImage(walls[index],Math.min(191,hit.u*192|0),0,1,384,i,top,1,size+1);
            if(hit.side)rect(c,'#4c104963',i,top,1,size+1);
            if(hit.d>4)rect(c,hit.d>11?'#ff955544':'#ff8e591b',i,top,1,size+1);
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
            sprite(b,figures[idx],1.04,.755,b.team===p.team?'ally':'rival',b.flash,b.hit);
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
                const size=Math.min(h/560,w/646)*(p.zoom?1.26:1);
                c.translate((p.zoom?42:131)*size+Math.sin(p.walk*11)*size*5,h/2-size*(282+Math.cos(p.walk*19)*5));
                c.scale(size,size);
                if(p.refill){const amount=Math.sin(p.refill/item.load*Math.PI);c.translate(60*amount,125*amount);c.rotate(.61*amount);}
                if(p.slot===2&&p.flash)c.rotate(-p.flash*7);
                held(c,item,Math.floor(g.t*15)/15,p.flash);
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
