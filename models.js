import * as T from './rig-engine.js';
import {assemble} from './weapon-rigs.js';
import {preferences as pref} from './armory-settings.js';
import {ceiling,cell} from './districts.js';
import {wrap,clamp} from './market-physics.js';

const vec=(...args)=>new T.Vector3(...args);
const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
const pulse=(t,a,b,c,d)=>smooth(a,b,t)*(1-smooth(c,d,t));
const blend=(x,y,t)=>x+(y-x)*t;
const damp=(x,y,k,dt)=>blend(x,y,1-Math.exp(-dt*k));
const offset=vec(),tilt=new T.Quaternion(),turn=new T.Euler(),scratch=vec();
const reloadShell=new T.CylinderGeometry(.017,.017,.078,12);
const lacquer=new T.MeshStandardMaterial({color:0xb03524,roughness:.4});
const brass=new T.MeshStandardMaterial({color:0xcc8c36,metalness:.74,roughness:.32});
function casing(shell){
    const mesh=new T.Mesh(reloadShell,shell?lacquer:brass);
    const rim=new T.Mesh(reloadShell,brass);
    rim.scale.set(1.07,.19,1.07);rim.position.y=-.035;
    mesh.add(rim);mesh.rotation.x=-Math.PI/2;
    if(!shell)mesh.scale.set(.71,1.16,.71);
    return mesh;
}
async function create(id){
    const a=await assemble(id),{gun,fp,tune}=a;
    const arms=new T.FPArms(fp,null,tune.shoulderOffset);
    const root=new T.Group(),pivot=new T.Group();
    root.add(gun,arms.object);pivot.add(root);
    root.position.copy(fp.gripR).negate();
    if(id===15)arms.setFingers('R',0,.12);
    pivot.updateMatrixWorld(true);
    arms.captureHome(root);
    const right=arms.ik.R,homeR={pos:right.ctrl.getWorldPosition(vec()),q:right.ctrl.getWorldQuaternion(new T.Quaternion())};
    root.worldToLocal(homeR.pos);
    const parts=[a.handle,a.mag,a.pump,a.trigger].filter(Boolean);
    for(const part of parts)part.rest=part.position.clone();
    const shell=casing(id>=6&&id<=8);
    shell.scale.multiplyScalar(.74);
    const round=casing(id!==10);
    root.add(shell,round);
    const textures=new Set();
    root.traverse(o=>{
        if(!o.isMesh)return;
        for(const m of [o.material].flat()){
            for(const k of ['map','normalMap','metalnessMap','roughnessMap','aoMap'])if(m[k])textures.add(m[k]);
            if(m.name==='arms'){m.color.setRGB(.42,.52,.64);m.roughness=.86;m.metalness=.015;}
            if(/lens|glass/i.test(m.name)){m.color.setRGB(.06,.13,.17);m.roughness=.15;m.metalness=.52;m.emissive.set(0x000000);}
            if(m.isMeshStandardMaterial&&m.aoMap)m.aoMapIntensity=.76;
        }
    });
    return {...a,root,pivot,arms,homeR,shell,round,textures};
}
// Keep both elbows below the camera while the grips rotate in weapon space.
const poleL=vec(-.62,-1.6,.05),poleR=vec(.76,-1.48,.04);
const shoulderL=vec(-.54,-.93,.36),shoulderR=vec(.56,-.84,.29);
const target=vec(),orient=new T.Quaternion(),delta=vec();
function solveGrip(ik,root,pos,q,pole,anchor){
    ik.reset();
    delta.copy(anchor).sub(ik.up.getWorldPosition(scratch));
    target.copy(pos).applyMatrix4(root.matrixWorld);
    root.getWorldQuaternion(orient).multiply(q);
    ik.solve(target,orient,pole,1,delta);
}
function mechanics(a,p,item,t,reload,look,cast){
    const {index:id,fp,root,arms,handle,mag,pump,shell,round,port}=a;
    const pistol=item.slot===1,manual=id===10||id===11,tube=id===6||id===7;
    const cycle=manual?pulse(t,.14,.32,.43,.63):tube?pulse(t,.09,.22,.24,.39):pulse(t,-.006,.016,.024,.082);
    const rack=p.emptyLoad?pulse(reload,.7,.79,.8,.9):0;
    const slide=pistol&&!p.ammo[p.slot]&&(!p.refill||reload<.8)&&t>.02?1:Math.max(cycle,rack);
    if(handle){
        handle.position.copy(handle.rest);
        handle.position.z+=slide*(pistol?.066:manual?.132:.094);
        if(manual)handle.rotation.z=.65*Math.max(pulse(t,.09,.18,.52,.68),rack);
    }
    if(a.trigger)a.trigger.rotation.x=-.19*pulse(t,0,.01,.04,.09);
    const clip=pulse(reload,.19,.39,.48,.67),grip=pulse(reload,.02,.18,.67,.87);
    if(mag){
        mag.position.copy(mag.rest);
        mag.position.y-=(pistol?.315:.405)*clip;
        mag.position.x-=.07*clip;
        mag.position.z+=.044*clip;
    }
    if(pump)pump.position.z=pump.rest.z+(tube?.144*cycle:0);
    const fingers=a.tune.supportFingers||[0,0];
    const shuck=tube||id===10;
    const insert=shuck?Math.sin(Math.PI*((reload*3)%1))*grip:0;
    round.visible=!!(shuck&&insert>.02);
    offset.set(...(a.tune.supportGrip?.off||[0,0,0]));
    if(shuck){
        round.position.set(-.05*insert,-.03-insert*.28,id===10?.39:.31);
        if(fp.gripL)offset.addScaledVector(scratch.copy(round.position).sub(fp.gripL),grip);
        if(tube)offset.z+=cycle*.144;
    }else if(mag&&a.socket){
        offset.addScaledVector(scratch.copy(a.socket).sub(fp.gripL||fp.gripR),grip);
        offset.y-=(pistol?.315:.405)*clip;offset.x-=.07*clip+.045*grip;offset.z+=.044*clip;
        if(pistol)offset.y-=.04*grip;
        else offset.y-=.055*grip;
    }
    if(rack&&!shuck){offset.z+=.23*rack;offset.y+=.08*rack;}
    if(id===15){offset.y-=.61;offset.x-=.37;}
    offset.x-=.085*look+.15*cast;
    offset.y-=.075*look+.16*cast;
    offset.z-=.48*cast;
    tilt.setFromEuler(turn.set(cast*.38-grip*.15,look*.19,-.42*grip-.34*cast));
    root.updateWorldMatrix(true,false);
    offset.add(arms.homeL.p);
    solveGrip(arms.ik.L,root,offset,tilt.multiply(arms.homeL.q),poleL,shoulderL);
    solveGrip(arms.ik.R,root,a.homeR.pos,a.homeR.q,poleR,shoulderR);
    arms.setFingers('L',0,fingers[0]+.18*grip-.34*cast-.2*look,fingers[1]+.12*grip);
    arms.setFingers('R',.24*look-.088*(t<.075),0,0);
    const age=t-(manual?.31:tube?.18:.012);
    shell.visible=!!(pref.shells&&port&&item.cap&&age>=0&&age<.33);
    if(shell.visible){
        shell.position.copy(port);
        shell.position.x+=age*(2.4+Math.sin(p.shotNumber)*.4);
        shell.position.y+=age*(1.45-6.9*age);
        shell.position.z+=age*.92;
        shell.rotation.set(age*32,p.shotNumber+age*17,age*13);
        if(pistol)shell.scale.y=.42;
    }
}
export function viewmodel(canvas,backdrop){
    // Only the foreground needs fine edge coverage. Ultra downsamples an
    // oversized weapon layer, avoiding a full multisample target at every tier.
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,powerPreference:'high-performance'});
    if(!gl)return null;
    const renderer=new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:false});
    renderer.toneMapping=T.ACESFilmicToneMapping;
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.038,6);
    const sky=new T.HemisphereLight(0xddeeff,0xffc7a4,1.65);
    const sun=new T.DirectionalLight(0xffe3be,3.1),edge=new T.DirectionalLight(0xc2eaff,3.1);
    const flash=new T.PointLight(0xffac61,0,2.6,1.5);
    edge.position.set(-1,2,-3);
    scene.add(sky,sun,edge,flash);
    const env=new T.CanvasTexture(backdrop);
    env.colorSpace=T.SRGBColorSpace;
    env.mapping=T.EquirectangularReflectionMapping;
    scene.environment=env;
    const maxFilter=renderer.capabilities.getMaxAnisotropy();
    // Finite per-page asset cache. Slots share immutable source geometry, maps and programs.
    const cache=new Map();
    function request(id){
        const record=cache.get(id);
        if(record)return record.pending;
        const entry={};
        cache.set(id,entry);
        entry.pending=create(id).then(model=>entry.model=model).catch(error=>{
            console.warn('Weapon view unavailable',id,error);
            setTimeout(()=>cache.delete(id),12000);
        });
        return entry.pending;
    }
    let active=null,prior=null,face=0,pitch=0,lag=0,lift=0,aim=0,sprint=0,interior=0;
    let look=0,side=0,load=0,air=0,landing=0,visible=false,old=null;
    const out={request,draw,muzzle:vec(),ready:false,reset(){
        if(active)scene.remove(active.pivot);
        active=prior=old=null;
        if(visible)renderer.clear();
        visible=out.ready=false;
    }};
    function draw(g,item,w,h,dt,scale){
        const p=g.me,id=item.id,now=g.t;
        out.ready=false;
        const hide=!p.hp||g.view!==p||p.zoom&&item.scoped;
        if(!hide&&!cache.has(id))request(id);
        const elapsed=now-(p.equipAt??-1);
        const swap=elapsed>=0&&elapsed<item.equip;
        const f=swap?elapsed/item.equip:1;
        const next=cache.get(swap&&f<.33&&prior===p?old:id)?.model;
        if(hide||!next){
            if(visible){renderer.clear();visible=false;}
            return;
        }
        const changed=active!==next||p!==prior;
        if(changed){
            if(active)scene.remove(active.pivot);
            scene.add(next.pivot);
            active=next;prior=p;
            lag=lift=aim=look=load=sprint=air=landing=0;
            face=p.face;pitch=p.pitch;
        }
        const {pivot,root,muzzle,fp,index,tune}=active;
        if(!swap||f>=.33)old=id;
        dt=clamp(dt||.016,.001,.1);
        const resolution=Math.min(3456/w,1944/h,[.5,.75,1,1.35][pref.model]*Math.max(.56,scale));
        const rw=Math.round(w*resolution),rh=Math.round(h*resolution);
        if(canvas.width!==rw||canvas.height!==rh)renderer.setSize(rw,rh,false);
        const aspect=w/h;
        camera.fov=2*Math.atan(Math.tan(pref.fov*Math.PI/360)*Math.max(1,.94/aspect))*180/Math.PI;
        camera.aspect=aspect;camera.updateProjectionMatrix();
        if(changed||active.quality!==pref.texture){
            const anisotropy=Math.min(maxFilter,[1,2,6,16][pref.texture]);
            for(const map of active.textures)if(map.anisotropy!==anisotropy){map.anisotropy=anisotropy;map.needsUpdate=true;}
            active.quality=pref.texture;
        }
        const pistol=index<3,knife=index===15,weight=item.weight;
        const age=now-(p.shotAt??-10),r=1-p.refill/(item.load||1);
        const inspect=now-(p.inspectAt??-10);
        const cast=pulse(now-(p.castAt??-10),0,.14,.23,.46);
        const pull=1-pulse(f,0,.33,.34,1);
        const recoil=age<.42?Math.exp(-age*13)*(1-Math.exp(-age*142))*item.kick:0;
        const slash=knife?pulse(age,0,.12,.17,.4):0;
        const motion=pref.sway*.01,run=!!(p.sprinting&&p.blend>.1&&age>.16&&!p.refill);
        aim=damp(aim,+!!(p.zoom&&!p.refill&&!run&&!knife),18/weight,dt);
        sprint=damp(sprint,+run,11/weight,dt);
        look=damp(look,pulse(inspect,0,.46,2.78,3.25),24,dt);
        side=damp(side,p.inspectAt===null?0:smooth(1.17,1.96,inspect),14,dt);
        load=damp(load,pulse(r,0,.16,.74,1),25,dt);
        lag=damp(lag,clamp(wrap(p.face-face)/dt,-4,4),10/weight,dt);face=p.face;
        lift=damp(lift,clamp((p.pitch-pitch)/dt,-3,3),11/weight,dt);pitch=p.pitch;
        if(!p.jump&&air<-.045)landing=1;
        air=damp(air,p.jump?p.vertical*.026:0,11,dt);
        landing=damp(landing,0,12,dt);
        const pace=p.blend*motion*(1-.75*aim),bob=Math.sin(p.phase)*pace;
        const sway=(1-.8*aim)*motion,settle=motion*(air+landing*.075);
        const hip=pistol?.74:knife?.8:[.88,.81,.98,.98,.98,.98,1.04,1.09][index-3]||.89;
        const offsetX=(pistol?.22:.34)*hip,offsetY=(pistol?.355:.415)*hip;
        const relief=Math.max(.56,hip*.93);
        pivot.position.set(
            blend(offsetX,fp.gripR.x,aim)+bob*.021-lag*.009*sway+look*(pistol?.045:.145)-.075*load-.42*slash,
            blend(-offsetY,fp.gripR.y-active.sight-.012,aim)+.012*p.duck+Math.cos(p.phase*2)*.014*pace+Math.sin(now*2.54)*.005*sway
                +.18*load+.21*look-.08*sprint-.54*(1-pull)-settle*.58-lift*.009*sway+.055*recoil+.16*slash-.1*cast,
            -blend(hip,relief,aim)+.095*recoil-.16*slash-.135*load+.08*sprint-.012*pace-.19*look);
        pivot.rotation.set(
            (pistol?.138:.079)*(1-aim)+recoil*.123+look*.035+load*.089-sprint*.3-.45*(1-pull)+.04*cast+settle-.14*slash,
            (pistol?.18:.154)*(1-aim)+look*(pistol?.94:.82)+.27*load+.4*sprint+lag*.013*sway+.38*(1-pull)+.75*slash,
            -.052*(1-aim)+.023*bob+.012*lag*sway+look*blend(-.64,.78,side)+load*(index===6||index===7?-.61:-.43)+sprint*.68-.57*(1-pull)+.16*cast-.88*slash,
            'YXZ');
        mechanics(active,p,item,age,r,look,cast);
        interior=damp(interior,+!!ceiling[cell(p.x,p.y)],6,dt);
        sun.position.set(Math.cos(p.face+.7)*3,4,Math.sin(p.face+.7)*3);
        sun.intensity=3.3-2.9*interior;edge.intensity=3.2-1.8*interior;
        scene.environmentIntensity=(pref.model===3?1.75:1.28)-.56*interior;
        renderer.toneMappingExposure=index===4||index===14?1.66:1.15;
        root.updateWorldMatrix(true,false);
        flash.position.copy(muzzle).applyMatrix4(root.matrixWorld);
        out.muzzle.copy(flash.position).project(camera);
        const burst=age>=0?Math.max(0,1-age/.077)*item.flash*pref.intensity/100:0;
        flash.intensity=pref.lighting?burst*(pref.reduced?.55:2.1):0;
        renderer.render(scene,camera);
        out.ready=visible=true;
    }
    return out;
}
