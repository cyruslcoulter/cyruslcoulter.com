import * as THREE from 'three';
import { Computer } from './computer.js';
import { WallHost } from './wall.js';

export function workstation(s,{os,displays,interactions,ui,screenMode}) {
    const panels=[];
    for(let i=0;i<4;i++){
        const a=(i-1.5)*Math.PI/15, id='monitor-'+(i+1);
        const mesh=new THREE.Mesh(new THREE.PlaneGeometry(.5976,.3362),null);
        mesh.position.set(-7.45-2.93*Math.sin(a),1.106,4.753-2.93*(1-Math.cos(a)));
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
    interactions.add({id:'wall-display-2',objects:[s.models.tv],distance:3.4,
        prompt:()=>wall.on?'View website':'Turn on display',altPrompt:()=>wall.on?'Turn off':null,
        alt:()=>wall.toggle(),action:()=>{
            if(!wall.on)return wall.setPower(true);
            host.run('website');
            ui.setFocusMode(true);
            screenMode.enter(wall.mesh,host.active.instance.screen,{distance:1.75,fov:44});
        }});
    s.updateScreens=dt=>{
        host.update(dt);
        if(primary.app==='computer')computer.update(dt,true);
    };
    s.releaseScreens=()=>{off();host.dispose();computer.dispose();};
}
