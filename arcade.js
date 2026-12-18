import { banner, cover, box, disc, sprite, star, brick, bubble, gradient, landscape, blocks, hills, canyon } from './arcade-art.js';

const byId = id => document.getElementById(id);
const board = byId('board');
const c = board.getContext('2d');
const controls = byId('controls');
const arrows = { left:'←', up:'↑', down:'↓', right:'→' };
const games = [
    ['snake','Snake','#baf576',snake,'Eat apples and grow. Avoid the walls and your tail.','Use the arrows or swipe to turn.',arrows],
    ['bricks','Brick Burst','#ffbd65',bricks,'Clear every brick before you run out of balls.','Move with ← → or slide across the court.',{left:'←',right:'→'}],
    ['stars','Star Patrol','#d9a9ff',patrol,'Clear five waves. Avoid falling sparks and incoming ships.','Move with ← → or slide. Your ship fires automatically.',{left:'←',right:'→'}],
    ['sky','Sky Hop','#8de7ff',sky,'Fly through gaps between the cliffs. Stay above the ground.','Tap the sky or press Space to flap.',{action:'Flap'}],
    ['road','Road Rush','#ff9384',road,'Steer through traffic. Each car you pass earns a point.','Use ← → or tap a lane to change lanes.',{left:'←',right:'→'}],
    ['rally','Paddle Rally','#68f7da',rally,'Defend the left side. First to seven points wins.','Use ↑ ↓ or slide vertically to move your paddle.',{up:'↑',down:'↓'}],
    ['cart','Mine Cart','#ffce70',cart,'Jump the rocks and collect gems along the track.','Tap the track or press Space to jump.',{action:'Jump'}],
    ['bubbles','Bubble Pop','#ff97d2',bubbles,'Pop as many bubbles as you can in 30 seconds. Smaller bubbles are worth more.','Tap or click bubbles. You can also aim with the arrow keys and press Space.',{}],
    ['pairs','Memory Match','#e8baff',pairs,'Find all eight matching pairs. Fewer misses earn a higher score.','Choose cards by touch, click or the arrow keys and Space.',{}],
].map(([id,name,color,create,goal,help,buttons])=>({id,name,color,create,goal,help,buttons}));

let game, session, phase, score, best, lastFrame, frame, elapsed, message;
let audio;
let sound = false;
const held = new Set();
const fingers = new Map();
let gesture;
const clamp = (x,a,b) => Math.max(a,Math.min(x,b));
const random = (min,max) => min+Math.random()*(max-min);
const pick = list => list[Math.floor(Math.random()*list.length)];
const horizontal = () => Number(held.has('right'))-Number(held.has('left'));
const vertical = () => Number(held.has('down'))-Number(held.has('up'));

function record(id) {
    try { return Number(localStorage.getItem('arcade.best.'+id)) || 0; }
    catch { return 0; }
}
function tone(hz=640) {
    if (!audio || !sound) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = hz;
    oscillator.type = 'triangle';
    gain.gain.setValueAtTime(.09,audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.12);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime+.13);
}
byId('sound').onclick = () => {
    if (!window.AudioContext) return;
    audio ??= new AudioContext();
    audio.resume();
    sound = !sound;
    byId('sound').textContent = sound?'Sound on':'Sound off';
    byId('sound').setAttribute('aria-pressed',String(sound));
    tone();
};
function points(n=1) {
    score += n;
    byId('score').textContent = score;
    if (score>best) {
        best = score;
        byId('best').textContent = best;
        try { localStorage.setItem('arcade.best.'+game.id,String(best)); } catch { /* Private browsing */ }
    }
    tone(580+score%5*55);
}
function status(text) {
    if (text === message) return;
    message = text;
    byId('status').textContent = text;
}
function clearInput() {
    held.clear();
    fingers.clear();
    gesture = null;
    for (const button of controls.children) button.classList.remove('held');
}
function overlay(state,title,description,label) {
    phase = state;
    cancelAnimationFrame(frame);
    clearInput();
    byId('overlay').hidden = false;
    byId('headline').textContent = title;
    byId('hint').textContent = description;
    byId('start').textContent = label;
    byId('pause').hidden = true;
    controls.inert = true;
    byId('start').focus({preventScroll:true});
}
function finish(title='Game over') {
    tone(180);
    overlay('over',title,`Score ${score}  ·  Best ${best}`,'Play again');
}
function reset() {
    elapsed = 0;
    score = 0;
    best = record(game.id);
    byId('score').textContent = 0;
    byId('best').textContent = best;
    status('');
    session = game.create();
    session.draw();
}
function tick(now) {
    let seconds = Math.min(.075,(now-lastFrame)/1000);
    lastFrame = now;
    while (seconds>0 && phase==='playing') {
        const dt = Math.min(seconds,1/120);
        elapsed += dt;
        session.step(dt);
        seconds -= dt;
    }
    session.draw();
    if (phase==='playing') frame = requestAnimationFrame(tick);
}
function play() {
    if (!game || phase==='playing') return;
    if (phase==='over') reset();
    phase = 'playing';
    byId('overlay').hidden = true;
    byId('pause').hidden = false;
    controls.inert = false;
    board.focus({preventScroll:true});
    lastFrame = performance.now();
    frame = requestAnimationFrame(tick);
    tone(420);
}
function pause() {
    if (phase==='playing') overlay('paused','Paused',game.goal,'Resume');
}
byId('start').onclick = play;
byId('pause').onclick = pause;
window.addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{ if (document.hidden) pause(); });
window.addEventListener('pagehide',pause);

