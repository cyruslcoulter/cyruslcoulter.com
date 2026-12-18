import * as THREE from 'three';
import { STUDIO, HALL } from '../config.js';
import { StaticBuilder } from './builder.js';
import { buildHall,buildStudio } from './suite.js';
import { Plug } from './plug.js';

export const VESTIBULE={...HALL,wallInner:HALL.maxX};

function station(m,door,host,x,z,face,id) {
    const group=new THREE.Group();
    group.position.set(x,1.2,z); group.rotation.y=face*Math.PI/2;
    const plate=new THREE.Mesh(new THREE.BoxGeometry(.072,.112,.009),m.aluDark);
    const pad=new THREE.Mesh(new THREE.BoxGeometry(.049,.068,.007),m.brushed);
    pad.position.z=.008;
    const led=new THREE.Mesh(new THREE.CircleGeometry(.0027,16),new THREE.MeshBasicMaterial({color:0xb48c57}));
    led.position.set(0,.043,.005);
    group.name=id; group.add(plate,pad,led); host.add(group);
    door.buttons.push({group,led,id});
}
export function suiteColliders(c) {
    const old=c.bounds;
    c.bounds={minX:STUDIO.minX+.014,maxX:old.maxX,minZ:old.minZ,maxZ:STUDIO.maxZ-.012};
    const box=(minX,maxX,minZ,maxZ)=>c.boxes.push({minX,maxX,minZ,maxZ});
    box(-10,-4.5,-5,STUDIO.minZ+.07);
    box(-4.5,-2.7,-4,.01);
    box(-4.5,-2.7,1.18,6);
    box(-2.7,4,old.maxZ,6);
    for (const x of [-4.5,-2.7]) {
        box(x-.026,x+.026,-5,.05);
        box(x-.026,x+.026,1.15,6);
    }
    box(-8.81,-5.79,4.052,4.84);
    box(-4.23,-3.05,-.04,.046);
    c.circles.push({x:-7.45,z:3.6,r:.36},{x:-8.85,z:-1.95,r:.42});
}

export class HiddenRoom {
    constructor({m,arch,colliders,sfx,tv,displays}) {
        this.sfx=sfx;
        this.ready=false;
        this.discovered=false;
        this.group=new THREE.Group();
        this.group.name='West suite';
        this.hall=new THREE.Group();
        this.studio=new THREE.Group();
        this.group.add(this.hall,this.studio);
        const a=arch.concealedDoor, shell=new THREE.Group();
        a.removeFromParent();
        a.position.set(.013,0,-.558);
        shell.add(a);
        const back=new StaticBuilder('Walnut core');
        back.box([-.03,.008,-.55],[.013,2.208,.55],m.walnut,{radius:.001,grainAxis:1});
        // Matte black backer, larger than the leaf, so the shadow gaps around the
        // closed door read as dark reveals instead of showing light from beyond.
        back.box([-.062,-.002,-.588],[-.034,2.236,.588],m.reveal);
        shell.add(back.build());
        arch.concealedDoor=shell;
        arch.group.add(shell);
        suiteColliders(colliders);
        this.first=new Plug(shell,-2.711,1,colliders,sfx);
        const second=new THREE.Group();
        this.hall.add(second);
        this.second=new Plug(second,-4.47,-1,colliders,sfx);
        this.plug=this.first.plug;
        // Flush return at the strike. This remains touchable from Office 1
        // after the original walnut face has disappeared into its pocket.
        this.returnPad=new THREE.Mesh(new THREE.BoxGeometry(.004,.38,.09),m.walnut);
        this.returnPad.position.set(-2.679,1.26,-.009);
        this.returnPad.visible=false;arch.group.add(this.returnPad);
        // Keep the existing games host and interaction on the side return.
        this.tv=tv.clone(true);
        this.tv.scale.setScalar(.46); this.tv.rotation.set(0,0,0);
        this.tv.position.set(-3.61,1.46,-.004);
        this.hall.add(this.tv);
        this.tv.traverse(o=>{if(o.isMesh && /tv_screen/.test(o.name+o.parent?.name)) this.screenMesh=o;});
        this.display=displays.register('vestibule',this.screenMesh,{nits:200,aspect:16/9,panel:'oled'});
        this.display.app='games';
        this.group.visible=false;
    }
    build(m,hall) {
        this.room=buildStudio(m);
        this.studio.add(this.room);
        this.hall.add(buildHall(hall));
        // One door only: the studio side of the passage is an open cased doorway.
        this.second.setOpen(true);
        this.second.panel.visible=false;
        const frame=new StaticBuilder('Casing');
        for(const z of [.042,1.158])
            frame.box([-4.513,0,z-.011],[-4.425,2.224,z+.011],m.steel,{radius:.001});
        frame.box([-4.513,2.214,.03],[-4.425,2.238,1.17],m.steel);
        for (const [x,d] of [[-2.79,1]]) {
            const a=.05+Math.min(0,d*1.15), b=1.15+Math.max(0,d*1.15);
            frame.box([x-.014,.0002,a],[x+.014,.0015,b],m.brushed);
            frame.box([x-.003,.0015,a],[x+.003,.0018,b],m.reveal);
        }
        for (const [x,z] of [[-2.72,-.1],[-4.47,1.3]])
            frame.box([x-.014,0,z-.11],[x+.014,3,z+.11],m.board);
        // Set the stations into the flared returns so they can be seen
        // and reached while standing within the 1.2 m passage.
        frame.box([-4.49,-.04,-.215],[-2.701,0,0],hall.floor);
        frame.box([-4.49,-.04,1.2],[-2.701,0,1.414],hall.floor);
        frame.box([-4.49,0,-.01],[-4.425,2.22,.03],hall.base);
        frame.box([-4.49,0,1.17],[-4.425,2.22,1.415],hall.base);
        frame.box([-2.78,0,-.21],[-2.728,2.22,.03],hall.base);
        this.hall.add(frame.build());
        station(m,this.first,this.hall,-2.785,-.10,-1,'hall-office');
    }
    bind(interactions) {
        for(const door of [this.first]) for(const {id,group} of door.buttons)
            interactions.add({id,objects:[group],distance:1.4,enabled:()=>this.ready,
                prompt:()=>door.target?'Close':'Open',action:()=>door.operate()});
    }
    get phase(){return this.first.phase;}
    get isOpen(){return this.first.isOpen;}
    operate(){if(!this.ready)return false; this.discovered=true; return this.first.operate();}
    setOpen(open){this.first.setOpen(open);this.discovered||=open;}
    update(dt,p) {
        this.sfx?.space?.(p,this.first.p,this.second.p);
        this.first.update(dt,p); this.second.update(dt,p);
        this.returnPad.visible=this.ready&&this.first.p>.2;
        const inHall=p.x<-2.68 && p.x>-4.53, inStudio=p.x<=-4.5;
        // With a single door, the suite (passage and studio) is drawn only once that
        // door is moving or open, or the visitor is already through it.
        this.group.visible=this.ready && (inHall || inStudio || this.first.p>0);
        this.studio.visible=this.group.visible;
    }
    dispose(){ this.releaseScreens?.();this.first.stop();this.second.stop(); }
}
