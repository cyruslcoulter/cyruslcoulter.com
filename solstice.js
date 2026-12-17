import {actionFor,keyName,keyEditor} from './solstice-controls.js';
import {zones,cell} from './districts.js';
import {Match,buySeconds,sides,sites,goal,gear,groups,charms,clamp,wrap,dist} from './sunmarket.js';
import {profile,wheel} from './armory.js';
import {Deathmatch} from './deathmatch.js';
import {matchUI,clock} from './match-ui.js';
import {settings} from './armory-settings.js';
import {effects} from './armory-effects.js';
import {armoryAudio} from './armory-audio.js';
import {renderer} from './fresco.js';

const $=id=>document.getElementById(id);
settings($('graphics'));
const keys=new Set(),pad={x:0,y:0};
const fx={hit:0,hurt:0,kill:false,from:0};
let touch=matchMedia('(pointer:coarse)').matches||navigator.maxTouchPoints>0;
document.body.classList.toggle('touch',touch);
window.addEventListener('pointerdown',e=>{
    if(!['lobby','shop','spawn'].includes(mode))return;
    touch=e.pointerType==='touch';
    document.body.classList.toggle('touch',touch);
},true);
let mixer,game, mode='loading', draw, last, frame, sound=false, audio;
let shooting=false,using=false,pendingTake=null,notice='',until=0,feed=[],finger=null;
let shopTimer,buyFrame,buyLeft,previousBuyTime;
let verticalTap=0,queuedJump=false,ending=0;
function buyTimer(now){
    if(mode==='spawn'||mode==='shop'){
        if(!document.hidden)buyLeft=Math.max(0,buyLeft-Math.max(0,now-previousBuyTime)/1000);
        const seconds=Math.ceil(buyLeft);
        label('remaining','0:'+String(seconds).padStart(2,'0'));
        $('buyClock').classList.toggle('urgent',seconds<=5);
        if(!seconds)return startRound();
    }
    previousBuyTime=now;
    buyFrame=requestAnimationFrame(buyTimer);
}
document.addEventListener('visibilitychange',()=>{previousBuyTime=performance.now();});
$('level').onchange=()=>{game.level=$('level').value;};
let speed=1, captureAt=0, requestingLock=false;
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
    mixer??=armoryAudio(audio);
    mixer.mute(!sound);
    $('sound').textContent=sound?'Sound on':'Sound off';
    $('lobbySound').textContent=$('sound').textContent;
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
        const name=gear[id]?.role||charms[id-16]?.name||'Armor';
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
        for(const c of charms)if(c.source==='standard')item('charm',c.id,c.name,c.cost,c.info,p.charm===c.id);
        item('shield',0,'Armor',450,'50 armor',p.shield===50);
    }else{
        for(const g of gear.filter(g=>g.source==='standard'&&g.group===group)){
            const power=g.power+(g.rays>1?'×'+g.rays:'');
            const info=power+' hit · '+g.cap+' shots · '+(g.zoom>1.7?g.zoom+'×':(1/g.delay).toFixed(1)+'/s');
            item('gear',g.id,g.role,g.cost,g.name+' · '+info,p.slots.includes(g.id));
        }
    }
}
function preview(){
    if(mode!=='spawn'&&mode!=='shop')return;
    draw(game,fx);
    if(draw.rig&&!draw.rig.ready){
        const current=game.me,id=current.slots[current.slot];
        draw.rig.request(id).then(model=>{
            if(model&&game?.me===current&&current.slots[current.slot]===id&&(mode==='spawn'||mode==='shop'))draw(game,fx);
        });
    }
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
    ending=0;
    $('level').value=game.level;
    buyLeft=buySeconds(game.round);
    previousBuyTime=performance.now();
    buyTimer(previousBuyTime);
    resetControls();
    $('arena').hidden=false;
    $('arena').classList.add('ready');
    $('arena').classList.remove('watching');
    $('pad').hidden=false;
    $('spectator').hidden=true;
    $('supply').hidden=false;
    $('store').hidden=true;
    $('buy').setAttribute('aria-expanded','false');
    $('supply').classList.remove('open');
    $('buyLabel').textContent='Buy';
    $('round').textContent=game.round;
    $('side').textContent=sides[game.team];
    $('objective').textContent=objective();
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

let returnMode;
function objective(){
    if(!game||game.dm)return game?.ffa?'Free-for-all · Most eliminations wins':'Team deathmatch · Sun vs Moon';
    return goal[game.team].replace('Hold E','Hold '+(touch?'E':keyName('use')));
}
function refreshHints(){
    $('objective').textContent=objective();
    if(returnMode==='pause')$('summary').textContent=objective();
    const key=keyName;
    if(game?.dm){
        $('keyboardGuide').textContent=`${['forward','left','back','right'].map(key).join(' / ')} walk · ${key('sprint')} sprint · ${key('crouch')} crouch / fly down · ${key('jump')} jump / fly up · ${key('inventory')} inventory · ${key('buy')} loadout · ${key('scoreboard')} scores · ${key('reload')} refill · ${key('inspect')} inspect · ${key('use')} pick up / respawn · ${key('cast')} item · ${key('pause')} pause`;
        return;
    }
    $('buyKey').textContent=key('buy');
    $('keyboardGuide').textContent=`${['forward','left','back','right'].map(key).join(' / ')} walk · ${key('sprint')} sprint · ${key('crouch')} crouch / fly down · ${key('jump')} jump / fly up · ${key('inventory')} inventory · ${key('buy')} buy · ${key('reload')} refill · ${key('inspect')} inspect · ${key('cycle')} cycle gear · ${key('use')} pick up / shrine · ${key('cast')} item · ${key('pause')} pause. See Keybinds for all controls.`;
}
const editor=keyEditor($('keyRows'),$('keyNote'),refreshHints);
function renderPack(){
    const p=game.me;
    $('pockets').replaceChildren();
    p.slots.forEach((id,i)=>{
        const g=gear[id];
        const row=document.createElement('button');
        row.disabled=!g||!p.hp||game.result;
        row.setAttribute('aria-pressed',String(i===p.slot));
        const title=['Primary','Secondary','Melee'][i];
        row.innerHTML=`${g?profile(id):'<span></span>'}<span><small>${title}</small>
            <strong>${g?.role||'Empty'}</strong>${g?.name||'Buy gear at spawn'} ${g?.cap?' · '+p.ammo[i]+' / '+p.reserve[i]:''}</span>
            <kbd>${keyName(['primary','secondary','blade'][i])}</kbd>`;
        row.onclick=()=>{game.switch(i);renderPack();};
        $('pockets').append(row);
    });
    const equipment=`Armor ${p.shield} · ${charms[p.charm]?.name||'No utility item'}`;
    $('extras').textContent=game.dm?equipment:equipment+' · '+game.cash+' coins';
    $('exchange').disabled=!p.hp;
    if(!game.dm)updateGear();
    draw(game,fx);
}
function manage(section){
    if($('manager').open)return;
    returnMode=mode;
    mode='manage';
    resetControls();
    cancelAnimationFrame(frame);
    if(document.pointerLockElement)document.exitPointerLock();
    const pack=section==='inventory';
    $('sectionTitle').textContent=pack?'Inventory':'Keybinds';
    $('loadout').hidden=!pack;
    $('bindings').hidden=pack;
    if(pack)renderPack();else editor.open();
    $('manager').showModal();
    $('manager').scrollTop=0;
}
function done(){
    $('manager').close();
    if(returnMode==='play')play();
    else{
        mode=returnMode;
        if(mode==='shop')showStock(category);
        preview();
    }
}
$('exchange').onclick=()=>{game.swapSlots();renderPack();};
$('done').onclick=done;
$('defaults').onclick=()=>editor.reset();
$('manager').oncancel=e=>{e.preventDefault();done();};
for(const id of ['pausedItems','items','pack'])$(id).onclick=()=>manage('inventory');
for(const id of ['pausedKeys','binding'])$(id).onclick=()=>manage('keys');
refreshHints();
function observe(){
    if(game.me.hp)return;
    resetControls();
    if(game.view.free)game.follow();
    else game.freeCamera();
}
$('watch').onclick=observe;
$('next').onclick=()=>game.follow();
for(const id of ['rise','lower']){
    const el=$(id);
    el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);keys.add(id);};
    el.onlostpointercapture=()=>keys.delete(id);
}
function spectatorHUD(){
    const free=game.view.free;
    const title=free?'Free flight · '+game.view.eye.toFixed(1):'Following '+game.view.name;
    label('observerTitle',title+(!touch&&free?' · '+keyName('jump')+' up / '+keyName('crouch')+' down':''));
    label('watch',(touch?'':keyName('watch')+' · ')+(free?'Follow':'Fly'));
    label('next',(touch?'':keyName('next')+' · ')+'Next');
    label('fast',(touch?'':keyName('fast')+' · ')+(speed===1?'5×':'1×'));
    $('flight').hidden=!free;
    $('pad').hidden=!free;
}