function showGames() {
    const list = byId('games');
    list.replaceChildren();
    for (const item of games) {
        const link = document.createElement('a');
        link.className = 'game';
        link.href = '#'+item.id;
        link.style.setProperty('--accent',item.color);
        link.innerHTML = `<canvas width="160" height="66" aria-hidden="true"></canvas>
            <div class="caption"><div><b>${item.name}</b><small></small></div><span class="play" aria-hidden="true"></span></div>`;
        const high = record(item.id);
        if (high) link.querySelector('small').textContent = 'Best '+high;
        cover(link.querySelector('canvas').getContext('2d'),item.id);
        list.append(link);
    }
}
function route() {
    cancelAnimationFrame(frame);
    clearInput();
    phase = 'lobby';
    game = games.find(item=>location.hash==='#'+item.id);
    byId('room').hidden = !game;
    byId('lobby').hidden = !!game;
    // Opened from the office's games room: the lobby leads back there instead.
    let office = false;
    try { office = sessionStorage.getItem('office-return') === '1'; } catch {}
    byId('back').href = game?'#':office?'/office.html?return':'/';
    byId('destination').textContent = game?'All games':office?'Back to office':'Back to site';
    document.title = (game?game.name+' · ':'')+'Arcade · Cyrus Coulter';
    window.scrollTo(0,0);
    if (!game) return showGames();
    byId('name').textContent = game.name;
    board.setAttribute('aria-label',game.name);
    byId('room').style.setProperty('--accent',game.color);
    byId('help').textContent = game.help;
    controls.replaceChildren();
    for (const [key,label] of Object.entries(game.buttons)) {
        const button = document.createElement('button');
        button.textContent = label;
        button.setAttribute('aria-label',key==='action'?label:key);
        button.onpointerdown = e => {
            e.preventDefault();
            button.setPointerCapture(e.pointerId);
            fingers.set(e.pointerId,key);
            button.classList.add('held');
            press(key);
        };
        button.onlostpointercapture = e => {
            fingers.delete(e.pointerId);
            if (![...fingers.values()].includes(key)) {
                held.delete(key);
                button.classList.remove('held');
            }
        };
        button.onclick = e => {
            if (e.detail===0) { press(key); held.delete(key); }
        };
        controls.append(button);
    }
    reset();
    overlay('ready',game.name,game.goal,'Play');
}
const keyboard = { ArrowLeft:'left', ArrowRight:'right', ArrowUp:'up', ArrowDown:'down',
    KeyA:'left', KeyD:'right', KeyW:'up', KeyS:'down', Space:'action' };
function press(key) {
    if (phase!=='playing') return;
    held.add(key);
    session.press?.(key);
}
window.addEventListener('keydown',e=>{
    if (!game || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.code==='Escape' || e.code==='KeyP') {
        if (!e.repeat) phase==='paused'?play():pause();
        return;
    }
    const key = keyboard[e.code];
    if (!key || phase!=='playing' || (key==='action' && e.target.closest('button,a'))) return;
    e.preventDefault();
    if (!e.repeat) press(key);
});
window.addEventListener('keyup',e=>held.delete(keyboard[e.code]));
function coords(e) {
    const bounds = board.getBoundingClientRect();
    return [(e.clientX-bounds.left)*360/bounds.width,(e.clientY-bounds.top)*360/bounds.height];
}
board.onpointerdown = e=>{
    if (phase!=='playing' || !e.isPrimary) return;
    board.setPointerCapture(e.pointerId);
    gesture = coords(e);
    session.tap?.(...gesture);
};
board.onpointermove = e=>{
    if (!e.isPrimary || phase!=='playing' || (!gesture && e.pointerType!=='mouse')) return;
    const [x,y] = coords(e);
    session.aim?.(x,y);
    if (gesture && game.id==='snake') {
        const dx = x-gesture[0], dy = y-gesture[1];
        if (Math.max(Math.abs(dx),Math.abs(dy))<15) return;
        session.press(Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'down':'up'));
        gesture = [x,y];
    }
};
board.onlostpointercapture = ()=>{ gesture=null; };

