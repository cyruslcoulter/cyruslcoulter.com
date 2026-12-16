import {Match,sides,sites,goal,gear,groups,charms,clamp,wrap,dist} from './sunmarket.js';
import {profile,wheel} from './armory.js';
import {renderer} from './fresco.js';

const $=id=>document.getElementById(id);
const keys=new Set(),pad={x:0,y:0};
const fx={hit:0,hurt:0,kill:false,from:0};
let touch=matchMedia('(pointer:coarse)').matches||navigator.maxTouchPoints>0;
document.body.classList.toggle('touch',touch);
window.addEventListener('pointerdown',e=>{
    if(mode!=='shop'&&mode!=='spawn')return;
    touch=e.pointerType==='touch';
    document.body.classList.toggle('touch',touch);
},true);
let game=new Match(), mode='loading', draw, last, frame, sound=false, audio;
let shooting=false,using=false,notice='',until=0,feed=[],finger=null;
let shopTimer;
let speed=1, captureAt=0;
$('fast').onclick=()=>{
    speed=speed===1?5:1;
    $('fast').textContent=speed===1?'Speed up 5×':'Normal speed';
};
function tone(hz,duration=.1,type='triangle'){
    if(!sound||!audio)return;
    const o=audio.createOscillator(),a=audio.createGain(),t=audio.currentTime;
    o.type=type;
    o.frequency.setValueAtTime(hz,t);
    o.frequency.exponentialRampToValueAtTime(hz*.36,t+duration);
    a.gain.setValueAtTime(.09,t);
    a.gain.exponentialRampToValueAtTime(.001,t+duration);
    o.connect(a).connect(audio.destination);o.start(t);o.stop(t+duration);
}
$('sound').onclick=()=>{
    if(!window.AudioContext)return;
    audio??=new AudioContext();
    audio.resume();sound=!sound;
    $('sound').textContent=sound?'Sound on':'Sound off';
    tone(650);
};
const categories=[...groups.slice(0,5),'Extras'];
let category=1;
function updateGear(){
    const p=game.me;
    $('cash').textContent=game.cash;
    $('purse').textContent='◆ '+game.cash;
    const worn=p.slots.filter(id=>id!==null);
    if(p.charm!==null)worn.push(p.charm+16);
    if(p.shield)worn.push(19);
    $('belt').innerHTML=worn.map(id=>{
        const name=gear[id]?.name||charms[id-16]?.[0]||'Mantle';
        return `<span>${profile(id)}${name}</span>`;
    }).join('');
}
function showStock(group){
    category=group;
    const p=game.me;
    $('category').textContent=categories[group];
    Array.from($('wheel').children).forEach((el,i)=>el.setAttribute('aria-pressed',String(i===group)));
    const grid=$('shop');
    grid.replaceChildren();
    clearTimeout(shopTimer);
    $('tip').textContent='Select a purchase again to undo.';
    function item(type,id,label,cost,info,selected){
        const b=document.createElement('button');
        b.setAttribute('aria-pressed',String(selected));
        const icon=type==='gear'?id:type==='shield'?19:id+16;
        b.innerHTML=`${profile(icon)}<span><b>${label}</b><span>${info}</span></span><em>${selected?'Equipped':cost?'◆ '+cost:'Free'}</em>`;
        b.onclick=()=>{
            if(game.buy(type,id)){
                tone(780);
                const ix=Array.from(grid.children).indexOf(b);
                showStock(group);
                updateGear();
                grid.children[ix].focus({preventScroll:true});
                preview();
            }else{
                tone(160);
                $('tip').textContent='Not enough coins';
                clearTimeout(shopTimer);
                shopTimer=setTimeout(()=>{ $('tip').textContent='Select a purchase again to undo.'; },1400);
            }
        };
        grid.append(b);
    }
    if(group===5){
        charms.forEach(([label,cost,info],id)=>item('charm',id,label,cost,info,p.charm===id));
        item('shield',0,'Mantle',450,'50 armor',p.shield===50);
    }else{
        for(const g of gear.filter(g=>g.group===group)){
            const power=g.power+(g.rays>1?'×'+g.rays:'');
            const info=power+' hit · '+g.cap+' shots · '+(g.zoom>1.7?g.zoom+'×':(1/g.delay).toFixed(1)+'/s');
            item('gear',g.id,g.name,g.cost,info,p.slots[g.slot]===g.id);
        }
    }
}
function preview(){
    if(mode!=='spawn'&&mode!=='shop')return;
    draw(game,fx);
}
function setShop(open){
    mode=open?'shop':'spawn';
    $('store').hidden=!open;
    $('supply').classList.toggle('open',open);
    $('buy').setAttribute('aria-expanded',String(open));
    $('buyLabel').textContent=open?'Back':'Buy';
    if(open)showStock(category);
    else $('buy').focus({preventScroll:true});
}
$('buy').onclick=()=>setShop(mode==='spawn');
$('close').onclick=()=>setShop(false);
wheel($('wheel'),categories,showStock);
function spawn(){
    mode='spawn';
    resetControls();
    $('arena').hidden=false;
    $('arena').classList.add('ready');
    $('supply').hidden=false;
    $('store').hidden=true;
    $('buy').setAttribute('aria-expanded','false');
    $('supply').classList.remove('open');
    $('buyLabel').textContent='Buy';
    $('round').textContent=game.round;
    $('side').textContent=sides[game.team];
    $('objective').textContent=goal[game.team];
    fx.hit=fx.hurt=0;
    updateGear();
    preview();
}
$('view').addEventListener('pointerdown',e=>{
    if(mode!=='spawn')return;
    $('view').setPointerCapture(e.pointerId);
    finger={id:e.pointerId,x:e.clientX,y:e.clientY};
});
window.addEventListener('resize',()=>requestAnimationFrame(preview));

