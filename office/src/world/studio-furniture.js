import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ASSET_ROOT, STUDIO } from '../config.js';
import { suiteMaterials } from './suite.js';
import { clonePatched } from '../engine/patches.js';
import { wear } from '../engine/wear.js';

export async function loadSuite(assets,next) {
    const ktx=new KTX2Loader().setTranscoderPath('/office/build/').setWorkerLimit(1).detectSupport(assets.renderer);
    const models={}, maps={};
    MeshoptDecoder.useWorkers(2);
    try {
        for(const name of ['stipple','coat','tray']) {
            const tex=assets.track(await ktx.loadAsync(ASSET_ROOT+'textures/studio_'+name+'.ktx2'));
            tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
            tex.repeat.setScalar(name==='tray'?2:4);
            tex.anisotropy=assets.anisotropy;
            assets.textures.set('studio_'+name,tex);
            maps[name]=tex;
            await next();
            assets.renderer.initTexture(tex);
        }
        // Painted-wall finish (WebP, metre-scaled like Office 1's sets).
        maps.paint=assets.pbrSet('studio_paint',{albedo:false});
        const paintMaps=[...new Set(Object.values(maps.paint))];
        await Promise.race([Promise.all(paintMaps.map(t=>t.userData.ready)),new Promise(r=>setTimeout(r,20000))]);
        await next();
        for(const tex of paintMaps)assets.renderer.initTexture(tex);
        for(const id of ['desk','fig','pc']){
            await next();
            models[id]=await assets.model('studio_'+id);
        }
    } finally {
        MeshoptDecoder.useWorkers(0);
        ktx.dispose();
    }
    return {models,maps};
}
export function furnitureMaterials(base,{stipple,coat,tray,paint},breeze) {
    const m=suiteMaterials(base,stipple,coat,paint);
    const mat=(color,roughness=.53,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
    Object.assign(m,{
        chrome:clonePatched(base.chrome),glassDark:clonePatched(base.glassDark),
        legend:mat(0xf3f0e6),metal:mat(0xbcbabc,.35,.76),copper:mat(0xe6a35a,.38,.71),
        escape:mat(0x902915),white:mat(0xe7e6e2),lens:mat(0x22394b,.08,.65),
        vein:mat(0x86904a),rotor:mat(0x303136),sleeve:mat(0x555659),chip:mat(0x77726e),
        braid:mat(0x1c1c20,.77),fins:mat(0x979796,.4,.73),pcb:mat(0x282829,1),
        fig0:mat(0x2f632a,.32),fig1:mat(0x446b29,.29),
        // Light-smoke tempered glass. Plain alpha blending, not physical transmission:
        // transmission re-renders the scene into a low-resolution buffer that some GPUs
        // only partly fill, which hid most of the build behind the panel.
        panel:new THREE.MeshStandardMaterial({color:0x0c0d0f,roughness:.035,metalness:0,
            transparent:true,opacity:.2,depthWrite:false,envMapIntensity:1.2})
    });
    m.aluDark.color.set(0x494b50);
    m.plastic.color.set(0x25272a);m.rotor.color.set(0x393d41);
    m.rotor.side=THREE.DoubleSide;
    m.tray=m.powder.clone();
    for (const a of [m.pcb,m.tray]) a.roughnessMap=a.metalnessMap=a.aoMap=tray;
    // Brushed steel keeps Office 1's brushed set and wear; the dark aluminium
    // (case panels, monitor arms) is brushed here too, along its long axis.
    m.brushed.anisotropy=.41;
    {
        const a=m.aluDark, b=base.brushed;
        m.aluDark=new THREE.MeshPhysicalMaterial({color:a.color,roughness:a.roughness/.33,metalness:1,
            roughnessMap:b.roughnessMap,normalMap:b.normalMap,normalScale:new THREE.Vector2(.35,.35),anisotropy:.41});
        if(base.wearTex)wear(m.aluDark,base.wearTex,{size:base.wearSize,offset:[.4,.9],grease:[.5,.25],scratch:[.35,.5]});
    }
    m.braid.normalMap=stipple; m.braid.normalScale.setScalar(.6);
    for(const a of [m.fig0,m.fig1,m.vein,m.stem]){
        a.side=THREE.DoubleSide; a.alphaToCoverage=true;
        a.customProgramCacheKey=()=> 'fig-physical';
        a.onBeforeCompile=s=>{
            s.uniforms.breeze=breeze;
            s.vertexShader='uniform vec2 breeze;\n'+s.vertexShader.replace('#include <begin_vertex>',
            `#include <begin_vertex>
            vec3 centre=(modelMatrix*vec4(position,1.)).xyz;
            float offset=.008*smoothstep(.41,1.65,centre.y)*sin(breeze.x*.72+centre.y*1.3)*breeze.y;
            transformed.x+=offset/length(modelMatrix[0].xyz);`);
            s.fragmentShader=s.fragmentShader
                .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n if(!gl_FrontFacing)roughnessFactor=.73;')
                .replace('#include <opaque_fragment>',`
                outgoingLight+=diffuseColor.rgb*max(dot(normal,mat3(viewMatrix)*vec3(0.,.3,1.)),0.)*.22*reflectedLight.indirectDiffuse.g;
                #include <opaque_fragment>`);
        };
    }
    return m;
}

export function assemble(s,m,models,furnishings) {
    const {desk,pc,fig}=models;
    const rotors=[];
    for(const root of Object.values(models)) root.traverse(o=>{
        if(o.name.startsWith('Rotor_'))rotors.push(o);
        if(!o.isMesh)return;
        const id=o.material.name;
        o.material.dispose();
        o.material=m[root===pc && id==='powder'?'tray':id];
        if(!o.material)throw Error('Studio material '+id);
        if(['rotor','braid','legend','vein','chip'].includes(id))o.castShadow=false;
    });
    const chair=furnishings.chair.clone(),tv=furnishings.tv.clone();
    desk.position.set(STUDIO.desk[0],0,STUDIO.desk[1]);
    // Glass side panel faces across the desk toward the keyboard and mouse (+x).
    pc.position.set(-8.56,.74,4.45);
    pc.rotation.y=-Math.PI/2;
    const window=new THREE.Mesh(new THREE.BoxGeometry(.448,.468,.004),m.panel);
    window.position.set(0,.263,-.113); window.renderOrder=6; window.name='PC glass'; pc.add(window);
    fig.position.set(STUDIO.plant[0],0,STUDIO.plant[1]);
    // Same Embody as Office 1.
    chair.position.set(STUDIO.chair[0],.008,STUDIO.chair[1]);
    // The source chair's Euler can arrive as (-π, y, -π), so adding π to y alone
    // left it facing the room. Set the whole rotation: seat toward the desk (+z).
    chair.rotation.set(0,0,0);
    tv.position.set(-9.313,1.45,1.85);tv.rotation.y=Math.PI/2;
    // Single door: no sliding leaf, so no track or hangers in the studio doorway.
    s.studio.add(desk,pc,fig,chair,tv);
    s.models={desk,chair,tv,fig,pc};
    s.fans=rotors;
    s.fansOn=true;
    const frustum=new THREE.Frustum(),vp=new THREE.Matrix4();
    const bounds=new THREE.Sphere(new THREE.Vector3(-8.56,1,4.45),.36);
    s.spin=(dt,camera)=>{
        if(!s.fansOn||!s.group.visible||!s.studio.visible)return;
        frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
        if(frustum.intersectsSphere(bounds))rotors.forEach((o,i)=>{
            o.rotation[o.name[6]]+=dt*(2.32+i*.095);
        });
    };
    rotors.forEach((o,i)=>o.rotation[o.name[6]]=i*1.36);
}
