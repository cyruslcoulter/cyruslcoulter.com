// Shared pixel artwork for the cabinet covers and playfields.
export function box(c,x,y,w,h,color) {
    c.fillStyle = color;
    c.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));
}

export function disc(c,x,y,r,color) {
    for (let i=-r; i<=r; i++) {
        const half = Math.round(Math.sqrt(r*r-i*i));
        box(c,x-half,y+i,half*2+1,1,color);
    }
}

export function star(c,x,y,r,color='#ffefad') {
    box(c,x-r,y,r*2+1,1,color);
    box(c,x,y-r,1,r*2+1,color);
    if (r>2) box(c,x-1,y-1,3,3,color);
}

export function gradient(c,w,h,top,bottom) {
    const g = c.createLinearGradient(0,0,0,h);
    g.addColorStop(0,top);
    g.addColorStop(1,bottom);
    box(c,0,0,w,h,g);
}

const sprites = {
    apple: ['..g..lgg.','...glg...','.rrr.rrr.','rwwrrrrrr','rwrrrrrrr','rrrrrrrrd','rrrrrrrdd','.rrrdrdd.','..dd.dd..'],
    ship: ['......w......','.....wcw.....','.....wcw.....','....wcbcw....','..r.wwwww.r..','..rwwrrrwwr..','.rwccwwwccwr.','rwbbwwwwwbbwr','bb..o...o..bb','....y...y....','....r...r....'],
    enemy: ['..p.....p..','...ppppp...','.pvvvvvvvp.','pvwwvvvwwvp','pvkkvvvkkvp','.vvvvvvvvv.','..pvv.vvp..','.p..p.p..p.'],
    bird: ['...kkkkkk...','..kyyyywwk..','.kyyyywwwkk.','kwwyoywwkwk.','kwwwooywwkk.','.kwwyyrrrrrr','..kooyyooor.','...kkkkkkk..'],
    car: ['..rrrrr..','.rwwwwwr.','.rorrror.','krccbccrk','krbbbbbrk','.rorrorr.','.rorrorr.','krbbbbbrk','krccbccrk','.rrrrrrr.','.wyrrryw.','.kkkkkkk.'],
    cart: ['..yy...y..','.yoooyyyo.','oooooooooo','wwwwwwwwww','.bccccccb.','.bbcwwcbb.','..bbccbb..','..kkkkkk..','..wk..kw..'],
    gem: ['..cccccc..','.cwccwccc.','cwwcccccbb','bbbbbbbbbb','.bccvvccb.','..bccvvb..','...bccb...','....bb....'],
    heart: ['.rrr..rrr.','rwwwrrrrrr','rwrrrrrrrr','rrrrrrrrrd','.rrrrrrrd.','..rrrrrd..','...rrrd...','....rd....'],
    cherry: ['.....ggg.','....glgll','...g..g..','..g....g.','.rrr..rrr','rrwrrrwwr','rrrrdrrrr','.rdd..rdd'],
    ghost: ['...ppp...','.ppppppp.','ppppppppp','pwwpppwwp','pwkpppwkp','ppppppppp','ppppppppp','p.p.p.p.p'],
};
const palette = { k:'#171329',w:'#fffbe9',y:'#ffdf56',o:'#ff962e',r:'#ff4663',d:'#bc2349',
    g:'#34bf68',l:'#bff95b',b:'#4163bc',c:'#5ce6fc',p:'#ff91e5',v:'#9a54eb' };

export function sprite(c,name,x,y,size=1,colors={}) {
    const rows = sprites[name];
    const left = x - rows[0].length * size / 2;
    const top = y - rows.length * size / 2;
    rows.forEach((row,j) => {
        for (let i=0; i<row.length; i++) {
            const key = row[i];
            if (key!=='.') box(c,left+i*size,top+j*size,size,size,colors[key] || palette[key]);
        }
    });
}

function stars(c,w,h,count) {
    for (let i=1; i<=count; i++) {
        const x = (i*73 + i*i*7) % w;
        const y = (i*43 + i*i*31) % h;
        star(c,x,y,i%9===0?2:0,i%2?'#ffefc5':'#eccfff99');
    }
}

export function landscape(c,w,h,sky) {
    gradient(c,w,h,sky[0],sky[1]);
    stars(c,w,h,42);
    for (let layer=0; layer<3; layer++) {
        for (let x=0; x<w; x+=2) {
            const ridge = Math.sin(x/14+layer*3)*.13 + Math.sin(x/5+layer)*.04 + Math.sin(x/31)*.09;
            const y = h*(.6+layer*.16+ridge);
            box(c,x,y,2,h,sky[layer+2]);
        }
    }
}

export function banner(c) {
    gradient(c,540,76,'#171832','#834797');
    stars(c,540,61,155);
    for (let y=0; y<61; y++) {
        const half = Math.round(Math.sqrt(43**2-(y-43)**2));
        if (y>29 && y%6<2) continue;
        box(c,130-half,y+8,2*half,1,y<16?'#ffdd85':y<31?'#ff9c70':'#ee6197');
    }
    for (let k=0; k<3; k++) {
        for (let x=0; x<540; x+=2) {
            const y = 27+13*k + Math.abs(Math.sin(x/35+k))*21+Math.sin(x/4)*2+Math.min(x,540-x,160)*.09;
            box(c,x,y,2,76,['#663780','#402760','#211b3f'][k]);
        }
    }
    const letters = {
        A:[14,17,17,31,17,17,17],R:[30,17,17,30,20,18,17],C:[15,16,16,16,16,16,15],
        D:[30,17,17,17,17,17,30],E:[31,16,16,30,16,16,31],
    };
    for (const [dy,ink] of [[6,'#211632'],[4,'#8647bc'],[2,'#fe98de'],[0,'#fff9df']]) {
        [...'ARCADE'].forEach((letter,n)=>letters[letter].forEach((row,y)=>{
            for (let i=0;i<5;i++) if (row & (16>>i)) box(c,182+n*30+i*5,17+y*5+dy,5,5,ink);
        }));
    }
    star(c,165,32,5);
    star(c,374,43,5);
    sprite(c,'ship',421,35,2);
    box(c,412,53,2,9,'#ffba56');
    box(c,428,53,2,6,'#ffba56');
}

