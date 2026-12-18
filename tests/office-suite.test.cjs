const test=require('node:test');
const assert=require('node:assert/strict');
const three=import(require('node:url').pathToFileURL(require('node:module').createRequire(require.resolve('../office/package.json')).resolve('three').replace(/three\.cjs$/,'three.module.js')).href);
const lib=Promise.all(['world/plug','world/hidden-room','engine/controls','config','world/studio-lighting'].map(n=>import('../office/src/'+n+'.js')));
const close=(a,b)=>assert.ok(Math.abs(a-b)<.00001,a+' != '+b);

for(const [x,sign] of [[-2.711,1],[-4.47,-1]]){
    test('Two-stage trajectory and collision threshold at '+x,async()=>{
        const [{Plug}]=await lib;const {Group}=await three;
        const c={boxes:[]},d=new Plug(new Group(),x,sign,c);
        const pos=d.panel.position;
        d.operate();let i=0;
        for(;i<400&&d.p<1;i++){
            d.update(1/120);
            assert.ok(c.boxes.includes(d.leaf));
            assert.equal(c.boxes.includes(d.plug),d.p<.95);
            close(d.leaf.minX,pos.x-.03);
            if(d.p<.2)close(pos.z,.6);else close(pos.x,x-.08);
        }
        assert.ok(i>290&&i<330);
        close(pos.z,.6+sign*1.15);
        d.operate();
        d.update(3,{x,z:.6});
        assert.ok(d.p>=.95);assert.ok(!c.boxes.includes(d.plug));
        d.update(3,{x:x-1,z:.6});
        assert.equal(d.p,0);close(pos.x,x);close(pos.z,.6);
    });
    test('Continuous reversal under acceleration at '+x,async()=>{
        const [{Plug}]=await lib;const {Group}=await three;
        for(const t of [.21,.84,1.54,2.44]){
            const d=new Plug(new Group(),x,sign,{boxes:[]});
            d.operate();d.update(t);
            const pos=d.panel.position.clone(),speed=d.speed;
            d.operate();assert.ok(pos.equals(d.panel.position));assert.equal(d.speed,speed);
            d.update(1/120);assert.ok(d.speed>=speed-.021);
            assert.ok(pos.distanceTo(d.panel.position)<.009);
            d.update(3);assert.equal(d.phase,'closed');
        }
    });
}

test('Capsule walks across the connected suite and challenges the moving door and furnishings',async()=>{
    const [{Plug,touches},{suiteColliders},{FirstPersonController},{PLAYER}]=await lib;
    const {Group,Vector3}=await three;
    const c={bounds:{minX:-2.681,maxX:2.625,minZ:-2.33,maxZ:2.396},boxes:[],circles:[]};
    suiteColliders(c);
    const doors=[new Plug(new Group(),-2.711,1,c),new Plug(new Group(),-4.47,-1,c)];
    const p=new Vector3(-1,0,.6);
    const walker={position:p,velocity:new Vector3(),colliders:c};
    let seed=1278;
    const rand=()=>(seed=seed*16807%2147483647)/2147483647;
    const visited=new Set();
    const move=(dx,dz)=>{
        p.x+=dx;p.z+=dz;
        FirstPersonController.prototype.resolve.call(walker);
        for(const d of doors)d.update(1/60,p);
        for(const b of c.boxes)assert.ok(!touches(b,p),'Collision at '+JSON.stringify({p,b}));
        for(const a of c.circles)assert.ok(Math.hypot(a.x-p.x,a.z-p.z)>=a.r+PLAYER.radius-.00001);
        visited.add(p.x< -4.5?'studio':p.x< -2.7?'hall':'office');
    };
    for(const d of doors)d.setOpen(true);
    for(let i=0;i<280;i++)move(-.022,(rand()-.5)*.006);
    assert.equal(visited.size,3);
    for(const [x,z] of [[-6.6,.45],[-3.5,.6],[-1.45,.6]]){
        p.set(x,0,z);
        let a=0;
        for(let i=0;i<30000;i++){
            if(!(i%57))a=rand()*Math.PI*2;
            // One door between the offices: the studio doorway stays open.
            if(!(i%233)){rand();doors[0].operate();}
            move(Math.cos(a)*.03,Math.sin(a)*.03);
        }
    }
});
test('Studio presets, nine independent circuits, OKLCH, mono and storage',async()=>{
    const [,,,,{StudioLights,PRESETS,sample}]=await lib;
    const {Color}=await three;
    const storage=new Map();
    Object.defineProperty(global,'localStorage',{configurable:true,value:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});
    const rig={circuits:new Map(),addExternal(){},addCircuit(n){this.circuits.set(n,{})}};
    const l=new StudioLights(rig);
    assert.deepEqual(l.tones.map(t=>t.level),[.25,0,.11,0,0,0,0,0,0]);
    for(const name of PRESETS){l.use(name);assert.equal(l.config.preset,name);}
    for(const [i,z] of l.config.zones.entries()){
        l.level(i,.37);z.hex='#e5d677';z.end='#42abcd';
        for(let fx=0;fx<6;fx++){
            z.fx=fx;l.sync();const t=l.tones[i],a=sample(t,.22,.1);
            assert.ok(a.toArray().every(v=>Number.isFinite(v)&&v>=0&&v<=1));
            if(fx)assert.ok(!a.equals(sample(t,1.3,.1)));
            else assert.equal(a.getHex(),new Color(z.hex).getHex());
        }
    }
    l.config.mono=true;l.sync();l.save('Trial');
    const read=new StudioLights(rig);
    read.use('Off');read.use('Trial');
    assert.ok(read.tones.every(z=>sample(z,2,.84).equals(sample(read.tones[0],1,.17))));
    delete global.localStorage;
});