function background(top,bottom) {
    gradient(c,360,360,top,bottom);
}
function scenery(colors) {
    const layer = document.createElement('canvas');
    layer.width = layer.height = 180;
    landscape(layer.getContext('2d'),180,180,colors);
    c.imageSmoothingEnabled = false;
    return ()=>c.drawImage(layer,0,0,360,360);
}
function snake() {
    const vectors = { up:[0,-1], down:[0,1], left:[-1,0], right:[1,0] };
    const queue = [];
    let direction = 'right', timer = -.4;
    const body = [[7,9],[6,9],[5,9],[4,9]];
    let food = [12,9];
    const occupied = (x,y)=>body.some(([a,b])=>x===a && y===b);
    return {
        press(key) {
            if (!vectors[key] || queue.length>=2) return;
            const prior = queue.at(-1) || direction;
            if (vectors[prior][0]!==vectors[key][0] && vectors[prior][1]!==vectors[key][1]) queue.push(key);
        },
        step(dt) {
            timer+=dt;
            const delay = Math.max(.075,.165-score*.004);
            if (timer<delay) return;
            timer-=delay;
            direction = queue.shift() || direction;
            const [dx,dy] = vectors[direction];
            const x = body[0][0]+dx, y = body[0][1]+dy;
            const eating = x===food[0] && y===food[1];
            if (!eating) body.pop();
            if (x<0 || y<0 || x>=18 || y>=18 || occupied(x,y)) return finish();
            body.unshift([x,y]);
            if (eating) {
                points();
                if (body.length===324) return finish('Board cleared!');
                do { food=[Math.floor(random(0,18)),Math.floor(random(0,18))]; } while(occupied(...food));
            }
        },
        draw() {
            box(c,0,0,360,360,'#12352f');
            for(let x=0;x<18;x++) for(let y=x%2;y<18;y+=2) box(c,x*20,y*20,20,20,'#163c36');
            sprite(c,'apple',food[0]*20+10,food[1]*20+10,2);
            body.forEach(([x,y],i)=>brick(c,x*20+1,y*20+1,18,18,i?'#75da69':'#c8f778'));
            const [dx,dy]=vectors[direction];
            for(const side of [-4,4]) box(c,body[0][0]*20+8+dx*4+dy*side,body[0][1]*20+8+dy*4+dx*side,4,4,'#143640');
        },
    };
}

function bricks() {
    const tiles = Array.from({length:48},(_,i)=>({x:6+i%8*44,y:24+Math.floor(i/8)*18,color:blocks[Math.floor(i/8)]}));
    let paddle=180, lives=3, x,y,vx,vy,delay;
    function serve() {
        x=paddle; y=314; vx=108; vy=-195; delay=.65;
        status('♥ '.repeat(lives));
    }
    function aim(px) { paddle=clamp(px,38,322); }
    serve();
    return {
        tap:aim, aim,
        step(dt) {
            aim(paddle+horizontal()*330*dt);
            if ((delay-=dt)>0) { x=paddle; return; }
            const oldY=y;
            x+=vx*dt; y+=vy*dt;
            if (x<6 || x>354) { x=clamp(x,6,354); vx=-vx; }
            if (y<6) { y=6; vy=Math.abs(vy); }
            if (vy>0 && oldY<=320 && y>=320 && Math.abs(x-paddle)<43) {
                const speed = Math.min(355,Math.hypot(vx,vy)+7);
                vx=speed*.84*(x-paddle)/43;
                vy=-Math.sqrt(speed*speed-vx*vx);
                tone(320);
            }
            if (y>367) {
                if (--lives===0) return finish();
                serve();
            }
            const hit=tiles.findIndex(t=>x>t.x-6 && x<t.x+47 && y>t.y-6 && y<t.y+21);
            if (hit<0) return;
            const [tile]=tiles.splice(hit,1);
            if (oldY<=tile.y-6 || oldY>=tile.y+21) vy=-vy;
            else vx=-vx;
            points(10);
            if (!tiles.length) finish('Wall cleared!');
        },
        draw() {
            background('#171834','#332456');
            for(const t of tiles) brick(c,t.x,t.y,41,15,t.color);
            brick(c,paddle-38,326,76,10,'#5ef3e4');
            disc(c,Math.round(x),Math.round(y),6,'#fffbe9');
        },
    };
}