function resetControls(){
    keys.clear();queuedJump=false;verticalTap=0;
    for(const id of ['run','duck'])$(id).setAttribute('aria-pressed','false');
    shooting=false;using=false;pendingTake=null;finger=null;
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
    $('roundGuide').hidden=$('classicGuide').hidden=!!game.dm;
    $('dmGuide').hidden=!game.dm;
    if(game.dm)ui.board(game,false);
    $('panel').showModal();
    $('panel').scrollTop=0;
}
function pause(){
    if(mode==='play'&&!game.result)popup('pause','Paused',objective(),'Resume');
}
function lock(){
    if(!touch&&!document.pointerLockElement&&!requestingLock){
        captureAt=Infinity;
        requestingLock=true;
        try{
            const pending=$('view').requestPointerLock?.();
            Promise.resolve(pending).catch(()=>{}).finally(()=>{requestingLock=false;});
        }catch{requestingLock=false;} // Drag and arrow keys remain available.
    }
}
function play(){
    mode='play';
    $('supply').hidden=true;
    $('arena').hidden=false;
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
        if(game.result.done){const level=game.level;game.dispose();attach(new Match(level));}
        else game.prepare();
        window.scrollTo(0,0);
    }
    if(mode==='help'){mode=helpFrom;preview();return;}
    spawn();
};
$('go').onclick=startRound;
function startRound(){
    if(mode!=='spawn'&&mode!=='shop')return;
    cancelAnimationFrame(buyFrame);
    clearTimeout(shopTimer);
    $('level').blur();
    speed=1;
    $('fast').hidden=true;
    $('fast').textContent='Speed up 5×';
    fx.hit=fx.hurt=0;
    feed=[];
    notice=touch?'Drag to look · Hold Fire':keyName('inventory')+' inventory · Mouse to look · '+keyName('pause')+' pause';
    until=3.8;
    $('feed').replaceChildren();
    play();
};
function aim(dx,dy){
    const p=game.view;
    if((p!==game.me&&!p.free)||(mode!=='play'&&mode!=='spawn'))return;
    const k=(touch ? .0055 : .0026)*Number($('sense').value)/(p.zoom?gear[p.slots[p.slot]].zoom:1);
    p.face=wrap(p.face+dx*k);
    p.pitch=clamp(p.pitch-dy*k,p.free?-1.25:-.52,.52);
    if(mode==='spawn')preview();
}
function focus(){
    const p=game.me;
    if(p.hp&&!p.refill&&p.slot!==2){p.inspectAt=null;p.zoom=!p.zoom;}
}
function swap(){
    let n=game.me.slot;
    do {n=(n+1)%3;} while(game.me.slots[n]===null);
    game.switch(n);
}
document.addEventListener('pointerlockchange',()=>{
    // A capture request may resolve after a fast restart or a menu opened.
    if(!document.pointerLockElement)pause();
    else if(mode!=='play')document.exitPointerLock();
    else{
        finger=null;
        captureAt=performance.now();
    }
});
window.addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
window.addEventListener('pagehide',pause);
// Capture the modifier itself before the browser can use it to focus
// its menus. Don't rely on a movement event to report the Alt modifier.
function flightKey(e){
    if(mode!=='play'||game.result||e.ctrlKey||e.metaKey)return;
    const a=actionFor(e.code|| (e.key==='Alt'?'AltLeft':''));
    if(a!=='crouch'&&(a!=='jump'||game.me.hp))return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if(e.type==='keyup')keys.delete(a);
    else if(!e.repeat){
        keys.add(a);
        if(!game.me.hp)verticalTap=a==='crouch'?-1:1;
    }
}
window.addEventListener('keydown',flightKey,true);
window.addEventListener('keyup',flightKey,true);
window.addEventListener('keydown',e=>{
    if($('graphics').open)return;
    if(mode==='manage'&&!$('bindings').hidden&&editor.capture(e))return;
    if(e.ctrlKey||e.metaKey||(e.altKey&&mode!=='play'))return;
    const a=actionFor(e.code);
    if(mode==='manage'){
        if(!$('loadout').hidden&&a==='inventory'){e.preventDefault();if(!e.repeat)done();}
        return;
    }
    if(mode==='spawn'||mode==='shop'){
        if(e.repeat){if(a==='inventory')e.preventDefault();return;}
        if(a==='buy'||(mode==='shop'&&e.code==='Escape')){
            e.preventDefault();
            setShop(mode==='spawn');
        }else if(a==='inventory'){
            e.preventDefault();manage('inventory');
        }
        return;
    }
    if(mode!=='play'||game.result)return;
    if(a||e.code==='Space')e.preventDefault();
    if(e.repeat)return;
    if(a==='pause'||e.code==='Escape')return pause();
    if(game.dm&&a==='scoreboard')return ui.board(game);
    if(game.dm&&a==='buy')return ui.openKit();
    if(a==='inventory')return manage('inventory');
    if(!a)return;
    keys.add(a);
    if(!game.me.hp){
        if(a==='watch')observe();
        if(a==='next')game.follow();
        if(a==='fast'&&!game.dm)$('fast').click();
        if(a==='use'&&game.dm)game.respawn(game.me);
        return;
    }
    if(a==='use'&&takeWeapon())keys.delete(a);
    if(a==='jump')queuedJump=true;
    if(a==='inspect')game.inspect();
    if(a==='reload')game.reload();
    if(a==='cycle')swap();
    if(a==='cast')game.use();
    if(a==='focus')focus();
    const slot=['primary','secondary','blade'].indexOf(a);
    if(slot>=0)game.switch(slot);
});
window.addEventListener('keyup',e=>{
    if(mode==='play'&&e.code==='AltLeft')e.preventDefault();
    const a=actionFor(e.code);
    if(a==='use')releaseUse();
    keys.delete(a);
});

