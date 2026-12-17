import {gear,charms,sides} from './sunmarket.js';
import {defaults,levels,botLimit,standard,kd,percent} from './deathmatch.js';
import {profile} from './armory.js';
import {keyName} from './solstice-controls.js';

const $=id=>document.getElementById(id);
const label=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text;};
const buttons=[...document.querySelectorAll('#playlists button')];
const titles={ffa:'Free-for-all',team:'Team deathmatch',classic:'Classic'};
const tips={
    ffa:'Everyone is a rival. Most eliminations wins. Fewer deaths breaks a tie.',
    team:'Fight for Sun. Team eliminations count toward the limit. Friendly fire is off.',
    classic:'One life per round. Choose your gear in the buy phase.'
};
export const clock=seconds=>Number.isFinite(seconds)?
    Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0'):'∞';

// Adapted from Yuka's Regulator (MIT, solstice-licenses.md). Use simulation time
// so closing a menu or resuming a suspended tab doesn't cause a burst of updates.
class Regulator {
    constructor(updateFrequency){
        this.updateFrequency=updateFrequency;
        this._nextUpdateTime=0;
    }
    ready(elapsedTime){
        if(elapsedTime>=this._nextUpdateTime){
            this._nextUpdateTime=elapsedTime+(1/this.updateFrequency);
            return true;
        }
        return false;
    }
}

function renderScores(box,g){
    const head=['#','Player','Elims','Deaths','Assists','K/D','HS','Damage'];
    const compact=['#','Player','K','D','A','K/D','HS','Dmg'];
    const body=g.order.map(p=>{
        const s=p.stats;
        const team=g.ffa?'':sides[p.team]+' · ';
        return `<tr class="${p===g.me?'local':''}"><td>${p.rank}</td>
            <th scope="row">${p.name} <span class="${g.ffa?'':p.enemy?'moon':'sun'}">${team}${p.difficulty||'Player'}</span></th>
            <td>${s.kills}</td><td>${s.deaths}</td><td>${s.assists}</td><td>${kd(s)}</td><td>${s.headshots}</td><td>${s.damage}</td></tr>`;
    });
    const teams=g.ffa?'':`<div class="teamBar"><span class="sun">Sun &nbsp; ${g.teams[0]}</span>
        <span class="moon">Moon &nbsp; ${g.teams[1]}</span></div>`;
    box.innerHTML=teams+'<table><thead><tr>'+head.map((h,i)=>`<th scope="col" aria-label="${h}"><span>${h}</span><abbr>${compact[i]}</abbr></th>`).join('')+
        '</tr></thead><tbody>'+body.join('')+'</tbody></table>';
}

function showGuns(kit){
    $('kitPreview').innerHTML=[kit.primary,kit.secondary].map((id,i)=>
        `<span>${kit.random?'<b>?</b>':profile(id)}<em>${kit.random?['Random primary','Random sidearm'][i]:gear[id].name}</em></span>`).join('');
}
function rack(kit){
    $('randomKit').checked=kit.random;
    $('utility').value=kit.charm??'';
    const slot=(index,title,name)=>`<fieldset><legend>${title}</legend>${standard(index).map(g=>
        `<label><input type="radio" name="${name}" value="${g.id}" ${kit[name]===g.id?'checked':''}>
        <span>${profile(g.id)}<strong>${g.name}</strong><em>${g.role} · ${g.cap}</em></span></label>`).join('')}</fieldset>`;
    $('rack').innerHTML=slot(0,'Primary','primary')+slot(1,'Secondary','secondary');
    $('rack').classList.toggle('random',kit.random);
}