function patrol() {
    let x=180,wave=0,waveTime=0,fire=0,attack=1,ships=[],shots=[],sparks=[];
    function spawn() {
        wave++;
        waveTime=0;
        status('Wave '+wave);
        sparks=[];
        shots=[];
        attack=1;
        for(let i=0;i<18;i++) ships.push({x:49+(i%6)*52,y:32+Math.floor(i/6)*31});
    }
    function aim(px) { x=clamp(px,15,345); }
    spawn();
    return {
        aim,tap:aim,
        step(dt) {
            aim(x+horizontal()*250*dt);
            if ((fire-=dt)<=0) { shots.push({x,y:308}); fire=.22; }
            if ((attack-=dt)<=0) {
                const ship=pick(ships);
                sparks.push({x:ship.x,y:ship.y});
                attack=1.15-wave*.125;
            }
            waveTime+=dt;
            for(const s of ships) {
                s.x+=Math.cos(waveTime*2)*58*dt;
                s.y+=(3+wave*1.7)*dt;
                if (s.y>303) return finish('Fleet landed');
            }
            for(const shot of shots) {
                shot.y-=340*dt;
                const i=ships.findIndex(s=>Math.abs(s.x-shot.x)<14 && Math.abs(s.y-shot.y)<11);
                if (i>=0) { ships.splice(i,1); shot.y=-20; points(10); }
            }
            shots=shots.filter(s=>s.y>0);
            for(const s of sparks) {
                s.y+=(120+wave*17)*dt;
                if (Math.abs(s.x-x)<14 && Math.abs(s.y-325)<12) return finish();
            }
            sparks=sparks.filter(s=>s.y<365);
            if (!ships.length) wave===5?finish('Sector clear!'):spawn();
        },
        draw() {
            background('#10102d','#38184d');
            for(let i=0;i<50;i++) star(c,i*97%360,(i*61+elapsed*23)%360,i%12===0?1:0,'#cbc1ff88');
            for(const s of ships) sprite(c,'enemy',s.x,s.y,2);
            for(const s of shots) box(c,s.x-1,s.y,3,10,'#8afffd');
            for(const s of sparks) disc(c,s.x,s.y,4,'#ff8957');
            sprite(c,'ship',x,325,2);
        },
    };
}


function sky() {
    const paint=scenery(hills);
    let y=170, speed=0, wait=.45;
    const gates=[{x:330,mid:180}];
    function flap() { speed=-215; wait=0; tone(440); }
    return {
        tap:flap,
        press(key) { if(key==='action'||key==='up') flap(); },
        step(dt) {
            if ((wait-=dt)>0) return;
            speed+=630*dt;
            y+=speed*dt;
            if (y<12 || y>338) return finish();
            for (const gate of gates) {
                gate.x-=Math.min(155,95+score*2)*dt;
                if (gate.x<94 && gate.x>22 && Math.abs(y-gate.mid)>48) return finish();
                if (gate.x<25 && !gate.passed) { gate.passed=true; points(); }
            }
            if (gates[0].x<-44) gates.shift();
            const last=gates.at(-1);
            if (last.x<191) gates.push({x:365,mid:clamp(last.mid+random(-85,85),94,266)});
        },
        draw() {
            paint();
            for(const {x,mid} of gates) {
                brick(c,x,0,36,mid-59,'#435986');
                brick(c,x,mid+59,36,360-mid-59,'#435986');
                brick(c,x-4,mid-69,44,10,'#c2ef6a');
                brick(c,x-4,mid+59,44,10,'#c2ef6a');
            }
            brick(c,0,350,360,10,'#85c45e');
            sprite(c,'bird',76,y,3);
        },
    };
}

