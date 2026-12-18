import * as THREE from 'three';
import { STUDIO } from '../config.js';
import { Computer } from './computer.js';
import { WallHost } from './wall.js';
import { HexPanels } from '../world/hex-panels.js';
import { HexControl } from '../ui/hex-control.js';

export function workstation(s,{os,displays,interactions,ui,screenMode,browse,sfx}) {
    const panels=[];
    for(let i=0;i<4;i++){
        const a=(i-1.5)*Math.PI/15, id='monitor-'+(i+1);
        const mesh=new THREE.Mesh(new THREE.PlaneGeometry(.5976,.3362),null);
        mesh.position.set(-7.05-2.93*Math.sin(a),1.106,4.753-2.93*(1-Math.cos(a)));
        mesh.rotation.y=Math.PI-a; mesh.translateZ(.00495);
        // CanvasScreen and its picking code both use glTF top-left UVs.
        const uv=mesh.geometry.attributes.uv;
        for(let k=0;k<uv.count;k++)uv.setY(k,1-uv.getY(k));
        mesh.name=id; s.studio.add(mesh);
        panels.push(displays.register(id,mesh,{nits:160,aspect:16/9}));
        displays.showWallpaper(id);
    }
    let glass;
    s.models.tv.getObjectByName('tv_screen').traverse(o=>{if(o.isMesh)glass=o;});
    const wall=displays.register('wall-2',glass,{nits:220,aspect:16/9,panel:'oled'});
    displays.showWallpaper(wall.id);
    const host=new WallHost(displays,wall.id);
    const primary=panels[2];
    os.walls=[os.wall,host];
    os.displays.studio=[...panels.map((d,i)=>[d.id,'Monitor '+(i+1)+(i===2?'   /   Computer':'')]),[wall.id,'Wall display']];
    const computer=new Computer({...os,room:2,wall:host});
    s.wall=host; s.computer=computer; s.panels=panels;
    const off=displays.wallpaper.onChange(()=>computer.screen.invalidate());
    interactions.add({id:'computer-2',objects:[primary.mesh],distance:2,prompt:()=> 'Use computer',
        action:()=>{
            primary.setPower(true);
            computer.screen.invalidate(); computer.update(0,true);
            primary.app='computer'; primary.setSource(computer.texture,{fit:false});
            ui.setFocusMode(true);
            screenMode.enter(primary.mesh,computer.screen,{distance:.60,fov:40});
        }});
    screenMode.on('exit',()=>{
        if(primary.app==='computer')displays.showWallpaper(primary.id);
    });
    // Same behaviour as Office 1's wall display: E turns it on, then browses the live
    // website laid over the panel; Q is power.
    interactions.add({id:'wall-display-2',objects:[s.models.tv],distance:3.4,
        prompt:()=>wall.on?'Browse website':'Turn on display',altPrompt:()=>wall.on?'Turn off':null,
        alt:()=>wall.toggle(),action:()=>{
            if(!wall.on)return wall.setPower(true);
            browse(wall,host);
        }});
    s.updateScreens=dt=>{
        host.update(dt);
        if(primary.app==='computer')computer.update(dt,true);
    };
    s.releaseScreens=()=>{off();host.dispose();computer.dispose();};
    decor(s,interactions,sfx,ui,screenMode);
}

/**
 * Corner speakers (one high in each corner, toed in toward the room) and the
 * hexagon light panels on the wall above the desk (see world/hex-panels.js).
 */
function decor(s,interactions,sfx,ui,screenMode){
    const g=new THREE.Group();g.name='Studio decor';
    const cab=new THREE.MeshStandardMaterial({color:0x111113,roughness:.62});
    const grille=new THREE.MeshStandardMaterial({color:0x1b1c1f,roughness:.95});
    const bracket=new THREE.MeshStandardMaterial({color:0x2a2b2e,roughness:.4,metalness:.8});
    const cabGeo=new THREE.BoxGeometry(.19,.30,.2), grilleGeo=new THREE.BoxGeometry(.17,.28,.006), armGeo=new THREE.BoxGeometry(.03,.03,.16);
    const {minX,maxX,minZ,maxZ}=STUDIO;
    const cx=(minX+maxX)/2, cz=(minZ+maxZ)/2;
    for(const [x,z] of [[minX,minZ],[minX,maxZ],[maxX,minZ],[maxX,maxZ]]){
        const sp=new THREE.Group();
        const ix=x+Math.sign(cx-x)*.24, iz=z+Math.sign(cz-z)*.24;
        sp.position.set(ix,2.55,iz);
        sp.lookAt(cx,1.3,cz);
        const body=new THREE.Mesh(cabGeo,cab), face=new THREE.Mesh(grilleGeo,grille), arm=new THREE.Mesh(armGeo,bracket);
        face.position.z=.101; arm.position.z=-.17;
        body.castShadow=true;
        sp.add(body,face,arm);g.add(sp);
    }
    // Hexagon light panels on the south wall over the desk. E switches them, scroll
    // dims, Q faces the cluster with its controls (scenes, colour, brightness, motion).
    // Cells are [column, height in panel heights]: a ten-panel cluster rising right.
    const hex=new HexPanels({
        cells:[[-3,.5],[-2,0],[-2,1],[-1,.5],[-1,1.5],[0,1],[0,2],[1,1.5],[2,1],[2,2]],
        origin:[-7.14,1.6],wallZ:STUDIO.maxZ,
    });
    g.add(hex.group);
    s.studio.add(g);
    s.hex=hex;
    const control=new HexControl(ui.root,hex);
    const pct=()=>Math.round(hex.state.brightness*100)+'%';
    interactions.add({id:'hex-panels',objects:hex.objects,distance:3.2,
        prompt:()=>hex.state.on?`Turn off panels · ${pct()} · scroll to dim`:'Turn on panels',
        altPrompt:()=>'Colour & scenes',
        action:()=>{hex.set({on:!hex.state.on});sfx?.tick?.(hex.objects[0].position,{freq:2600,peak:.2,decay:.02});},
        alt:()=>s.openHex(),
        wheel:dy=>hex.set({on:true,brightness:hex.state.brightness-Math.sign(dy)*.05}),
    });
    s.openHex=()=>{
        ui.setFocusMode(true);
        screenMode.enter(hex.frame,null,{distance:2.1,fov:46,overlay:control});
    };
    s.decor=dt=>hex.update(dt);
    const release=s.releaseScreens;
    s.releaseScreens=()=>{release?.();control.dispose();hex.dispose();};
}
