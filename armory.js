// Original gilded profiles for the Sunmarket inventory, all facing left.
const icons=[
    'M20 9h7V6h4v3h34V6h6v4h5v9h-6l6 18-13 2-6-13H45l-3-6H20Z M46 20l2 4h9l-2-4Z',
    'M15 11h7V8h46V5h6v4h7v9h-9l6 19H64l-7-11H45l-3-6h-9v8h-8v-9H15Z M46 19l2 4h8l-2-4Z',
    'M8 8h9V5h4v3h48V5h7v4h6v11H71l10 16-15 4-8-12H46l-5-6H13Zm38 13 3 4h9l-3-4Z',
    'M9 16h10v-6h18V5h14v5h17v5h15l6 4v9h-5l-2-7H64l-4 15H49l4-13h-8l-5 15-11-2 4-13H20v-3H9Zm31-8v2h8V8Z',
    'M1 15h9v1h13V9h3l2 4h18l5-4h15v4l32 2v14l-20-7H63l-5 13-9-2 5-12H43q0 9-8 17l-10-5q7-6 8-12H21v-2H1Z',
    'M2 14h16l8-3h15l5-7h20l4 8 26 2v13l-22-4H63l-5 14-10-2 5-14h-9l-5 15-11-3 6-13H18v-2H2Zm44-3h19l-2-4H49Z',
    'M3 11h5V8h3v3h58v4l28 10-3 10-26-13H53l-4 4H35l-2-4H13l-3-3H3Z M39 21l1 3h7l2-3Z',
    'M2 12h47l4-4h15l4 6 25 4v13l-22-8H62l-5 13H46l6-14H37v4H13v-5H2Z',
    'M4 10h20v3h23l6-5h15l4 6h23l3 15-22-6h-7l-5 13h-9l3-14H45a11 11 0 1 1-21 0H12v-4H4Z M29 26a6 6 0 1 0 12 0a6 6 0 1 0-12 0Z',
    'M1 15h10v2h25l16-4h18l8 4 21-3-2 14-20-6-9 1-6 11-8-1 3-11-22-1v-2H1Z M45 6l9 2h10l7-2v7H45Z',
    'M0 14h14v2h18l13-4h10l-1-4-9 2V3l8 2h15l7-2v8l-10-2v4h11l5 3 17-3v15l-19-6H65l-6 14h-9l5-14H38l-9 13 3-14h-9v-2H0Z',
    'M1 11l8 4h26l4-4h16V8l-14 3V2l13 2h18l7-2v9l-12-3v4h12l2 4 18-3-2 17-22-8H65l-7 15-11-2 5-12H31l-7 5 2-8H8l-7 3Z',
    'M5 10h17l5 4h11l6-9h23l6 8 22 2-1 16-15-8H66l-5 13-9-2 3-11H44v15H25l4-16H9Z M48 12h18l-3-4H50Z',
    'M2 9h13v4h21l7-6h24l9 8 19-5v21l-19-7H65l-5 13-9-2 4-11H42a12 12 0 1 1-22 0H2Z M5 14v3h15v-3Z',
    'M2 9l18 3 6-4h12l6-5h20l7 8h13l12 9-5 11-20-7H60l-6 14-10-3 2-11H34l-3 15H18l3-15L2 29Z M8 15h19v3H8Z M48 8h12V6H48Z',
    'M2 10l57 4 1-6h6v8h29v10H66v7h-6v-7H25Z M16 15l38 3v3H29Z',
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