function road() {
    const cars=[];
    let lane=1, x=180, timer=.4, distance=0;
    const center=i=>90+90*i;
    const paints=['#69b9ff','#ffe372','#c386ff','#6feccc'];
    return {
        press(key) {
            if (key==='left') lane=Math.max(0,lane-1);
            if (key==='right') lane=Math.min(2,lane+1);
        },
        tap(px) { lane=clamp(Math.round((px-90)/90),0,2); },
        step(dt) {
            x+=clamp(center(lane)-x,-540*dt,540*dt);
            const speed=Math.min(345,145+score*4);
            distance+=speed*dt;
            if ((timer-=dt)<=0) {
                const safe=pick([0,1,2]);
                const lanes=[0,1,2].filter(i=>i!==safe);
                if(score<4 || Math.random()<.45) lanes.splice(pick([0,1]),1);
                for(const i of lanes) cars.push({x:center(i),y:-26,paint:pick(paints)});
                timer=Math.max(.74,1.3-score*.023);
            }
            for(const car of cars) {
                car.y+=speed*dt;
                if(Math.abs(x-car.x)<32 && Math.abs(298-car.y)<44) return finish('Crash!');
            }
            while(cars.length && cars[0].y>386) { cars.shift(); points(); }
        },
        draw() {
            box(c,0,0,360,360,'#995448');
            box(c,45,0,270,360,'#353348');
            for(let i=-1;i<10;i++) {
                const y=i*40+distance%40;
                for(const edge of [35,315]) {
                    box(c,edge,y,10,20,'#faf4de');
                    box(c,edge,y+20,10,20,'#ff545f');
                }
                for(const stripe of [135,225]) box(c,stripe-2,y,4,22,'#fff7c888');
            }
            for(const car of cars) sprite(c,'car',car.x,car.y,4,{r:car.paint,o:'#f9fafc'});
            sprite(c,'car',x,298,4);
        },
    };
}

function rally() {
    let player=180, cpu=180, opponent=0, x,y,vx,vy, wait;
    function serve() {
        x=y=180;
        vx=pick([-185,185]);
        vy=pick([-1,1])*random(65,125);
        wait=.65;
        status('CPU '+opponent);
    }
    function aim(px,py) { player=clamp(py,38,322); }
    serve();
    return {
        aim,tap:aim,
        step(dt) {
            aim(0,player+vertical()*335*dt);
            if ((wait-=dt)>0) return;
            const target=vx>0?y+16*Math.sin(elapsed*4):180;
            cpu=clamp(cpu+clamp(target-cpu,-157*dt,157*dt),38,322);
            const old=x;
            x+=vx*dt; y+=vy*dt;
            if(y<6 || y>354) { vy=-vy; y=clamp(y,6,354); }
            const left=vx<0;
            const crossing=left?old>=31 && x<31:old<=329 && x>329;
            const offset=y-(left?player:cpu);
            if (crossing && Math.abs(offset)<43) {
                vx=(left?1:-1)*Math.min(360,Math.abs(vx)+16);
                vy=offset*5;
                tone(325);
            }
            if(x<-6 || x>366) {
                if (x>360) points();
                else opponent++;
                status('CPU '+opponent);
                if(score===7 || opponent===7) return finish(score===7?'You win!':'CPU wins');
                serve();
            }
        },
        draw() {
            background('#112849','#204978');
            for(let i=0;i<360;i+=18) box(c,179,i,2,10,'#ffffff55');
            brick(c,15,player-38,10,76,'#5ff4c0');
            brick(c,335,cpu-38,10,76,'#ff799c');
            disc(c,x,y,6,'white');
        },
    };
}

function cart() {
    const paint=scenery(canyon);
    let height=0, velocity=0, distance=0, next=0;
    const rocks=[];
    function jump() {
        if (height===0) { velocity=410; tone(310); }
    }
    return {
        tap:jump,
        press(key) { if (key==='action'||key==='up') jump(); },
        step(dt) {
            const speed=Math.min(324,172+elapsed*3);
            distance+=dt*speed;
            velocity-=860*dt;
            height=Math.max(0,height+velocity*dt);
            if(!height) velocity=0;
            if((next-=dt)<=0) {
                rocks.push({x:382,size:pick([25,31,38]),gem:true});
                next=random(1.26,1.95);
            }
            for(const rock of rocks) {
                rock.x-=speed*dt;
                if (Math.abs(rock.x-65)<29 && height<rock.size-4) return finish();
                if (rock.gem && Math.abs(rock.x-65)<22 && height>64) { points(3); rock.gem=false; }
                if (rock.x<32 && !rock.passed) { points(); rock.passed=true; }
            }
            if (rocks[0]?.x<-30) rocks.shift();
        },
        draw() {
            paint();
            for(let i=0;i<12;i++) box(c,i*36-distance%36,280,14,80,'#241633');
            brick(c,0,280,360,9,'#ffc178');
            for (const rock of rocks) {
                disc(c,rock.x,280-rock.size/2,Math.floor(rock.size/2),'#342341');
                box(c,rock.x-6,285-rock.size,10,4,'#967385');
                if (rock.gem) sprite(c,'gem',rock.x,184,2);
            }
            sprite(c,'cart',65,262-height,4);
        },
    };
}