function resetControls(){
    keys.clear();shooting=false;using=false;finger=null;
    pad.x=pad.y=0;
    $('pad').firstElementChild.style.transform='';
}
function popup(state,title,summary,next){
    mode=state;
    resetControls();
    cancelAnimationFrame(frame);
    if(document.pointerLockElement)document.exitPointerLock();
    $('headline').textContent=title;
    $('summary').textContent=summary;
    $('continue').textContent=next;
    $('guide').hidden=state==='result';
    $('panel').showModal();
    $('panel').scrollTop=0;
}
function pause(){
    if(mode==='play')popup('pause','Paused',goal[game.team],'Resume');
}
function lock(){
    if(!touch&&!document.pointerLockElement){
        captureAt=Infinity;
        try{ $('view').requestPointerLock?.()?.catch(()=>{}); }catch{ /* Drag and arrow keys remain available. */ }
    }
}
function play(){
    mode='play';
    $('supply').hidden=true;
    $('arena').classList.remove('ready');
    resetControls();
    lock();

    last=performance.now();
    frame=requestAnimationFrame(tick);
}
let helpFrom;
$('help').onclick=()=>{
    helpFrom=mode;
    popup('help','How to play','','Got it');
};
$('pause').onclick=pause;
$('panel').oncancel=e=>{e.preventDefault();$('continue').click();};
$('continue').onclick=()=>{
    $('panel').close();
    if(mode==='pause')return play();
    if(mode==='result'){
        if(game.result.done)game=new Match();
        else game.prepare();
        window.scrollTo(0,0);
    }
    if(mode==='help'){mode=helpFrom;preview();return;}
    spawn();
};
$('go').onclick=()=>{
    speed=1;
    $('fast').hidden=true;
    $('fast').textContent='Speed up 5×';
    fx.hit=fx.hurt=0;
    feed=[];
    notice=touch?'Drag to look · Hold Fire':'WASD to move · Mouse to look · P to pause';
    until=3.8;
    $('feed').replaceChildren();
    play();
};
function aim(dx,dy){
    const p=game.me;
    if(!p.hp||(mode!=='play'&&mode!=='spawn'))return;
    const k=(touch ? .0055 : .0026)*Number($('sense').value)/(p.zoom?gear[p.slots[p.slot]].zoom:1);
    p.face=wrap(p.face+dx*k);
    p.pitch=clamp(p.pitch-dy*k,-.52,.52);
    if(mode==='spawn')preview();
}
function focus(){
    const p=game.me;
    if(p.hp&&!p.refill&&p.slot!==2)p.zoom=!p.zoom;
}
function swap(){
    let n=game.me.slot;
    do {n=(n+1)%3;} while(game.me.slots[n]===null);
    game.switch(n);
}
document.addEventListener('pointerlockchange',()=>{
    if(!document.pointerLockElement)pause();
    else captureAt=performance.now();
});
window.addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
window.addEventListener('pagehide',pause);
window.addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey)return;
    if(mode==='spawn'||mode==='shop'){
        if(!e.repeat && (e.code==='KeyB'||(mode==='shop'&&e.code==='Escape'))){
            e.preventDefault();
            setShop(mode==='spawn');
        }
        return;
    }
    if(mode!=='play')return;
    if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
    if(e.repeat)return;
    keys.add(e.code);
    if(e.code==='KeyP'||e.code==='Escape')pause();
    if(e.code==='KeyR')game.reload();
    if(e.code==='KeyQ')swap();
    if(e.code==='KeyF')game.use();
    if(e.code==='KeyZ')focus();
    if(/^Digit[123]$/.test(e.code))game.switch(Number(e.code[5])-1);
});
window.addEventListener('keyup',e=>keys.delete(e.code));
$('arena').oncontextmenu=e=>e.preventDefault();
$('view').onpointerdown=e=>{
    if(mode!=='play')return;
    if(e.button===2)return focus();
    if(e.button!==0)return;
    if(e.pointerType==='mouse')shooting=true;
    if(!document.pointerLockElement){
        $('view').setPointerCapture(e.pointerId);
        finger={id:e.pointerId,x:e.clientX,y:e.clientY};
    }
};
document.addEventListener('mousemove',e=>{
    // Ignore the cursor being recentered by the browser when capture begins.
    if(document.pointerLockElement&&performance.now()-captureAt>60)aim(e.movementX,e.movementY);
});
function drag(e){
    if(finger?.id!==e.pointerId)return;
    aim(e.clientX-finger.x,e.clientY-finger.y);
    finger.x=e.clientX;finger.y=e.clientY;
}
$('view').onpointermove=drag;
$('view').onlostpointercapture=()=>{finger=null;shooting=false;};
window.addEventListener('pointerup',e=>{if(e.pointerType==='mouse'&&e.button===0)shooting=false;});
function stick(e){
    const rect=$('pad').getBoundingClientRect();
    const x=e.clientX-rect.x-rect.width/2,y=e.clientY-rect.y-rect.height/2;
    const f=Math.max(34,Math.hypot(x,y));
    pad.x=x/f;pad.y=-y/f;
    $('pad').firstElementChild.style.transform=`translate(${34*pad.x}px,${-34*pad.y}px)`;
}
for(const id of ['pad','shoot','use']){
    const el=$(id);
    el.onpointerdown=e=>{
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        if(id==='pad')stick(e);
        if(id==='use')using=true;
        if(id==='shoot'){shooting=true;finger={id:e.pointerId,x:e.clientX,y:e.clientY};}
    };
    el.onpointermove=e=>{
        if(!el.hasPointerCapture(e.pointerId))return;
        if(id==='pad')stick(e);
        if(id==='shoot')drag(e);
    };
    el.onlostpointercapture=()=>{
        if(id==='pad'){pad.x=pad.y=0;el.firstElementChild.style.transform='';}
        if(id==='use')using=false;
        if(id==='shoot'){shooting=false;finger=null;}
    };
}
$('load').onclick=()=>game.reload();
$('charm').onclick=()=>game.use();
$('focus').onclick=focus;
$('swap').onclick=swap;
function processEvents(){
    for(const e of game.events){
        switch(e.type){
            case 'fire':tone(168+e.g.id*12,.13,'sawtooth');break;
            case 'bot':tone(128,.07);break;
            case 'reload':tone(400,.21);break;
            case 'hit':fx.hit=.16;fx.kill=e.kill;tone(e.kill?1200:720);break;
            case 'hurt':fx.hurt=.27;fx.from=e.from;tone(103,.17);break;
            case 'notice':notice=e.text;until=game.t+2;tone(920,.32);break;
            case 'ko':{
                const line=document.createElement('div');
                line.textContent=e.a.name+'  ›  '+e.b.name;
                line.style.color=e.a.team===game.team?'#8affe9':'#ff9e8a';
                feed.push({line,end:game.t+3});
                $('feed').append(line);
                break;
            }
        }
    }
    game.events=[];
    while(feed.length>3||feed[0]?.end<game.t)feed.shift().line.remove();
}
function label(id,text){
    if($(id).textContent!==text)$(id).textContent=text;
}
function hud(){
    const p=game.me,g=gear[p.slots[p.slot]];
    const count=t=>game.units.filter(u=>u.team===t&&u.hp).length;
    label('ours',String(count(game.team)));
    label('theirs',String(count(1-game.team)));
    const time=Math.ceil(game.time);
    label('clock',Math.floor(time/60)+':'+String(time%60).padStart(2,'0'));
    const goal=game.lit?(game.team?'Extinguish ':'Protect ')+game.lit.id:game.team?'Guard A + B':'Light A or B';
    label('mission',goal+'  ·  '+game.wins.join(' – '));
    label('health',p.hp?'♥ '+p.hp+'   ◈ '+p.shield:game.view.hp&&game.view.team===game.team?'Spectating '+game.view.name:'Team out');
    $('fast').hidden=!!p.hp;
    const ammo=g.cap?p.ammo[p.slot]+' / '+p.reserve[p.slot]:'';
    label('ammo',p.hp?(p.refill?'Refilling…':g.name+'  '+ammo)+(p.charm!==null?'  ·  '+charms[p.charm][0]:''):'');
    const near=sites.find(s=>dist(p,s)<1.62&&(!game.lit||game.lit===s));
    let text=game.t<until?notice:'';
    if(g.cap&&!p.ammo[p.slot]&&!p.refill)text=p.reserve[p.slot]?'Refill '+(touch?'':'[R]'):'Swap gear '+(touch?'':'[Q]');
    if(near&&game.team===Number(!!game.lit))text=(p.charge?Math.floor(p.charge*100)+'%':'Hold E')+' · '+(game.team?'Extinguish ':'Light ')+near.id;
    label('prompt',p.hp?text:'');
    $('charm').hidden=p.charm===null;
    $('use').hidden=!near||game.team!==Number(!!game.lit);
    $('touch').hidden=!p.hp;
}
function tick(now){
    if(mode!=='play')return;
    let dt=Math.min(.12,Math.max(0,(now-last)/1000));last=now;
    dt*=speed;
    fx.hurt=Math.max(0,fx.hurt-dt);fx.hit=Math.max(0,fx.hit-dt);
    const key=k=>Number(keys.has(k));
    const input={x:key('KeyD')-key('KeyA')+pad.x,y:key('KeyW')-key('KeyS')+pad.y,
        turn:key('ArrowRight')-key('ArrowLeft'),tilt:key('ArrowUp')-key('ArrowDown'),
        fire:shooting||keys.has('Space'),use:using||keys.has('KeyE')};
    while(dt>0&&!game.result){
        const t=Math.min(dt,1/60);
        game.step(t,input);
        dt-=t;
    }
    processEvents();
    draw(game,fx);
    hud();
    if(game.result){
        const {won,why,done}=game.result;
        const title=(done?'Match ':'Round ')+(won?'won':'lost');
        const score=game.wins.join(' – ')+'  ·  '+game.kos+' eliminations, '+game.deaths+' deaths.';
        popup('result',title,why+'. '+score+(game.round===3?' Switch sides and guard the shrines.':''),done?'New match':'Next round');
    }else frame=requestAnimationFrame(tick);
}
try {
    draw=await renderer($('view'),$('radar'));
    $('loading').hidden=true;
    spawn();
} catch(error) {
    console.error(error);
    $('loading').innerHTML='<p>Sunmarket could not load.</p><button>Try again</button> <a href="/arcade.html">Arcade</a>';
    $('loading').querySelector('button').onclick=()=>location.reload();
}
