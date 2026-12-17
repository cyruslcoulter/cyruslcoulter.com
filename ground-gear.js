import {gear,drawWeapon} from './weapons.js';
import {feet,eye,visible,angle,wrap} from './market-physics.js';
import {map,roofs,cell,ground,ledgeAt} from './districts.js';
import {squared} from './bot-navigation.js';

const reach=1.7**2;
const power=g=>g.source==='map'||g.powerWeapon===true;
function landing(x,y){
    const k=cell(x,y);
    if(map[k])return map[k]===2||map[k]===4||roofs[k]===Math.fround(1.94)?roofs[k]:Infinity;
    return Math.max(ground(x,y),ledgeAt(x,y));
}

// The world owns a physical magazine and reserve for each drop. Picking it up
// transfers that inventory only for the current life, never the saved loadout.
export class GroundGear {
    constructor(game){
        this.game=game;
        this.items=[];
        this.serial=0;
        this.adapters=new Map();
    }
    reset(){this.items.length=0;}
    drop(p,slot,side=0){
        const id=p.slots[slot],gun=gear[id];
        if(!gun||gun.slot===2)return;
        let x=p.x,y=p.y,z=landing(x,y);
        const face=p.heading??p.face;
        for(const offset of [side*.46,-side*.25,0]){
            const u=p.x-Math.sin(face)*offset,v=p.y+Math.cos(face)*offset;
            const h=landing(u,v);
            if(h<=feet(p)+.1&&Math.abs(h-z)<.28&&visible(p,{x:u,y:v},h+.13)){
                x=u;y=v;z=h;break;
            }
        }
        if(!Number.isFinite(z))return;
        const rare=power(gun);
        // A rare item keeps its original identity through swaps and deaths.
        const uid=rare?(p.heldIds[slot]??=++this.serial):++this.serial;
        if(rare&&this.items.some(i=>i.rare&&(i.id===id||i.uid===uid)))return;
        const item={uid,born:this.game.t,height:Math.max(.2,eye(p)-z-.14),kind:'gun',id,x,y,z,face:face+side*.4,rare,
            ammo:p.ammo[slot],reserve:p.reserve[slot],expires:rare?Infinity:this.game.t+35};
        this.items.push(item);
        if(this.items.length>72){
            const ix=this.items.findIndex(i=>!i.rare);
            if(ix>=0)this.items.splice(ix,1);
        }
        return item;
    }
    release(p){
        for(let slot=0;slot<p.slots.length;slot++)this.drop(p,slot,slot===0?-1:1);
    }
    tick(t){
        for(let i=this.items.length-1;i>=0;i--){
            const item=this.items[i];
            if(t>=item.expires)this.items.splice(i,1);
            else if(!item.landed&&t-item.born>=Math.sqrt(item.height/4.9)){
                item.landed=true;
                this.game.effects?.sound('metal_heavy',item,.23);
            }
        }
    }
    nearby(p){
        if(!p.hp||!this.items.length)return null;
        let best=null,score=Infinity;
        for(const item of this.items){
            const d=squared(item,p);
            if(d>reach||Math.abs(feet(p)-item.z)>1.15)continue;
            // Rank by horizontal and vertical screen angle so a gun at the
            // player's feet does not intercept one under the crosshair.
            const yaw=Math.abs(wrap(angle(p,item)-p.face));
            if(yaw>1.05&&d>.24)continue;
            const tilt=Math.atan2(item.z+.07-eye(p),Math.sqrt(d));
            const cost=.12*d+yaw+Math.abs(tilt-Math.atan(p.pitch||0));
            if(cost<score&&visible(p,item,item.z+.14)){best=item;score=cost;}
        }
        return best;
    }
    collect(p,uid){
        const i=this.items.findIndex(item=>item.uid===uid);
        if(i<0||!p.hp||this.game.result)return false;
        const item=this.items[i];
        if(squared(p,item)>reach||Math.abs(feet(p)-item.z)>1.15||!visible(p,item,item.z+.14))return false;
        const adapter=this.adapters.get(item.kind);
        if(adapter){
            if(!adapter.collect(this.game,p,item))return false;
        }else{
            const g=gear[item.id];
            if(item.kind!=='gun'||!g||g.slot===2)return false;
            const slot=p===this.game.me&&this.game.flipped?1-g.slot:g.slot;
            this.items.splice(i,1);
            this.drop(p,slot,-1);
            p.heldIds[slot]=item.rare?item.uid:undefined;
            p.slots[slot]=item.id;
            p.ammo[slot]=item.ammo;
            p.reserve[slot]=item.reserve;
            p.slot=slot;
            drawWeapon(p,g,this.game.t);
            this.game.effects?.sound('switch',p,.38);
            if(p===this.game.me)this.game.emit('notice',{text:'Picked up '+g.name});
            return true;
        }
        this.items.splice(i,1);
        return true;
    }
    // Future equipment provides score, collect and use hooks without giving
    // bots direct access to undiscovered positions or the item registry.
    register(kind,adapter){this.adapters.set(kind,adapter);}
    evaluate(p,memory){return this.adapters.get(memory.kind)?.score?.(p,memory)??0;}
    activate(p,kind,observation){return this.adapters.get(kind)?.use?.(this.game,p,observation);}
}
