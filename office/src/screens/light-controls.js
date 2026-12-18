import { ZONES, EFFECTS, PRESETS, white } from '../world/studio-lighting.js';

function hsv(h,s,v=1){
    const f=n=>{const k=(n+h*6)%6;return v*(1-s*Math.max(0,Math.min(k,4-k,1)));};
    return '#'+[5,3,1].map(n=>Math.round(255*f(n)).toString(16).padStart(2,'0')).join('');
}
let wheel;
function disk(){
    if(wheel)return wheel;
    wheel=document.createElement('canvas');wheel.width=wheel.height=232;
    const g=wheel.getContext('2d');
    for(let y=-116;y<=116;y++)for(let x=-116;x<=116;x++){
        const d=Math.hypot(x,y)/116;if(d>1)continue;
        g.fillStyle=hsv(Math.atan2(y,x)/(2*Math.PI)+.5,d);
        g.fillRect(x+116,y+116,1,1);
    }
    return wheel;
}
export function studioControls(ui,os,{x,y,w}){
    if(!os.suite?.ready)return false;
    const room=os.lightRoom??os.room;
    ui.choice('light-room',room,[[1,'Office 1'],[2,'Office 2']],x+440,y-110,550,v=>os.lightRoom=v);
    if(room!==2)return false;
    const lights=os.suite.lights,c=lights.config,index=os.zone??0,z=c.zones[index];
    const edit=fn=>v=>{fn(v);lights.sync();};
    const chooseColor=v=>{if(c.mono)c.shared=v;else z.hex=v;};
    const chosen=c.mono?c.shared:z.hex;
    const button=(id,label,a,b,width,on,active=false)=>ui.button(id,label,x+a,y+b,width,54,on,{active,size:23});
    ui.toggle('master','Master',c.master,x,y,265,edit(v=>c.master=v));
    ui.slider('dim','Brightness',c.brightness,x+320,y-8,426,edit(v=>c.brightness=v));
    ui.toggle('mono','Mono',c.mono,x+815,y,245,edit(v=>c.mono=v));
    ui.slider('studioTint','Glass tint',c.tint,x+1130,y-8,454,edit(v=>c.tint=v));
    PRESETS.forEach((p,i)=>button('preset'+i,p,i*215,89,199,()=>lights.use(p),p===c.preset));
    button('save','Save as…',1075,89,182,()=>{
        const name=window.prompt('Preset name')?.trim().slice(0,22);
        if(name)lights.save(name);
    });
    const own=Object.keys(lights.custom);
    if(own.length)button('custom',own.includes(c.preset)?c.preset:'Saved presets ›',1271,89,313,()=>lights.use(own[(own.indexOf(c.preset)+1)%own.length]));
    ZONES.forEach((name,i)=>{
        const row=y+162+i*56;
        ui.button('zone'+i,name,x,row,302,50,()=>os.zone=i,{active:index===i,size:23});
        const a=c.zones[i];
        ui.rect(x+16,row+19,12,12,a.on?(c.mono?c.shared:a.hex):'#444',6);
    });
    ui.toggle('power','Power',z.on,x+358,y+164,251,v=>lights.level(index,v?z.value:0));
    ui.slider('value','Zone brightness',z.value,x+684,y+161,411,edit(v=>z.value=v));
    ui.slider('kelvin','White point',(z.temp-1800)/4700,x+1158,y+161,426,edit(v=>{
        z.temp=Math.round(1800+v*4700);chooseColor(white(z.temp));
    }),{format:()=>z.temp+' K'});
    const left=x+363,top=y+260;
    ui.ctx.drawImage(disk(),left,top);
    ui.region('wheel',left,top,232,232,{onDrag:edit(p=>{
        const dx=p.x-left-116,dy=p.y-top-116;
        chooseColor(hsv(Math.atan2(dy,dx)/(2*Math.PI)+.5,Math.min(1,Math.hypot(dx,dy)/116)));
    })});
    ui.rect(x+644,y+275,53,53,chosen,10);
    const hex=(start,set)=>{
        const v=window.prompt('Hex color',start)?.trim();
        if(/^#?[a-f0-9]{6}$/i.test(v)){set('#'+v.replace('#',''));lights.sync();}
    };
    button('hex',chosen.toUpperCase(),716,275,215,()=>hex(chosen,chooseColor));
    if(!c.mono){
        ui.rect(x+982,y+275,53,53,z.end,10);
        button('end','Flow end   '+z.end.toUpperCase(),1055,275,333,()=>hex(z.end,v=>z.end=v));
        ui.choice('effect',z.fx,EFFECTS.map((e,i)=>[i,e]),x+642,y+371,942,edit(v=>z.fx=v),21);
        ui.slider('speed','Effect speed',z.speed,x+642,y+475,520,edit(v=>z.speed=v));
        ui.choice('direction',z.dir,[[1,'Forward'],[-1,'Reverse']],x+1216,y+492,369,edit(v=>z.dir=v),21);
    }else ui.text('All zones share this color. Each keeps its own brightness.',x+642,y+407,{size:25});
    ui.text('Drag the color wheel or click a hex value to edit it.',x+359,y+636,{size:23,color:'#b7b8bf'});
    return true;
}