function bubbles() {
    const targets=[];
    const pops=[];
    let x=180,y=180, aiming=false;
    function spawn(py) {
        const r=pick([13,19,26]);
        targets.push({x:random(r,360-r),y:py,r,v:random(30,68),color:pick(blocks)});
    }
    for(let i=0;i<8;i++) spawn(38+i*40);
    function tap(px,py) {
        aiming=false;
        const i=targets.findLastIndex(t=>Math.hypot(px-t.x,py-t.y)<=t.r+3);
        if (i<0) return;
        const [t]=targets.splice(i,1);
        points(t.r===13?3:t.r===19?2:1);
        pops.push({...t,time:.24});
        spawn(random(280,375));
    }
    return {
        tap,
        press(key) {
            if (key==='action') tap(x,y);
            aiming=true;
        },
        step(dt) {
            x=clamp(x+horizontal()*260*dt,0,360);
            y=clamp(y+vertical()*260*dt,0,360);
            for(const t of targets) {
                t.y-=dt*t.v;
                if(t.y<-t.r) { t.y=360+t.r; t.x=random(t.r,360-t.r); }
            }
            for(const p of pops) p.time-=dt;
            while (pops[0]?.time<=0) pops.shift();
            status(Math.max(0,Math.ceil(30-elapsed))+'s');
            if(elapsed>=30) finish('Time’s up!');
        },
        draw() {
            background('#14214d','#156274');
            for (const t of targets) bubble(c,t.x,t.y,t.r,t.color);
            for (const p of pops) {
                const r=p.r+(.24-p.time)*95;
                for(let i=0;i<8;i++) star(c,p.x+r*Math.cos(i*Math.PI/4),p.y+r*Math.sin(i*Math.PI/4),1,p.color);
            }
            if (aiming) star(c,x,y,8,'#fff');
        },
    };
}

function pairs() {
    const faces=['apple','cherry','ghost','heart','car','gem','bird','ship'];
    const deck=faces.concat(faces);
    for(let i=15;i>0;i--) {
        const j=Math.floor(random(0,i+1));
        [deck[i],deck[j]]=[deck[j],deck[i]];
    }
    const matches=new Set();
    let first=-1, second=-1, cursor=0, wait=0, misses=0, aiming=false;
    function flip(i) {
        if (wait || matches.has(i) || first===i) return;
        if (first<0) { first=i; tone(365); return; }
        second=i;
        wait=.65;
        if (deck[first]===deck[second]) {
            matches.add(first);
            matches.add(second);
            points(Math.max(1,10-misses));
            misses=0;
        } else misses++;
    }
    return {
        tap(px,py) {
            const x=Math.floor((px-8)/88), y=Math.floor((py-8)/88);
            if(x<0||x>3||y<0||y>3||(px-8)%88>=80||(py-8)%88>=80) return;
            aiming=false;
            cursor=y*4+x;
            flip(cursor);
        },
        press(key) {
            aiming=true;
            if(key==='action') flip(cursor);
            else cursor=(cursor+16+({left:-1,right:1,down:4,up:-4})[key])%16;
        },
        step(dt) {
            if(!wait) return;
            wait=Math.max(0,wait-dt);
            if(!wait) {
                first=second=-1;
                if(matches.size===16) finish('All pairs found!');
            }
        },
        draw() {
            background('#251835','#151328');
            deck.forEach((face,i)=>{
                const x=8+i%4*88, y=8+Math.floor(i/4)*88;
                const revealed=matches.has(i)||first===i||second===i;
                if (aiming && i===cursor) box(c,x-3,y-3,86,86,'#fff');
                brick(c,x,y,80,80,matches.has(i)?'#98f2c5':revealed?'#fff0d5':'#6142a3');
                if (revealed) sprite(c,face,x+40,y+40,4);
                else {
                    box(c,x+6,y+6,68,68,'#7559bc');
                    star(c,x+40,y+40,10,'#ffeeaf');
                    star(c,x+54,y+26,3,'#fff');
                }
            });
        },
    };
}

banner(byId('banner').getContext('2d'));
window.addEventListener('hashchange',route);
route();