export function brick(c,x,y,w,h,color) {
    box(c,x,y,w,h,color);
    box(c,x,y,w,2,'#ffffff70');
    box(c,x,y+h-3,w,3,'#100d354a');
}
export const blocks = ['#fa507c','#ff9145','#ffdb60','#45dfab','#38b5f9','#9671fb'];
export const forest = ['#0b3640','#27b68e','#138174','#126053','#12373e'];
export const hills = ['#326bcc','#98edff','#6bb8d0','#437ba8','#20487b'];
export const canyon = ['#6b2960','#ffb053','#bf4749','#73284a','#321735'];

export function bubble(c,x,y,r,color) {
    c.beginPath();
    c.arc(x,y,r,0,Math.PI*2);
    c.fillStyle = color;
    c.fill();
    c.strokeStyle = '#ffffff77';
    c.lineWidth = 1.5;
    c.stroke();
    disc(c,x-r*.34,y-r*.38,Math.floor(r*.21),'#ffffffd9');
    disc(c,x+r*.5,y+r*.48,1,'#fff7');
}

export function cover(c,id) {
    const w=160, h=66;
    gradient(c,w,h,'#1d173e','#4b3074');
    stars(c,w,h,45);
    switch (id) {
        case 'snake':
            landscape(c,w,h,forest);
            for (let i=0;i<7;i++) {
                const x=23+i*10, y=35+Math.sin(i*.9)*12;
                disc(c,x,y,8,'#164534');
                disc(c,x,y,7,'#8add4d');
                box(c,x-3,y-5,5,2,'#dafb80');
            }
            box(c,95,30,13,2,'#ff6b7f');
            box(c,105,28,4,2,'#ff6b7f');
            box(c,105,32,4,2,'#ff6b7f');
            box(c,75,17,23,23,'#b2ec59');
            box(c,79,20,6,7,'#19393f');
            box(c,91,20,5,7,'#19393f');
            sprite(c,'apple',126,31,3);
            break;
        case 'bricks':
            for (let row=0;row<4;row++) for (let col=0;col<8;col++) {
                if (row>=2 && col>=3 && col<=row+2) continue;
                brick(c,col*21-3,row*10+3,19,8,blocks[row]);
            }
            for(let i=1;i<6;i++) disc(c,85-i*4,31+i*4,1,'#fff9');
            disc(c,85,31,5,'white');
            brick(c,46,55,50,7,'#5ef3e4');
            break;
        case 'stars':
            disc(c,138,3,25,'#894dea');
            box(c,119,15,39,4,'#ad72fc');
            sprite(c,'ship',80,42,3);
            sprite(c,'enemy',37,18,2);
            sprite(c,'enemy',120,25,2);
            box(c,79,7,2,13,'#ffed92');
            break;
        case 'sky':
            landscape(c,w,h,hills);
            for(const [x,y] of [[9,43],[105,15],[50,10]]) {
                box(c,x,y,29,5,'#fff8');
                box(c,x+7,y-5,14,5,'#fff8');
            }
            for(const x of [21,120]) {
                const y=x===21?28:47;
                brick(c,x,y,19,44,'#587298');
                brick(c,x-3,y,25,7,'#a2ed6a');
            }
            sprite(c,'bird',77,32,3);
            break;
        case 'road':
            landscape(c,w,h,canyon);
            disc(c,80,21,14,'#ffe682');
            for (let i=0;i<40;i++) {
                const half=13+i*1.5;
                box(c,80-half-4,27+i,2*half+8,1,i%8<4?'#fe5361':'white');
                box(c,80-half,27+i,2*half,1,'#302944');
                if(i%12<7) for(const d of [-1,1]) box(c,80+d*half*.47,27+i,2,1,'#ffc577');
            }
            sprite(c,'car',80,46,3);
            break;
        case 'rally':
            gradient(c,w,h,'#153570','#19669b');
            for(let i=0;i<66;i+=8) box(c,79,i,2,4,'#fff6');
            brick(c,20,10,7,30,'#59ffdc');
            brick(c,134,27,7,30,'#ff7099');
            for(let i=1;i<9;i++) disc(c,98-i*6,27+i*2,2,'#fff5');
            disc(c,98,27,6,'white');
            break;
        case 'cart':
            landscape(c,w,h,canyon);
            for(let x=0;x<160;x+=14) box(c,x,53,6,14,'#47203c');
            brick(c,0,51,160,5,'#ffbd65');
            sprite(c,'cart',65,37,3);
            sprite(c,'gem',105,19,2);
            sprite(c,'gem',134,30,1);
            break;
        case 'bubbles':
            gradient(c,w,h,'#202463','#147893');
            stars(c,w,h,28);
            for (const [x,y,r,i] of [[11,47,9,1],[35,22,16,4],[55,55,10,3],[77,33,23,0],[110,11,9,2],[128,42,17,5],[154,16,7,3]]) bubble(c,x,y,r,blocks[i]);
            break;
        case 'pairs':
            for (const [i,name] of ['heart','ghost','heart'].entries()) {
                c.save();
                c.translate(80+(i-1)*34,i===1?29:38);
                c.rotate((i-1)*.24);
                brick(c,-16,-21,32,43,'#fff1cf');
                sprite(c,name,0,0,2);
                c.restore();
            }
    }
}
