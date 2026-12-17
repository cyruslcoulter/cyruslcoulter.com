// Name, price, impact, delay, capacity, scatter, rays, focus, refill.
export const groups=['Pistols','SMG / Rifles','Shotguns','Scoped','Heavy','Melee'];
const roles=['Pistol','Auto pistol','Heavy pistol','SMG','Rifle','Rapid rifle','Shotgun','Repeating shotgun','Auto shotgun','Scout rifle','Scoped rifle','Sniper rifle','Light MG','Rapid MG','Heavy MG','Blade'];
export const gear=[
    ['Finch',0,26,.28,12,.018,1,1.22,1.05],
    ['Hornet',350,18,.126,19,.043,1,1.16,1.24],
    ['Vesper',650,56,.5,7,.012,1,1.48,1.42],
    ['Firefly',900,17,.086,28,.043,1,1.2,1.36],
    ['Kestrel',1450,30,.146,24,.023,1,1.4,1.55],
    ['Cicada',2050,23,.098,32,.026,1,1.42,1.67],
    ['Bloom',850,16,.86,6,.152,9,1.08,1.55],
    ['Briar',1550,14,.5,9,.13,8,1.1,1.8],
    ['Tempest',2200,16,.38,12,.15,7,1.15,2.05],
    ['Needle',1100,48,.42,10,.008,1,1.95,1.32],
    ['Sundial',1950,76,.7,8,.01,1,2.65,1.7],
    ['Eclipse',3200,122,1.48,4,.006,1,3.35,2.2],
    ['Ox',1350,27,.17,48,.058,1,1.2,2.4],
    ['Monsoon',2550,21,.093,68,.052,1,1.2,2.8],
    ['Atlas',3050,40,.16,54,.037,1,1.36,2.6],
    ['Gale',0,68,.44,0,0,1,1,0],
].map(([name,cost,power,delay,cap,spread,rays,zoom,load],id)=>({
    name,source:'standard',role:roles[id],cost,power,delay,cap,spread,rays,zoom,load,id,group:Math.floor(id/3),slot:id<3?1:id===15?2:0
}));
export const charms=[
    ['Smoke',300,'Hide in mist for 5s'],
    ['Radar',400,'Reveal rivals for 6s'],
    ['Health kit',500,'Restore 45 health'],
].map(([name,cost,info],id)=>({name,cost,info,id,source:'standard'}));

// Tuned in simulation seconds. Visual feedback and recoil on the hit ray
// are separate so turning down camera movement never alters accuracy.
const actions=[
    // model, weight, equip, kick, bloom per shot, recovery, full-power range, report
    ['P226',.76,.17,.76,.011,.104,10,'p226'],
    ['P226 Auto',.81,.19,.49,.009,.091,8,'p226'],
    ['M1911',.88,.21,1.25,.021,.108,14,'m1911'],
    ['MP5A5',.83,.19,.51,.008,.069,10,'mp5a5'],
    ['AK-47',1,.235,1.02,.014,.074,19,'ak74'],
    ['M4A1',.96,.22,.74,.011,.079,17,'m4a1'],
    ['870',1.09,.25,1.58,.025,.09,6,'shotgun'],
    ['870 Tactical',1.12,.27,1.23,.022,.09,6,'shotgun'],
    ['Box-fed 870',1.15,.28,1.08,.024,.08,6,'shotgun'],
    ['VSS',1.05,.25,.72,.016,.093,22,'vss'],
    ['M24',1.16,.29,1.35,.026,.08,28,'m24'],
    ['AWM',1.26,.33,1.72,.036,.071,36,'awm'],
    ['SCAR-L',1.22,.3,1.09,.014,.068,18,'scarl'],
    ['M4 Support',1.28,.32,.78,.011,.069,15,'m4a1'],
    ['AK Support',1.31,.34,1.14,.015,.073,20,'ak74'],
    ['Field knife',.66,.14,0,0,.105,0,null]
];
gear.forEach((g,i)=>{
    const [model,weight,equip,kick,climb,recovery,range,sample]=actions[i];
    Object.assign(g,{model,modelId:i,scoped:g.group===3||i===13||i===14,weight,equip,kick,climb,recovery,range,sample,flash:i===9?.075:kick});
});
export function drawWeapon(p,item,time){
    p.equipAt=time;
    p.shotAt=p.inspectAt=p.castAt=null;
    p.wait=item.equip;
    p.rise=p.drift=p.bloom=p.refill=0;
    p.zoom=false;
}
