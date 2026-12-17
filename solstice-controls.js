const actions={
    forward:['Move forward','KeyW'],back:['Move back','KeyS'],left:['Move left','KeyA'],right:['Move right','KeyD'],
    turnLeft:['Look left','ArrowLeft'],turnRight:['Look right','ArrowRight'],up:['Look up','ArrowUp'],down:['Look down','ArrowDown'],
    primary:['Primary','Digit1'],secondary:['Secondary','Digit2'],blade:['Blade','Digit3'],cycle:['Cycle gear','KeyQ'],
    jump:['Jump / fly up','Space'],crouch:['Crouch / fly down','AltLeft'],sprint:['Sprint / fly faster','ShiftLeft'],
    fire:['Fire','Enter'],focus:['Focus','KeyZ'],reload:['Refill','KeyR'],cast:['Use item','KeyF'],use:['Pick up / shrine / respawn','KeyE'],
    inspect:['Inspect weapon','KeyI'],buy:['Buy / loadout','KeyB'],scoreboard:['Scoreboard','KeyG'],inventory:['Inventory','Tab'],pause:['Pause','Escape'],
    watch:['Free / follow','KeyV'],next:['Next player','KeyN'],fast:['Spectator speed','KeyT']
};
const storageKey='solstice.controls.v2';
const defaults=()=>Object.fromEntries(Object.entries(actions).map(([a,row])=>[a,row[1]]));
let bindings=defaults(), pending=null;
const allowed=/^(Key[A-Z]|Digit[0-9]|Arrow(Left|Right|Up|Down)|Space|Escape|AltLeft|Shift(Left|Right)|Enter|Tab|Backquote|Bracket(Left|Right)|Backslash|Slash|Period|Comma|Semicolon|Quote|Minus|Equal|Numpad[0-9])$/;
try{
    const saved=JSON.parse(sessionStorage.getItem(storageKey));
    if(saved&&!saved.scoreboard){
        saved.scoreboard=[...'GHJLKUIOPXCVBNM'].map(c=>'Key'+c).find(k=>!Object.values(saved).includes(k));
    }
    if(saved&&!saved.inspect){
        saved.inspect=[...'IJKLMNOPQRSTUVWXYZABCDEFGH','1','2'].map(c=>'Key'+c).find(k=>!Object.values(saved).includes(k))||
            ['BracketLeft','BracketRight','Backquote','Comma'].find(k=>!Object.values(saved).includes(k));
    }
    if(saved&&Object.keys(actions).every(k=>typeof saved[k]==='string'&&allowed.test(saved[k]))){
        const candidate=Object.fromEntries(Object.keys(actions).map(k=>[k,saved[k]]));
        if(new Set(Object.values(candidate)).size===Object.keys(actions).length)bindings=candidate;
    }
}catch{ /* The current page still works when session storage is disabled. */ }
const names={AltLeft:'L Alt',Escape:'Esc',ArrowUp:'↑',ArrowRight:'→',ArrowDown:'↓',ArrowLeft:'←',ShiftLeft:'L Shift',ShiftRight:'R Shift',Backquote:'`',Backslash:'\\',BracketLeft:'[',BracketRight:']',Slash:'/',Period:'.',Comma:',',Semicolon:';',Quote:"'",Minus:'-',Equal:'='};
export const keyName=a=>names[bindings[a]]||bindings[a].replace(/^(Key|Digit)/,'');
export const actionFor=code=>Object.keys(actions).find(a=>bindings[a]===code);
export function keyEditor(box,message,changed){
    function render(){
        box.replaceChildren();
        for(const [id,[text]] of Object.entries(actions)){
            const b=document.createElement('button');
            b.dataset.action=id;
            b.innerHTML=`<span>${text}</span><kbd>${pending===id?'Press key':keyName(id)}</kbd>`;
            b.setAttribute('aria-pressed',String(pending===id));
            b.onclick=()=>{
                pending=id;
                message.textContent='Press a key for '+text.toLowerCase()+'. Esc cancels.';
                render();
                box.querySelector('[data-action="'+id+'"]').focus({preventScroll:true});
            };
            box.append(b);
        }
    }
    function save(text){
        pending=null;
        try{sessionStorage.setItem(storageKey,JSON.stringify(bindings));message.textContent=text;}
        catch{message.textContent='Storage is unavailable. Changes last until you reload.';}
        render();
        changed();
    }
    return {
        open(){
            pending=null;
            message.textContent='Select an action, then press a key. Saved in this tab only.';
            render();
        },
        reset(){bindings=defaults();save('Default keys restored.');},
        capture(e){
            if(!pending)return false;
            e.preventDefault();
            if(e.repeat)return true;
            if(e.code==='Escape'){this.open();return true;}
            if(e.ctrlKey||e.metaKey||(e.altKey&&e.code!=='AltLeft')||!allowed.test(e.code)){
                message.textContent='Choose a letter, number, arrow, Shift, Space, left Alt or punctuation.';
                return true;
            }
            const other=actionFor(e.code);
            if(other&&other!==pending){
                message.textContent=keyName(other)+' is assigned to '+actions[other][0]+'. Choose another key.';
                return true;
            }
            bindings[pending]=e.code;
            save(actions[pending][0]+' is now '+keyName(pending)+'.');
            return true;
        }
    };
}