export function matchUI({launch,enterKit,exitKit,rematch,touch}){
    let mode='ffa',kit={...defaults.loadout},restartTimer;
    let limiter,boardRevision=-1,badgeEnd=0,death=null;
    const max=botLimit(navigator.hardwareConcurrency,touch);
    for(let i=0;i<=max;i++)$('botCount').add(new Option(i||'0 · Explore',i));
    $('botCount').value=Math.min(defaults.bots,max);
    $('utility').add(new Option('None',''));
    for(const item of charms)if(item.source==='standard')$('utility').add(new Option(item.name,item.id));
    $('mix').innerHTML=levels.map((level,i)=>`<label>${level} %
        <input type="number" min="0" max="100" required disabled value="${defaults.mix[i]}"></label>`).join('');
    const weights=[...$('mix').querySelectorAll('input')];
    const readMix=()=>weights.map(input=>input.valueAsNumber);
    function configure(){
        const bots=Number($('botCount').value);
        $('botSkill').disabled=!bots;
        const custom=bots>0&&$('botSkill').value==='Custom';
        $('mix').hidden=!custom;
        for(const input of weights)input.disabled=!custom;
        const total=readMix().reduce((a,b)=>a+b,0);
        weights[0].setCustomValidity(custom&&total!==100?'Set percentages that add up to 100. Current total '+(total||0)+'%.':'');
        for(const [id,field] of [['minutes','customMinutes'],['limit','customLimit']]){
            $(field).parentElement.hidden=$(field).disabled=$(id).value!=='custom';
        }
        $('rosterCount').textContent=!bots?'Solo exploration':mode==='team'?
            Math.ceil((bots+1)/2)+' vs '+Math.floor((bots+1)/2):bots+1+' players';
        $('modeTip').textContent=mode!=='classic'&&!bots?'Explore Sunmarket alone. Pause to return to match setup.':tips[mode];
    }
    function select(next){
        mode=next;
        for(const btn of buttons)btn.setAttribute('aria-pressed',String(btn.dataset.mode===mode));
        const classic=mode==='classic';
        $('dmControls').hidden=$('lobbyKit').hidden=classic;
        $('classicIntro').hidden=!classic;
        $('deploy').querySelector('span').textContent=classic?'Enter buy phase':'Start match';
        $('setup').noValidate=classic;
        configure();
    }
    for(const btn of buttons)btn.onclick=()=>select(btn.dataset.mode);
    $('setup').oninput=configure;
    $('setup').onsubmit=e=>{
        e.preventDefault();
        const value=(id,custom)=>Number($(id).value==='custom'?$(custom).value:$(id).value);
        launch({mode,bots:Number($('botCount').value),minutes:value('minutes','customMinutes'),
            limit:value('limit','customLimit'),difficulty:$('botSkill').disabled?'Mixed':$('botSkill').value,mix:readMix(),
            autoRespawn:$('autoRespawn').checked,autoRestart:$('autoRestart').checked,loadout:kit});
    };
    function openKit(){
        const playing=enterKit();
        $('armoryTitle').textContent=playing?'Next respawn':'Choose loadout';
        $('saveKit').textContent=playing?'Save for next life':'Equip loadout';
        rack(kit);
        $('armory').showModal();
        $('armory').scrollTop=0;
    }
    for(const id of ['editKit','kitPreview','nextKit','choose'])$(id).onclick=openKit;
    $('randomKit').onchange=()=>$('rack').classList.toggle('random',$('randomKit').checked);
    $('rack').onchange=()=>{$('randomKit').checked=false;$('rack').classList.remove('random');};
    function closeKit(save){
        if(save){
            const selected=slot=>Number(document.querySelector('#rack input[name="'+slot+'"]:checked').value);
            kit={primary:selected('primary'),secondary:selected('secondary'),random:$('randomKit').checked,
                charm:$('utility').value===''?null:Number($('utility').value)};
            showGuns(kit);
        }
        $('armory').close();
        exitKit(save?kit:null);
    }
    $('cancelKit').onclick=()=>closeKit(false);
    $('armory').oncancel=e=>{e.preventDefault();closeKit(false);};
    $('saveKit').onclick=()=>closeKit(true);
    showGuns(kit);
    select('ffa');

    function board(g,open=$('liveBoard').hidden){
        $('liveBoard').hidden=!open;
        $('scores').setAttribute('aria-expanded',String(open));
        if(open){
            $('boardTitle').textContent=titles[g.settings.mode];
            $('closeBoard').textContent=touch?'Close':'Close · '+keyName('scoreboard');
            renderScores($('rankings'),g);
            boardRevision=g.revision;
        }
    }
    function award(text){
        const box=$('badges');
        if(badgeEnd<=performance.now())box.replaceChildren();
        const badge=document.createElement('span');
        badge.textContent=text;
        box.append(badge);
        if(box.children.length>4)box.firstChild.remove();
        badgeEnd=performance.now()+1750;
    }
    function hud(g,mobile){
        const p=g.me,s=p.stats,leader=g.order[0];
        label('ours',g.ffa?'#'+p.rank:'Sun '+g.teams[0]);
        const leaderText=(g.order[1]?.rank===1?'Tied':leader.name)+' '+leader.stats.kills;
        label('theirs',g.ffa?leaderText:'Moon '+g.teams[1]);
        label('mission',`${s.kills} K   ·   ${s.deaths} D   ·   ${s.streak} streak`);
        const goal=g.settings.limit?'First to '+g.settings.limit:'';
        label('combatLine',g.ffa?goal:`#${p.rank} · Lead ${leaderText}${goal?' · '+goal:''}`);
        label('scores',mobile?'Scores':keyName('scoreboard')+' · Scores');
        label('safe',g.protected(p)?'Protected · '+Math.ceil(p.safeUntil-g.t)+'s':'');
        if(badgeEnd&&performance.now()>=badgeEnd){$('badges').replaceChildren();badgeEnd=0;}
        if(!p.hp&&p.recap){
            if(death!==p.recap){
                death=p.recap;
                label('killer',death.killer+'  /  '+death.weapon);
                label('trade',`${death.received} taken  ·  ${death.dealt} dealt  ·  ${death.health} HP left`);
                $('deathCard').hidden=false;
            }
            const left=Math.max(0,p.readyAt-g.t);
            const ready=left<=1e-8;
            $('respawn').disabled=!ready;
            $('deathCard').classList.toggle('waiting',ready&&g.t>p.readyAt+2);
            label('respawn',(ready?(mobile?'':keyName('use')+' · ')+'Respawn':
                (g.settings.autoRespawn?'Respawn in ':'Ready in ')+left.toFixed(1)+'s'));
            label('nextKit',(mobile?'':keyName('buy')+' · ')+'Loadout');
        }else if(death){
            death=null;
            $('deathCard').hidden=true;
        }
        if(!$('liveBoard').hidden&&boardRevision!==g.revision&&limiter.ready(g.t)){
            renderScores($('rankings'),g);
            boardRevision=g.revision;
        }
    }
    function cancelRestart(){
        clearInterval(restartTimer);
        $('restart').hidden=true;
    }
    function reset(dm=false){
        cancelRestart();
        limiter=new Regulator(5);
        death=null;
        badgeEnd=0;
        $('badges').replaceChildren();
        $('deathCard').hidden=$('liveBoard').hidden=$('lobby').hidden=$('results').hidden=true;
        $('dmHud').hidden=!dm;
        $('arena').classList.toggle('deathmatch',dm);
    }
    function lobby(focus){
        reset();
        $('lobby').hidden=false;
        $('lobby').scrollTop=0;
        if(focus==='settings')$('minutes').focus();
        if(focus==='modes')buttons.find(b=>b.dataset.mode===mode).focus();
    }
    function results(g){
        reset();
        const {why,winner,draw,elapsed}=g.result,s=g.me.stats;
        $('endReason').textContent=`${titles[mode]}  /  ${why}  /  ${clock(elapsed)}`;
        $('winner').textContent=draw?'Draw':winner==='You'?'Victory':winner+' wins';
        const stats=[['Placement','#'+g.me.rank],['Elims',s.kills],['Deaths',s.deaths],['Assists',s.assists],
            ['K/D',kd(s)],['Accuracy',percent(s.hits,s.shots)],['Headshots',percent(s.headshots,s.kills)],
            ['Damage',s.damage],['Best streak',s.longest]];
        $('recap').innerHTML=stats.map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join('');
        renderScores($('finalBoard'),g);
        $('results').hidden=false;
        $('results').scrollTop=0;
        $('again').focus({preventScroll:true});
        if(g.settings.autoRestart){
            let left=10;
            $('restart').hidden=false;
            const show=()=>label('restart','Restarting in '+left+'s · Cancel');
            show();
            restartTimer=setInterval(()=>{
                if(document.hidden)return;
                left--;
                if(left===0){cancelRestart();rematch();}
                else show();
            },1000);
        }
    }
    $('restart').onclick=cancelRestart;
    $('again').onclick=rematch;
    return {lobby,reset,results,hud,award,board,openKit};
}
