import * as THREE from 'three';
import { STUDIO,HALL } from '../config.js';
import { applyBoxProjection } from '../engine/materials.js';
import { loadSuite,assemble,furnitureMaterials } from './studio-furniture.js';
import { suiteMaterials } from './suite.js';
import { patchBounce } from './studio-lighting.js';
import { furnishStudio, STUDIO_DECOR } from './decor.js';
import { clonePatched } from '../engine/patches.js';
import { workstation } from '../screens/studio.js';

function projection(m,room){
    const min=new THREE.Vector3(room.minX,0,room.minZ),max=new THREE.Vector3(room.maxX,room.height,room.maxZ);
    const probe=min.clone().lerp(max,.5);
    applyBoxProjection(Object.values(m),{min,max,probe});
    return {m,probe};
}

async function capture(box,ctx,next,size){
    const {m,probe}=box;
    const {renderer:r,scene,assets,hiddenRoom:s}=ctx;
    const target=new THREE.WebGLCubeRenderTarget(size,{type:THREE.HalfFloatType});
    const cube=new THREE.CubeCamera(.04,16,target);
    cube.coordinateSystem=r.coordinateSystem;cube.updateCoordinateSystem();
    cube.position.copy(probe);cube.updateMatrixWorld(true);
    const sky=new THREE.Color(0xaec4d7).multiplyScalar(.1+ctx.environment.state.energy);
    for(let face=0;face<6;face++){
        try{await next();}catch(e){target.dispose();throw e;}
        const original=[r.getRenderTarget(),scene.background,s.group.visible,s.studio.visible,r.shadowMap.autoUpdate];
        try{
            r.shadowMap.autoUpdate=false;
            scene.background=sky;
            s.group.visible=s.studio.visible=true;
            r.setRenderTarget(target,face);
            r.clear();
            r.render(scene,cube.children[face]);
        }finally{
            r.setRenderTarget(original[0]);
            [,scene.background,s.group.visible,s.studio.visible,r.shadowMap.autoUpdate]=original;
        }
    }
    await next();
    const generator=new THREE.PMREMGenerator(r);
    const filtered=assets.track(generator.fromCubemap(target.texture));
    generator.dispose();target.dispose();
    for(const mat of Object.values(m))if(mat.isMeshStandardMaterial){
        mat.envMap=filtered.texture;
        mat.envMapIntensity=.58;
    }
    // Recaptures replace the probe; the old one is released once nothing samples it.
    box.filtered?.dispose();
    box.filtered=filtered;
}

