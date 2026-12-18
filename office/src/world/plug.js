import * as THREE from 'three';
import { PLAYER } from '../config.js';

const ease = v => THREE.MathUtils.smoothstep(v,0,1);
const gap = (v,a,b) => Math.max(a-v,0,v-b);
export function touches(box,p) {
    return Math.hypot(gap(p.x,box.minX,box.maxX),gap(p.z,box.minZ,box.maxZ)) < PLAYER.radius-.00001;
}

// p is the only source of the transform. The scalar speed ramps, including
// during reversals. Both derivatives are zero where the rail turns.
export class Plug {
    constructor(panel,station,sign,colliders,sfx) {
        Object.assign(this,{panel,station,sign,colliders,sfx});
        this.p=this.target=this.speed=0;
        this.phase='closed';
        this.plug={minX:station-.105,maxX:station+.045,minZ:.05,maxZ:1.15};
        this.leaf={};
        this.where=new THREE.Vector3();
        this.buttons=[];
        colliders.boxes.push(this.leaf);
        this.setOpen(false);
    }
    get isOpen(){return !!this.target;}
    pose(p){
        const x=this.station-.08*ease(p/.2);
        const z=.60+this.sign*1.15*ease((p-.2)/.8);
        return {minX:x-.03,maxX:x+.03,minZ:z-.55,maxZ:z+.55};
    }
    apply(p){
        this.p=p;
        Object.assign(this.leaf,this.pose(p));
        this.panel.position.set(this.leaf.minX+.03,0,this.leaf.minZ+.55);
        if(this.hangers)this.hangers.position.x=-4.55-this.panel.position.x;
        this.panel.updateMatrixWorld(true);
        this.where.copy(this.panel.position); this.where.y=1.45;
        this.phase=p===1?'open':p===0?'closed':this.target?'opening':'closing';
        const {boxes}=this.colliders, idx=boxes.indexOf(this.plug);
        if(p<.95 && idx===-1) boxes.push(this.plug);
        if(p>=.95 && idx>=0) boxes.splice(idx,1);
        for (const b of this.buttons) b.led.material.color.setRGB(1,.63,.28).multiplyScalar(.14+1.6*p);
    }
    setOpen(open){ this.target=Number(open); this.speed=0; this.apply(this.target); this.stop(); }
    operate(){
        this.target=1-this.target;
        this.sfx?.latch(this.where,!this.target);
        return true;
    }
    stop(){ this.voice?.stop(); this.voice=null; }
    update(dt,player) {
        const start=this.p;
        for(let rest=Math.min(4,dt); rest>1e-7 && this.p!==this.target; ){
            const step=Math.min(rest,1/120); rest-=step;
            const dir=this.target?1:-1;
            const desired=dir*Math.min(.415,Math.sqrt(2*2.45*Math.abs(this.target-this.p)));
            this.speed+=THREE.MathUtils.clamp(desired-this.speed,-2.45*step,2.45*step);
            let next=THREE.MathUtils.clamp(this.p+this.speed*step,0,1);
            if(Math.abs(next-this.target)<1e-6) next=this.target;
            // Never insert the barrier or sweep the leaf through a capsule.
            if(player && ((next<.95 && this.p>=.95 && touches(this.plug,player)) || touches(this.pose(next),player))){
                this.speed=0;
                break;
            }
            this.apply(next);
        }
        if (this.p===this.target || this.p===start) {
            if (start!==this.p) {
                this.speed=0;
                if (this.target) this.sfx?.thunk(this.where); else this.sfx?.latch(this.where,true);
            }
            this.stop();
        } else {
            this.voice??=this.sfx?.carriage(this.where);
            this.voice?.move(this.where,Math.abs(this.speed),Math.abs(this.p-start)/dt,this.p);
        }
    }
}
