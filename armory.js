// The 16 weapon previews are baked from the equipped models.
const icons=[
    'M24 26q-2-10 12-9Q44 0 57 13Q74 6 72 21Q88 34 66 33H31Z M37 23h22v3H37Z',
    'M50 2l6 13 22 6-22 5-6 14-6-14-22-5 22-6Z M50 14l-7 7 7 7 7-7Z',
    'M42 4h16l-3 10q22 17 0 25H45q-22-8 0-25Z M47 21h6v4h5v5h-5v4h-6v-4h-5v-5h5Z',
    'M50 2l18 6-2 15q-4 11-16 17-12-6-16-17L32 8Z M50 8v25q10-6 11-13l1-8Z'
];
export function profile(id){
    if(id>=0&&id<16)return `<svg aria-hidden="true" viewBox="${id%4*360} ${(id>>2)*150} 360 150" style="overflow:hidden"><image href="/armory.webp" width="1440" height="600"/></svg>`;
    return `<svg aria-hidden="true" viewBox="0 0 100 42" fill="currentColor" fill-rule="evenodd"><path d="${icons[id-16]}"/></svg>`;
}

export function wheel(root,names,choose){
    root.replaceChildren();
    names.forEach((name,i)=>{
        const a=i*Math.PI/3;
        const p=(t,r)=>[50+Math.sin(t)*r,50-Math.cos(t)*r];
        const edge=.505;
        const arc=`M${p(a-edge,49)} A49 49 0 0 1 ${p(a+edge,49)} L${p(a+edge,20)} A20 20 0 0 0 ${p(a-edge,20)}Z`;
        const b=document.createElement('button');
        const [x,y]=p(a,34);
        b.style.setProperty('--x',x+'%');
        b.style.setProperty('--y',y+'%');
        b.innerHTML=`<svg viewBox="0 0 100 100" class="sector" aria-hidden="true"><path d="${arc}"/></svg><span>${profile([2,4,7,10,12,19][i])}${name}</span>`;
        b.onclick=()=>choose(i);
        root.append(b);
    });
}
