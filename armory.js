// Original gilded profiles for the Sunmarket inventory, all facing left.
const icons=[
    'M24 12l7-5 1 5h37l8-5-2 8 5 5-8 2 6 17-12 1-7-17H48l-3-3H24z M51 23q0 9 12 4l2 3q-18 6-17-7Z',
    'M17 17l8-7 4 2 29-2 4-5 7 5 14 2-8 7 5 15-11 4-6-16-7 1-4 9-9-1 3-9H24z M29 23l8 1 4 6-9-2Z',
    'M9 13h7l2-4 4 4h29l8-6 15 5 9-4-5 9q-6 2-3 7l8 12-9 4-11-11-2-7H49l-4-3H9z M50 22a8 8 0 1 0 16-2l-3 1a5 5 0 0 1-10 1Z',
    'M7 14h13l3-7h7l2 4h39l4 5h18l-3 13-15-7H65l-4 14H51l4-14H39l-3 16-9-1 4-15-12-2v-2H7Z',
    'M2 15h2v-4h7v4h10l6-4h23l5-6h12l-2 6 33 4-2 14-22-7H64l-5 13-8-1 3-12h-9l-1 16-11-4 3-13H19v-2H11v2H4v-2H2z',
    'M7 9l18 5h9l10-7h20l4 7h24l4 12-30-4-8 14-8-1 4-13h-8l-11 17-10-5 12-13-27 2-6-6Z M45 12h16l-2-3H48Z',
    'M13 7l18 8h37l8-5 5 7 12 16-14 3-13-12H29l-16 6 4-12Z M36 26h18l-6 5h-9Z',
    'M3 11h10l4 4h43l4-5 5 4h13l15-5v22l-18-9H63l-4 14H48l5-14H39l-3 6H16l-4-6-9 2Z',
    'M4 8l14 5h29l6-5h15l4 6h23l3 15-22-6h-7l-5 13h-9l3-14H45a11 11 0 1 1-21 0H12l-8 4Z M29 25a6 6 0 1 0 12 0a6 6 0 1 0-12 0Z',
    'M1 15h10v2h25l16-4h18l8 4 21-3-2 14-20-6-9 1-6 11-8-1 3-11-22-1v-2H1Z M45 6l9 2h10l7-2v7H45Z',
    'M0 14h14v2h18l13-4h10l-1-4-9 2V3l8 2h15l7-2v8l-10-2v4h11l5 3 17-3v15l-19-6H65l-6 14h-9l5-14H38l-9 13 3-14h-9v-2H0Z',
    'M1 11l8 4h26l4-4h16V8l-14 3V2l13 2h18l7-2v9l-12-3v4h12l2 4 18-3-2 17-22-8H65l-7 15-11-2 5-12H31l-7 5 2-8H8l-7 3Z',
    'M5 10h17l5 4h11l6-9h23l6 8 22 2-1 16-15-8H66l-5 13-9-2 3-11H44v15H25l4-16H9Z M48 12h18l-3-4H50Z',
    'M2 9h13v4h21l7-6h24l9 8 19-5v21l-19-7H65l-5 13-9-2 4-11H42a12 12 0 1 1-22 0H2Z M5 14v3h15v-3Z',
    'M2 9l18 3 6-4h12l6-5h20l7 8h13l12 9-5 11-20-7H60l-6 14-10-3 2-11H34l-3 15H18l3-15L2 29Z M8 15h19v3H8Z M48 8h12V6H48Z',
    'M2 30Q19 14 58 14l4-10 6 3-2 10 25 3 4-4 4 6-5 7-30-6-4 12-5-2 1-10Q23 21 2 30Z',
    'M24 26q-2-10 12-9Q44 0 57 13Q74 6 72 21Q88 34 66 33H31Z M37 23h22v3H37Z',
    'M50 2l6 13 22 6-22 5-6 14-6-14-22-5 22-6Z M50 14l-7 7 7 7 7-7Z',
    'M42 4h16l-3 10q22 17 0 25H45q-22-8 0-25Z M47 21h6v4h5v5h-5v4h-6v-4h-5v-5h5Z',
    'M50 2l18 6-2 15q-4 11-16 17-12-6-16-17L32 8Z M50 8v25q10-6 11-13l1-8Z'
];
export function profile(id){
    return `<svg aria-hidden="true" viewBox="0 0 100 42" fill="currentColor" fill-rule="evenodd"><path d="${icons[id]}"/></svg>`;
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