export async function streamSuite(ctx,disposed){
    const {assets,renderer,scene,camera,hiddenRoom:s,interactions,m:base,office,environment}=ctx;
    let slice=0;
    const next=async(force=true)=>{
        if(!force&&performance.now()-slice<1.8)return;
        await new Promise(resolve=>requestAnimationFrame(resolve));
        slice=performance.now();
        if(disposed())throw new Error('Room closed');
    };
    const stats=s.stream={frames:0,maxMs:0,over33:0,longFrames:0,stage:'idle'};
    let prev=0;
    const tick=t=>{
        if(prev&&document.visibilityState==='visible'){
            stats.frames++;
            if(t-prev>stats.maxMs){stats.maxMs=t-prev;stats.worstStage=stats.stage;}
            if(t-prev>33)stats.over33++;
        }
        prev=t;
        if(!disposed()&&!s.ready&&!s.error)requestAnimationFrame(tick);
    };
    let observer;
    try{
        await new Promise(resolve=>window.requestIdleCallback?requestIdleCallback(resolve,{timeout:800}):setTimeout(resolve,80));
        if(disposed())return;
        if(PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')){
            observer=new PerformanceObserver(list=>stats.longFrames+=list.getEntries().length);
            observer.observe({type:'long-animation-frame'});
        }
        requestAnimationFrame(tick);
        stats.stage='assets';
        const {models,maps}=await loadSuite(assets,next);
        await next();
        stats.stage='shell';
        const breeze={value:new THREE.Vector2()};
        const m=furnitureMaterials(base,maps,breeze),hall=suiteMaterials(base,maps.stipple,maps.coat,maps.paint);
        patchBounce(m,s.lights);
        const studioBox=projection(m,STUDIO),hallBox=projection(hall,HALL);
        s.build(m,hall);
        await next();
        assemble(s,m,models,ctx.furnishings);
        stats.stage='decor';
        try{
            await ctx.decor.load(STUDIO_DECOR,next);
            m.planter=clonePatched(base.planter);
            const decor=furnishStudio(ctx.decor,m,ctx.colliders),own=decor.userData.materials;
            applyBoxProjection(own,{min:new THREE.Vector3(STUDIO.minX,0,STUDIO.minZ),
                max:new THREE.Vector3(STUDIO.maxX,STUDIO.height,STUDIO.maxZ),probe:studioBox.probe});
            patchBounce(m,s.lights,own);
            own.forEach((mat,i)=>{m['decor'+i]=mat;});
            s.studio.add(decor);
            // Upload textures a few per frame now, not all on the first look into the room.
            const textures=new Set();
            decor.traverse(o=>{if(o.isMesh)for(const mat of [o.material].flat())for(const v of Object.values(mat))if(v?.isTexture)textures.add(v);});
            let k=0;
            for(const t of textures){renderer.initTexture(t);if(++k%4===0)await next();}
        }catch(e){
            if(disposed())throw e;
            console.warn('office: studio decor unavailable',e);
        }
        workstation(s,ctx);
        s.lights.attach(s,m,interactions,ctx.sfx);
        s.bind(interactions);
        s.group.updateMatrixWorld(true);
        s.step=(dt,p)=>{
            const {state:w}=environment;
            breeze.value.set(breeze.value.x+dt,.4+w.wind*.07);
            s.updateScreens(dt);
            s.decor?.(dt);
            s.spin(dt,camera);
            s.bloom=office.quality.bloom;
            s.lights.update(dt,ctx.displays,w.energy*(1-.55*s.lights.config.tint));
            const tint=s.lights.config.tint;
            m.glass.opacity=.15+.18*w.night+.033*w.wet+tint*(.5-.1*w.night);
            m.glass.roughness=base.glass.roughness;
            m.glass.envMapIntensity=base.glass.envMapIntensity;
            m.glass.color.setHex(0x0d1211).multiplyScalar(1-.45*tint);
            for(const mat of Object.values(m))if(mat!==m.glass&&mat.isMeshStandardMaterial)mat.envMapIntensity=.22+.48*w.energy;
        };
        s.step(.5,camera.position);
        stats.stage='interaction';
        await interactions.prepare(s.group,next);
        await next();
        interactions.refreshMeshes();
        stats.stage='compile';
        // Compile a few distinct material programs at a time. A synchronous
        // fallback keeps drivers without KHR_parallel_shader_compile quiet.
        const precompile=async()=>{
            const parallel=renderer.extensions.has('KHR_parallel_shader_compile');
            const batch=new THREE.Group(),seen=new Set(),meshes=[];
            s.group.traverse(o=>{if(o.isMesh&&!seen.has(o.material)){seen.add(o.material);meshes.push(o);}});
            while(meshes.length){
                await next(false);
                batch.clear();
                for(const obj of meshes.splice(0,parallel?6:3))batch.add(new THREE.Mesh(obj.geometry,obj.material));
                if(parallel)await renderer.compileAsync(batch,camera,scene);
                else renderer.compile(batch,camera,scene);
            }
        };
        const unique=new Set();
        s.group.traverse(o=>{if(o.isMesh)unique.add(o.material);});
        for(const d of [...s.panels,s.wall.display]){
            if(d.texture){await next();renderer.initTexture(d.texture);}
        }
        await next();
        await precompile();
        stats.materials=unique.size;
        stats.stage='probes';
        const probes=async(passes)=>{
            const size=office.quality.probeSize;
            // Each pass is lit by the previous probe: a second pass adds a light bounce.
            for(let i=0;i<passes;i++)await capture(studioBox,ctx,next,size);
            for(const d of [...s.panels,s.wall.display]){
                d.material.envMap=m.glass.envMap;
                d.material.envMapIntensity=.7;
            }
            await capture(hallBox,ctx,next,Math.max(64,size/2));
        };
        await probes(1);
        // Reflections follow the room: recaptured after lights, doors or daylight change.
        s.refreshProbes=()=>probes(2);
        await next();
        await precompile();
        await next();
        s.ready=true;
        stats.stage='ready';
        s.update(0,ctx.controls.position);
        ctx.restoreSuite?.();
        ctx.lighting.sun.shadow.needsUpdate=true;
    }catch(error){
        if(!disposed()){s.error=String(error);console.error('Office 2',error);}
    }finally{observer?.disconnect();}
}
