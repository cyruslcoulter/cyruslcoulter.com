const quality=['Low','Medium','High','Ultra'];
const options=[
    ['model','Weapon model quality',quality,2],
    ['texture','Texture quality',quality,2],
    ['particles','Particle quality',quality,2],
    ['decals','Impact marks',['Off','Low','Medium','High'],2],
    ['shells','Shell physics',['Off','Low','High'],2],
    ['lighting','Muzzle lighting',null,1],
    ['tracers','Bullet tracers',null,1],
    ['reduced','Reduced flashes',null,1],
    ['sway','Weapon motion',100,65],
    ['shake','Camera shake',100,25],
    ['intensity','Flash intensity',100,55],
    ['fov','Weapon field of view',85,60,48]
];
const key='solstice.armory.v1';
export const preferences={};
let saved={};
try{saved=JSON.parse(localStorage.getItem(key))||{};}catch{}
for(const [k,,type,initial,min=0] of options){
    const n=saved[k],max=Array.isArray(type)?type.length-1:type??1;
    preferences[k]=Number.isInteger(n)&&n>=min&&n<=max?n:initial;
}
export function settings(dialog){
    const box=dialog.querySelector('section');
    function render(){
        box.replaceChildren();
        for(const [k,title,type,,min=0] of options){
            const label=document.createElement('label');
            label.textContent=title;
            const el=document.createElement(Array.isArray(type)?'select':'input');
            el.id='pref-'+k;
            if(Array.isArray(type)){
                type.forEach((text,i)=>el.add(new Option(text,i)));
                el.value=preferences[k];
            }else if(type){
                el.type='range';el.min=min;el.max=type;el.value=preferences[k];
            }else{el.type='checkbox';el.checked=!!preferences[k];}
            const read=document.createElement('output');
            const update=()=>{
                preferences[k]=type?+el.value:+el.checked;
                if(typeof type==='number')read.textContent=el.value+(k==='fov'?'°':'%');
            };
            update();
            el.oninput=update;
            label.append(el);
            if(typeof type==='number')label.append(read);
            box.append(label);
        }
    }
    render();
    document.getElementById('defaultsFX').onclick=()=>{
        for(const [k,,,v] of options)preferences[k]=v;
        render();
    };
    dialog.addEventListener('close',()=>{try{localStorage.setItem(key,JSON.stringify(preferences));}catch{}});
    for(const id of ['visuals','pausedVisuals'])document.getElementById(id).onclick=()=>dialog.showModal();
}
