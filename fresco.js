import {loadArsenal} from './world-weapons.js';
import {loadProps} from './market-props.js';
import {scenery} from './market-renderer.js';
import {stairs,ceiling,floor} from './districts.js';
import {preferences as pref} from './armory-settings.js';
import {viewmodel} from './models.js';
import {W,H,map,sites,visible,eye,clamp,gear,angle,dist,wrap} from './sunmarket.js';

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
async function texture(file){
    const image=new Image();
    image.src='/'+file+'.webp';
    await image.decode();
    return image;
}
function skylineStrip(image){
    const w=image.width,h=image.height,c=canvas(w*2,h);
    c.drawImage(image,0,0);
    c.translate(2*w,0);c.scale(-1,1);
    c.drawImage(image,0,0);
    return c.canvas;
}
export async function renderer(display,radar){
    const surfaces=['limestone','patina','timber','sett'];
    const files=['panorama','bazaar',...surfaces,...surfaces.map(s=>s+'-normal')];
    const [[models,backdrop,bazaar,...maps],powder,fallback]=await Promise.all([
        Promise.all([loadProps(),...files.map(texture)]),texture('powder'),texture('armory'),loadArsenal()
    ]);
    const sky=document.getElementById('sky'),world=document.getElementById('scenery');
    const scene=scenery(world,bazaar,maps,models,powder);
    const c=display.getContext('2d'),m=radar.getContext('2d');
    const rig=viewmodel(document.getElementById('weapon'),backdrop);
    const skyline=skylineStrip(backdrop),bg=sky.getContext('2d');
    let w,h,vignette,scale=1,slow=0,fast=0;
    // Scale just the 3D target under sustained pressure. Text, radar,
    // reticle and the cached foreground stay at their native resolution.
    function resizeWorld(){
        world.width=Math.round(w*scale);
        world.height=Math.round(h*scale);
    }
    function adapt(dt){
        if(!dt)return;
        slow=dt>.029?slow+1:Math.max(0,slow-1);
        fast=dt<.019?fast+1:Math.max(0,fast-4);
        if(slow>=12&&scale>.55){
            scale=Math.max(.55,scale-.15);
        }else if(fast>=165&&scale<1){
            scale=Math.min(1,scale+.075);
        }else return;
        resizeWorld();
        slow=fast=0;
    }
    function resize(){
        const ratio=Math.min(devicePixelRatio,2560/innerWidth,1440/innerHeight);
        w=display.width=sky.width=Math.floor(innerWidth*ratio);
        h=display.height=sky.height=Math.floor(innerHeight*ratio);
        resizeWorld();
        vignette=c.createRadialGradient(w/2,h/2,h*.23,w/2,h/2,Math.hypot(w,h)*.54);
        vignette.addColorStop(0,'#35122b00');vignette.addColorStop(1,'#160e2528');
    }
    resize();
    window.addEventListener('resize',resize);
    function draw(g,fx,time=g.t,dt=0){
        adapt(dt);
        const p=g.view,player=g.me,item=gear[player.slots[player.slot]];
        const zoom=p===player&&p.zoom?item.zoom:1;
        const fov=Math.min(.93,.69*w/h)/zoom;
        const lens=w/(2*fov),face=p.face;
        const sw=skyline.width*Math.atan(fov)/Math.PI;
        const sx=((face/tau+1.45)*skyline.width-sw/2)%skyline.width;
        const sh=lens*1.26,horizon=h/2+((p.pitch||0)+.075)*lens;
        rect(bg,'#334c72',0,0,w,h);
        rect(bg,'#d57856',0,horizon-1,w,h*4);
        for(let i=-1;i<=1;i++)bg.drawImage(skyline,(skyline.width*i-sx)*w/sw,horizon-sh,skyline.width*w/sw+1,sh+1);
        const age=g.t-(player.shotAt??-1);
        const shake=p===player&&age<.32?item.kick*Math.sin(age*33)*Math.exp(-age*12)*pref.shake*.00018:0;
        scene(g,face+shake*.19,fov,time,shake);
        rig?.draw(g,item,w,h,dt,scale);
        // Reproject the barrel from the independently adjustable weapon FOV
        // onto the world camera. Shot endpoints remain on the gameplay ray.
        if(rig?.ready&&p===player&&item.cap){
            const depth=item.slot===1?.31:.49;
            const up=rig.muzzle.y*depth*fov*h/w,right=rig.muzzle.x*depth*fov;
            const tilt=Math.atan(p.pitch||0),forward=depth*Math.cos(tilt)-up*Math.sin(tilt);
            const tip=p.tip??={};
            tip.x=p.x+forward*Math.cos(face)-right*Math.sin(face);
            tip.y=p.y+forward*Math.sin(face)+right*Math.cos(face);
            tip.z=eye(p)+depth*Math.sin(tilt)+up*Math.cos(tilt);
            tip.id=item.id;tip.time=g.t;
        }else if(p===player)p.tip=null;
        c.clearRect(0,0,w,h);
        for(const item of g.ground.items){
            if(!item.rare)continue;
            const dx=item.x-p.x,dy=item.y-p.y,u=Math.cos(face),v=Math.sin(face);
            const front=dx*u+dy*v,pitch=Math.atan(p.pitch||0);
            const z=item.z+.16,up=z-eye(p),depth=front*Math.cos(pitch)+up*Math.sin(pitch);
            if(depth<.25||dx*dx+dy*dy>=900||!g.clear(p,item,z))continue;
            const x=w/2+(dy*u-dx*v)*lens/depth;
            const y=h/2-(up*Math.cos(pitch)-front*Math.sin(pitch))*lens/depth;
            const r=clamp(lens*(.52+.04*Math.sin(time*2))/depth,11,h*.28);
            const halo=c.createRadialGradient(x,y,0,x,y,r);
            halo.addColorStop(0,'#fff3a38c');
            halo.addColorStop(.43,'#ffaf2a58');
            halo.addColorStop(1,'#ff781400');
            disk(c,halo,x,y,r);
        }
        if(g.cloud&&Math.abs(eye(p)-g.cloud.z)<1.8&&dist(p,g.cloud)<1.54)rect(c,'#e7cae1ef',0,0,w,h);
        if(!g.dm)for(const s of sites){
            const dx=s.x-p.x,dy=s.y-p.y,d=dx*Math.cos(face)+dy*Math.sin(face);
            if(d<.55||d>14||!visible(p,s,1.31))continue;
            const x=w/2+(dy*Math.cos(face)-dx*Math.sin(face))*lens/d;
            const y=h/2+((p.pitch||0)+(eye(p)-1.44)/d)*lens;
            const r=clamp(lens*.15/d,10,26);
            disk(c,g.lit===s?'#d43a29':'#301935',x,y,r);
            c.fillStyle='#ffda88';c.textAlign='center';c.font='bold '+r*1.38+'px Georgia';
            c.fillText(s.id,x,y+r*.44);
        }

        rect(c,vignette,0,0,w,h);
        const ui=clamp(w/950,.68,1.28);
        c.save();
        c.translate(w/2,h/2);
        if(p===player&&p.hp){
            if(player.zoom&&item.scoped){
                c.fillStyle='#150f21ed';c.beginPath();
                c.rect(-w/2,-h/2,w,h);c.arc(0,0,Math.min(w,h)*.435,0,tau);c.fill('evenodd');
                rect(c,'#211331ab',-w/2,-1,w,2);rect(c,'#211331ab',-1,-h/2,2,h);
            }else{
                if(!rig||!rig.ready){
                    // Also covers a slow or failed first-person model request.
                    c.drawImage(fallback,item.id%4*360,(item.id>>2)*150,360,150,.05*w,.19*h,.39*w,.16*w);
                }else if(rig.ready&&item.cap&&age<.43){
                    const {x,y}=rig.muzzle;
                    c.save();c.translate(x*w/2,-y*h/2);
                    const n=p.shotNumber,variation=Math.abs(n*7+item.id)%5;
                    const k=pref.intensity/100*item.flash*(pref.reduced?.39:1);
                    const size=Math.min(h,w)*(.13+.03*Math.sin(n*13))*(.6+.7*k);
                    if(age<.074&&k>0){
                        c.save();c.rotate(n*2.4);
                        c.globalCompositeOperation='lighter';
                        c.globalAlpha=clamp(2*k*(1-age/.074),0,1);
                        c.drawImage(powder,variation%4*256,(variation>>2)*256,256,256,-size/2,-size*.69,size,size);
                        const glow=c.createRadialGradient(0,0,0,0,0,size*.45);
                        glow.addColorStop(0,'#ffedac');glow.addColorStop(.31,'#ff8c2566');glow.addColorStop(1,'#ff6c0000');
                        disk(c,glow,0,0,size*.45);
                        c.restore();
                    }
                    const vapor=size*(.21+age);
                    c.globalAlpha=.22*(1-age/.43)*item.flash;
                    c.drawImage(powder,256,256,256,256,-vapor/2,-vapor/2-age*size,vapor,vapor);
                    c.restore();
                }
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
        const s=5;
        m.clearRect(0,0,W*s,H*s);
        rect(m,'#1d1530dd',0,0,W*s,H*s);
        for(let i=0;i<map.length;i++){
            if(!map[i])rect(m,stairs[i]?'#f3ba65':floor[i]?'#5badad':ceiling[i]?'#96577a':'#795565',i%W*s,Math.floor(i/W)*s,s,s);
        }
        m.textAlign='center';m.font='bold 18px sans-serif';
        if(!g.dm)for(const a of sites){
            disk(m,g.lit===a?'#ff4c45':'#ffcf70',a.x*s,a.y*s,13);
            m.fillStyle='#281832';m.fillText(a.id,a.x*s,a.y*s+6);
        }
        for(const b of g.units){
            if(!b.hp||p===b)continue;
            const ally=b.team===g.team;
            if(!g.me.hp||ally||g.ping||b.spot||dist(p,b)<8&&Math.abs(wrap(angle(p,b)-p.face))<.75&&g.clear(p,b))
                disk(m,ally?'#63f7df':'#ff4255',b.x*s,b.y*s,5);
        }
        m.save();m.translate(p.x*s,p.y*s);m.rotate(p.face);
        poly(m,'#fff9',0,0,29,-23,29,23);poly(m,'white',9,0,-5,-6,-3,0,-5,6);m.restore();
    }
    draw.rig=rig;
    draw.trace=scene.trace;
    return draw;
}
