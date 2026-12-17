// Grip-space bindings for the licensed first-person rigs. One unit is 50 cm.
// The same assemblies are baked to the world LOD and the armory contact sheet.
import * as T from './rig-engine.js';
import {gear} from './weapons.js';
T.Cache.enabled=true;
const loader=new T.GLTFLoader().setMeshoptDecoder(T.MeshoptDecoder);
const assets=new Map();
function asset(name){
    if(!assets.has(name))assets.set(name,loader.loadAsync('./rig-'+name+'.bin').catch(e=>{
        assets.delete(name);throw e;
    }));
    return assets.get(name);
}
const families=['finch','finch','vesper','firefly','kestrel','cicada','bloom','bloom','bloom','needle','sundial','eclipse','ox','cicada','kestrel','finch'];
const optics={1:'Micro',7:'Holo',8:'Micro',12:'Holo',13:'Scope',14:'Scope'};
const vec=(...v)=>new T.Vector3(...v);
const find=(o,k)=>o.getObjectByName(k);
// These connected islands in the packed glTF files are authored detail, but
// lack a transform of their own. The entries contain the parent mesh, expected
// index count, half-open triangle range and axle in the gun's coordinate frame.
// If a model is replaced, leave the new geometry intact until it is calibrated.
const triggers={
    p226:['Body_12',420,0,140,.04,.026],
    m1911:['Body_1',7869,1895,2033,.045,.041],
    mp5a5:['Body',39954,1832,2036,.018,-.018],
    ak47:['WeaponBodyGeometry',23460,6268,6740,-.064,-.321],
    m4a1:['Body',66993,17107,17333,.027,.175],
    m24:['Body_1',8640,0,188,-.016,.466],
    awm:['Body_1',16824,5496,5558,-.035,.431],
    scarl:['Body_1',23748,7190,7368,-.001,.151]
};
function separate(gun,name,[path,count,first,end,y,z]){
    const obj=find(gun,path),geometry=obj?.geometry;
    if(geometry?.index?.count!==count||find(gun,name))return;
    const index=geometry.index.array;
    // Partition the triangle indices only. Vertex and texture buffers stay shared.
    const subset=indices=>{
        const part=new T.BufferGeometry();
        for(const [attr,buffer] of Object.entries(geometry.attributes))part.setAttribute(attr,buffer);
        part.setIndex(new T.BufferAttribute(indices,1));
        return part;
    };
    const pivot=new T.Group();
    pivot.name=name;
    pivot.position.set(0,y,z);
    gun.add(pivot);
    if(end-first===count/3){pivot.attach(obj);return;}
    const body=new index.constructor(count-3*(end-first));
    body.set(index.subarray(0,3*first));
    body.set(index.subarray(3*end),3*first);
    obj.geometry=subset(body);
    const moving=obj.clone(false);
    moving.name=name+'Part';
    moving.geometry=subset(index.slice(3*first,3*end));
    obj.parent.add(moving);
    pivot.attach(moving);
}
function boxMagazine(scene){
    const group=new T.Group();
    scene.updateMatrixWorld(true);
    scene.traverse(o=>{
        if(!o.isSkinnedMesh)return;
        const g=o.geometry,idx=g.index.array,part=[];
        const joint=o.skeleton.bones.findIndex(n=>n.name==='Magazine');
        for(let i=0;i<idx.length;i+=3)if(g.attributes.skinIndex.getX(idx[i])===joint)part.push(idx[i],idx[i+1],idx[i+2]);
        if(!part.length)return;
        const cut=g.clone().setIndex(part).toNonIndexed();
        cut.applyMatrix4(o.matrixWorld);
        group.add(new T.Mesh(cut,o.material));
    });
    const b=new T.Box3().setFromObject(group,true),size=b.getSize(vec());
    group.position.copy(b.getCenter(vec())).negate();group.position.y=-b.max.y;
    const mag=new T.Group();mag.add(group);mag.name='Magazine';
    mag.scale.set(.082/size.x,.39/size.y,.16/size.z);mag.position.set(.026,.036,.31);
    return mag;
}
export async function assemble(id){
    const index=families[id]?id:gear[id].modelId??4;
    const optic=optics[index],other=index===15?'gale':index===8?'loader':null;
    const [file,glass,extra]=await Promise.all([asset(families[index]),optic&&asset('sights'),other&&asset(other)]);
    let name;
    file.scene.traverse(o=>{if(o.name.startsWith('Gun_'))name=o.name.slice(4);});
    const fp=T.parseFP(file,name),tune=T.FP_TUNE[name];
    const gun=fp.gun.clone(true),get=n=>find(gun,n);
    const hide=(...nodes)=>nodes.forEach(n=>{if(get(n))get(n).visible=false;});
    hide('SpareMagazine','Suppressor');
    if(!optic)hide('OpticRailAdapterGeometry');
    if(index!==15&&triggers[name])separate(gun,'Trigger',triggers[name]);
    // After the first 188 triangles have been assigned to the M24 trigger,
    // the original 1916–2703 bolt and knob occupy 1728–2515.
    if(name==='m24'&&get('Trigger'))separate(gun,'ChargingHandle',['Body_1',8076,1728,2516,.036,.433]);
    const mag=get('Magazine');
    if(index===1)mag.scale.y*=1.48;
    if(index===8)gun.add(boxMagazine(extra.scene));
    if(index===12||index===13){mag.scale.y*=1.27;mag.scale.x*=1.55;}
    if(index===14){mag.scale.y*=1.24;mag.scale.z*=1.16;}
    if(index===15){
        gun.clear();
        const knife=extra.scene.clone();
        const textures=new T.TextureLoader();
        const [map,normalMap,roughnessMap]=await Promise.all(['color','normalgl','roughness'].map(k=>textures.loadAsync('metal-'+k+'.webp')));
        map.colorSpace=T.SRGBColorSpace;
        const steel=new T.MeshStandardMaterial({color:0x9aaab7,map,normalMap,roughnessMap,metalness:.64,roughness:.94});
        const handle=new T.MeshStandardMaterial({color:0x282635,normalMap,roughness:.84});
        knife.traverse(o=>{
            if(!o.isMesh)return;
            const g=o.geometry=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone(),pos=g.attributes.position;
            const uv=new Float32Array(pos.count*2);
            g.clearGroups();
            let material=-1;
            for(let i=0;i<pos.count;i++){
                const v=vec().fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld);
                uv[2*i]=.5+v.z*8;uv[2*i+1]=v.y*2.7;
                if(i%3===0){
                    const m=v.y<.135?1:0;
                    if(material!==m){g.addGroup(i,0,m);material=m;}
                    g.groups.at(-1).count+=3;
                }
            }
            g.setAttribute('uv',new T.BufferAttribute(uv,2));
            o.material=[steel,handle];
        });
        knife.rotation.set(-.38,0,0,'YXZ');
        knife.position.set(0,-.105,.192);
        knife.scale.setScalar(1.5);
        gun.add(knife);
    }
    let sight=tune.ironRear?.[1]||.2;
    if(optic){
        hide('RearIronSight');
        const scope=find(glass.scene,optic+'Optic').clone();
        scope.scale.multiplyScalar(index===1?.58:.94);
        const bounds=new T.Box3().setFromObject(scope,true);
        scope.position.fromArray(tune.rail);
        scope.position.y-=bounds.min.y+.006;
        sight=scope.position.y+(bounds.min.y+bounds.max.y)*.5;
        gun.add(scope);
    }
    gun.updateMatrixWorld(true);
    const point=(...names)=>names.map(get).find(Boolean)?.getWorldPosition(vec());
    const muzzle=T.alignEffectOrigin(name,point('MuzzleDeviceTip','MuzzleSocket')||vec());
    return {index,name,gun,fp,tune,muzzle,sight,port:point('EjectionPort'),handle:get('ChargingHandle'),pump:get('Pump'),
        trigger:get('Trigger'),mag:get('Magazine'),socket:point('MagazineGripSocket','MagazineGrip','Magazine')};
}