$('arena').oncontextmenu=e=>e.preventDefault();
$('view').onpointerdown=e=>{
    if(mode!=='play'||!$('liveBoard').hidden)return;
    if(!game.me.hp&&e.pointerType==='mouse'&&e.button===2)return observe();
    if(e.button===2)return focus();
    if(e.button!==0)return;
    if(e.pointerType==='mouse'){
        shooting=true;
        // A timer expiry has no user activation for pointer lock.
        if(!document.pointerLockElement)lock();
    }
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
        if(id==='use')using=!takeWeapon();
        if(id==='shoot'){shooting=true;finger={id:e.pointerId,x:e.clientX,y:e.clientY};}
    };
    el.onpointermove=e=>{
        if(!el.hasPointerCapture(e.pointerId))return;
        if(id==='pad')stick(e);
        if(id==='shoot')drag(e);
    };
    el.onlostpointercapture=()=>{
        if(id==='pad'){pad.x=pad.y=0;el.firstElementChild.style.transform='';}
        if(id==='use'){using=false;releaseUse();}
        if(id==='shoot'){shooting=false;finger=null;}
    };
}
$('jump').onpointerdown=e=>{e.preventDefault();queuedJump=true;};
for(const [id,action,other] of [['run','sprint','crouch'],['duck','crouch','sprint']]){
    $(id).onclick=()=>{
        keys.delete(other);
        if(keys.has(action))keys.delete(action);else keys.add(action);
        $('run').setAttribute('aria-pressed',String(keys.has('sprint')));
        $('duck').setAttribute('aria-pressed',String(keys.has('crouch')));
    };
}
$('load').onclick=()=>game.reload();
$('charm').onclick=()=>game.use();
$('focus').onclick=focus;
$('swap').onclick=swap;
function processEvents(){
    for(const e of game.events){
        switch(e.type){
            case 'hit':fx.hit=.16;fx.kill=e.kill;tone(e.kill?1200:720);break;
            case 'hurt':fx.hurt=.27;fx.from=e.from;tone(103,.17);break;
            case 'notice':notice=e.text;until=game.t+2;tone(920,.32);break;
            case 'award':ui.award(e.text);tone(e.hz,.19);break;
            case 'spawn':
                if(e.p===game.me){resetControls();$('pad').hidden=false;fx.hit=fx.hurt=0;}
                break;
            case 'ko':{
                if(e.b===game.me)resetControls();
                const line=document.createElement('div');
                line.textContent=e.a.name+'  ›  '+e.b.name;
                if(e.weapon)line.textContent=e.a.name+'  ·  '+e.weapon+(e.head?' ◇':'')+'  ›  '+e.b.name;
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
function shrine(p){
    return p.hp&&!game.dm&&game.team===Number(!!game.lit)&&
        sites.find(s=>dist(p,s)<1.62&&(!game.lit||game.lit===s));
}
function takeWeapon(){
    const p=game.me,item=game.ground.nearby(p);
    if(!item)return false;
    if(shrine(p)){
        // At an objective, a tap takes the weapon. Holding Use continues the
        // existing shrine interaction without silently exchanging equipment.
        pendingTake={id:item.uid,at:performance.now()};
        return false;
    }
    return game.ground.collect(p,item.uid);
}
function releaseUse(){
    if(pendingTake&&mode==='play'&&performance.now()-pendingTake.at<260){
        game.ground.collect(game.me,pendingTake.id);
    }
    pendingTake=null;
}
function hud(){
    const p=game.me,g=gear[p.slots[p.slot]];
    if(game.dm)ui.hud(game,touch);
    else{
        const count=t=>game.units.filter(u=>u.team===t&&u.hp).length;
        label('ours',String(count(game.team)));
        label('theirs',String(count(1-game.team)));
        const goal=game.lit?(game.team?'Extinguish ':'Protect ')+game.lit.id:game.team?'Guard A + B':'Light A or B';
        label('mission',goal+'  ·  '+game.wins.join(' – '));
    }
    const location=zones[cell(game.view.x,game.view.y)];
    const pace=p.hp?(p.jump?'Airborne':p.duck>.5?'Crouched':p.sprinting&&p.blend>.1?'Sprint':''):'';
    label('location',location+(pace?' · '+pace:''));
    const time=Math.max(0,Math.ceil(game.time));
    label('clock',clock(time));
    $('spectator').hidden=!!p.hp;
    $('arena').classList.toggle('watching',!p.hp);
    if(!p.hp)spectatorHUD();
    label('health',p.hp?'♥ '+p.hp+'   ◈ '+p.shield:game.view.hp&&game.view.team===game.team?'Spectating '+game.view.name:'Team out');
    $('fast').hidden=!!p.hp||!!game.dm;
    const ammo=g.cap?p.ammo[p.slot]+' / '+p.reserve[p.slot]:'';
    label('ammo',p.hp?(p.refill?'Refilling…':(game.dm?g.name+' · ':'')+g.role+'  '+ammo)+(p.charm!==null?'  ·  '+charms[p.charm].name:''):'');
    const near=shrine(p),drop=game.ground.nearby(p);
    let text=game.t<until?notice:'';
    if(p.inspectAt!=null&&game.t-p.inspectAt<3.25)text='';
    if(g.cap&&!p.ammo[p.slot]&&!p.refill)text=p.reserve[p.slot]?'Refill '+(touch?'':'['+keyName('reload')+']'):'Swap gear '+(touch?'':'['+keyName('cycle')+']');
    if(drop){
        const gun=gear[drop.id];
        text=(touch?'Take':'['+keyName('use')+'] Pick up')+' · '+gun.name+'  '+drop.ammo+' / '+drop.reserve;
    }
    if(near){
        const hold=p.charge?Math.floor(p.charge*100)+'%':'Hold '+(touch?'E':keyName('use'));
        const tap=drop&&!p.charge?'Tap for '+gear[drop.id].name+'  ·  ':'';
        text=tap+hold+' · '+(game.team?'Extinguish ':'Light ')+near.id;
    }
    const prompt=$('prompt');
    if(p.hp&&drop){
        const weapon=gear[drop.id],slot=game.flipped?1-weapon.slot:weapon.slot;
        const replaced=gear[p.slots[slot]]?.name;
        const detail=weapon.role+' · '+(replaced?'Replace '+replaced:'Empty slot');
        const cached=text+detail+drop.uid;
        if(prompt.dataset.item!==cached){
            prompt.dataset.item=cached;
            prompt.innerHTML=profile(weapon.modelId)+'<span><b></b><small></small></span>';
            prompt.querySelector('b').textContent=text;
            prompt.querySelector('small').textContent=detail+(near?' · '+drop.ammo+' / '+drop.reserve:'');
        }
    }else{
        if(prompt.dataset.item){delete prompt.dataset.item;prompt.replaceChildren();}
        label('prompt',p.hp?text:'');
    }
    $('charm').hidden=p.charm===null;
    label('use',near?(drop?'E':'Hold E'):'Take');
    $('use').hidden=!near&&!drop;
    $('touch').hidden=false;
}
function tick(now){
    if(mode!=='play')return;
    let dt=Math.min(game.dm ? .5 : .12,Math.max(0,(now-last)/1000));last=now;
    const realDt=dt;
    dt*=speed;
    fx.hurt=Math.max(0,fx.hurt-dt);fx.hit=Math.max(0,fx.hit-dt);
    const key=k=>Number(keys.has(k));
    const input={x:key('right')-key('left')+pad.x,y:key('forward')-key('back')+pad.y,
        turn:key('turnRight')-key('turnLeft'),tilt:key('up')-key('down'),lift:clamp(key('rise')+key('jump')-key('lower')-key('crouch'),-1,1),
        jump:queuedJump||keys.has('jump'),crouch:keys.has('crouch'),sprint:keys.has('sprint'),
        fire:!!game.me.hp&&(shooting||keys.has('fire')),use:using||keys.has('use')};
    if(!game.me.hp){
        if(verticalTap&&!input.lift&&game.view.free){
            game.view.eye=clamp(game.view.eye+verticalTap*.14,.18,12);
            game.view.glide=0;
        }
        verticalTap=0;
        game.fly(realDt,input);
    }
    while(dt>0&&!game.result){
        const t=Math.min(dt,1/60);
        game.step(t,input);
        dt-=t;
    }
    if(realDt>0)queuedJump=false;
    processEvents();
    if(game.result)ending+=realDt;
    draw(game,fx,game.t+ending,realDt);
    hud();
    if(game.result&&ending>=.92){
        if(game.dm){
            mode='complete';
            resetControls();
            if(document.pointerLockElement)document.exitPointerLock();
            $('arena').hidden=true;
            tone(game.result.won?1180:420,.5);
            return ui.results(game);
        }
        const {won,why,done}=game.result;
        const title=(done?'Match ':'Round ')+(won?'won':'lost');
        const score=game.wins.join(' – ')+'  ·  '+game.kos+' eliminations, '+game.deaths+' deaths.';
        popup('result',title,why+'. '+score+(game.round===3?' Switch sides and guard the shrines.':''),done?'New match':'Next round');
    }else frame=requestAnimationFrame(tick);
}
// One renderer and one set of DOM handlers for the lifetime of the page.
function releaseMatch(){
    cancelAnimationFrame(frame);
    cancelAnimationFrame(buyFrame);
    clearTimeout(shopTimer);
    resetControls();
    game?.dispose?.();
    draw?.rig?.reset();
    game=null;
    speed=1;
    ending=0;
    fx.hit=fx.hurt=0;
    feed=[];
    $('feed').replaceChildren();
    $('shop').replaceChildren();
    $('pockets').replaceChildren();
    $('panel').close();
    $('arena').hidden=$('supply').hidden=true;
    $('arena').classList.remove('watching','ready');
    $('pad').hidden=false;
}
function mainMenu(focus){
    mode='lobby';
    releaseMatch();
    ui.lobby(focus);
}
function attach(match){
    game=match;
    game.effects=effects(game,draw.trace,()=>mixer);
    const p=game.me;
    draw.rig?.request(p.slots[p.slot]).then(model=>{
        if(model&&game===match)for(const id of p.slots)if(id!=null)draw.rig.request(id);
    });
}
function launch(config){
    releaseMatch();
    ui.reset(config.mode!=='classic');
    if(config.mode==='classic'){
        attach(new Match($('level').value));
        refreshHints();
        return spawn();
    }
    attach(new Deathmatch(config));
    refreshHints();
    notice=touch?'Drag to look · Hold Fire':keyName('buy')+' loadout · '+keyName('scoreboard')+' scores · '+keyName('inventory')+' inventory';
    until=4;
    hud();
    play();
}
let kitReturn;
const ui=matchUI({
    launch,touch,rematch:()=>launch(game.settings),
    enterKit(){
        kitReturn=mode;
        mode='kit';
        resetControls();
        cancelAnimationFrame(frame);
        if(document.pointerLockElement)document.exitPointerLock();
        if(game?.dm)ui.board(game,false);
        return kitReturn==='play';
    },
    exitKit(kit){
        if(kitReturn==='play'){
            if(kit){game.select(kit);ui.award('Loadout saved for next life');}
            play();
        }else mode=kitReturn;
    }
});
$('lobbyKeys').onclick=()=>manage('keys');
$('lobbySound').onclick=()=>$('sound').click();
$('scores').onclick=()=>ui.board(game);
window.addEventListener('wheel',event=>{
    if(mode==='play'&&!$('liveBoard').hidden&&document.pointerLockElement){
        $('rankings').scrollTop+=event.deltaY;
    }
});
$('closeBoard').onclick=()=>ui.board(game,false);
$('respawn').onclick=()=>game.respawn(game.me);
for(const id of ['classicMenu','backToModes','modes','settings'])$(id).onclick=()=>mainMenu(id);
try {
    draw=await renderer($('view'),$('radar'));
    $('loading').hidden=true;
    mainMenu();
} catch(error) {
    console.error(error);
    $('loading').innerHTML='<p>Sunmarket could not load.</p><button>Try again</button> <a href="/arcade.html">Arcade</a>';
    if(error.message.includes('WebGL'))$('loading').querySelector('p').textContent=error.message;
    $('loading').querySelector('button').onclick=()=>location.reload();
}
