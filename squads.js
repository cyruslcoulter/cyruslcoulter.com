import {clamp} from './sunmarket.js';
import {groundAt} from './districts.js';
const tau=Math.PI*2;
const blend=x=>{const k=clamp(x,0,1);return k*k*(3-2*k);};
const mix=(a,b,t)=>a+(b-a)*t;
const offset=(p,x,y,z)=>[p[0]+x,p[1]+y,p[2]+z];

// Build the pose in local forward, right and up coordinates. The hips, knees,
// heels, shoulders, elbows and head each have their own pivot.
export function operator(m,b,time){
    const red=b.team===0,team=red?0xbb3536:0x1c969b,trim=red?0xff794e:0x5be9df;
    const suit=0x323345,plate=0x505061,rubber=0x1e1c2a;
    const age=b.fallAt===null?0:time-b.fallAt;
    const x=Math.cos(b.heading),y=Math.sin(b.heading),z=groundAt(b)+Math.max(0,b.jump-4.9*age*age);
    const world=([u,v,h])=>[b.x+x*u-y*v,b.y+y*u+x*v,z+h];
    function band(a,end,w,d,hue,taper=1,n=8){
        // Cross sections perpendicular to the bone in its forward plane.
        const du=end[0]-a[0],dh=end[2]-a[2],len=Math.hypot(du,dh)||1;
        const A=[],B=[];
        for(let i=0;i<n;i++){
            const r=i*tau/n,dx=w*Math.cos(r)*dh/len,dy=d*Math.sin(r),dz=-w*Math.cos(r)*du/len;
            A.push(world(offset(a,dx,dy,dz)));
            B.push(world(offset(end,dx*taper,dy*taper,dz*taper)));
        }
        for(let i=0;i<n;i++){
            const j=(i+1)%n;
            m.face(A[i],A[j],B[j],B[i],hue,15,.9+.28*Math.cos(i*tau/n+b.heading+1));
        }
        for(let i=1;i<n-1;i++){
            m.face(A[0],A[i],A[i+1],A[0],hue,15,.68);
            m.face(B[0],B[i],B[i+1],B[0],hue,15,1.15);
        }
    }
    const fold=blend(age/.44),drop=blend((age-.14)/.56),settle=blend((age-.62)/.23);
    const weight=(1-fold)*b.blend,phase=b.phase;
    const side=b.fallSide||1;
    const fwd=x*b.dirX+y*b.dirY,right=x*b.dirY-y*b.dirX;
    const hip=[-.10*fold,.08*side*drop,.474-.368*fold-.045*weight*Math.abs(Math.cos(phase))-.14*b.duck*(1-fold)];
    const bend=(.06*weight+.16*b.duck)*(1-fold)-1.53*drop+.10*Math.sin(settle*Math.PI);
    const up=Math.cos(bend),lean=Math.sin(bend);
    const joint=(a,h,u=0,v=0)=>offset(a,h*lean+u*up,v,h*up-u*lean);
    const body=(a,end,w,d,tint,taper=1,u=0,v=0,n=8)=>band(joint(hip,a,u,v),joint(hip,end,u,v),w,d,tint,taper,n);
    for(const s of [-1,1]){
        const t=(phase/tau+(s>0?.5:0))%1;
        // Foot stays planted for half a cycle. During recovery the heel lifts,
        // swings past the other foot, then touches down before weight transfer.
        const reach=(t<.5?.235-.94*t:-.235+.47*blend((t-.5)*2))*weight;
        const lift=t<.5?0:Math.sin((t-.5)*tau)*.127*weight;
        const ankle=[fwd*reach+fold*(.22+.04*s)+drop*.085,s*(.085+.038*fold)+right*reach,.052+lift];
        const dx=ankle[0]-hip[0],dz=hip[2]-ankle[2];
        const l=Math.hypot(dx,dz)||1;
        const bow=Math.sqrt(Math.max(0,.216**2-l*l/4));
        const knee=[(ankle[0]+hip[0])/2+bow*dz/l,s*(.094+.04*drop)+right*reach*.5,
            (ankle[2]+hip[2])/2+bow*dx/l+.04*fold];
        band(knee,offset(hip,0,.064*s,0),.062,.06,suit,1.18);
        band(ankle,knee,.041,.044,0x424153,1.25);
        band(offset(knee,.035,0,-.044),offset(knee,.033,0,.044),.041,.055,rubber);
        band(offset(ankle,-.012,0,-.046),offset(ankle,0,0,.048),.055,.048,rubber,.88);
        band(offset(ankle,.045,0,-.046),offset(ankle,.05,0,.012),.075,.047,0x262330,.83);
    }
    body(-.048,.14,.094,.125,suit);
    body(.02,.065,.116,.137,rubber);
    body(.025,.064,.024,.042,0x86726b,1,.107);
    body(.07,.34,.102,.128,plate,1.16);
    body(.13,.322,.083,.121,rubber,1.08,-.075);
    body(.166,.285,.028,.086,team,1,-.154);
    body(.22,.237,.028,.069,trim,1,-.157);
    for(const y of [-.057,0,.057])body(.086,.151,.035,.027,suit,1,-.126,y,5);
    body(.297,.31,.019,.068,0x938375,1,-.148);
    body(.18,.217,.017,.075,0x1e1c25,1,.116);
    body(.24,.30,.017,.09,team,1,.117);
    for(const s of [-1,1]){
        body(.164,.322,.021,.02,0x252439,1,.103,s*.092);
        body(.257,.276,.022,.02,0xd89d69,1,.106,s*.092);
        body(.067,.167,.034,.048,rubber,1,.1,s*.061);
        const shoulder=joint(hip,.303,0,s*.143);
        const wrist=joint(hip,mix(.236,-.045,drop),mix(s>0?.185:.26,.01,drop),mix(.028,s*.292,drop));
        const elbow=joint(hip,.118+.035*weight*Math.sin(phase)*s,.067,s*(.169+.046*drop));
        band(elbow,shoulder,.057,.052,suit,1.27);
        band(offset(shoulder,0,0,-.044),offset(shoulder,0,0,.047),.084,.075,team,.83);
        band(offset(shoulder,0,0,-.021),offset(shoulder,0,0,-.007),.087,.078,trim);
        band(elbow,wrist,.057,.052,plate,.72);
        band(offset(wrist,0,0,-.042),offset(wrist,0,0,.042),.05,.046,rubber);
    }
    if(age<.16){
        band(joint(hip,.255,.135,.04),joint(hip,.26,.44,.04),.046,.037,rubber,.57);
        if(b.flash)m.ring(...world(joint(hip,.26,.45,.04)),.036,0,.08,0xffc77b,5);
    }
    const breath=.004*Math.sin(time*2.8+b.id)*(1-fold);
    body(.317,.412,.068,.067,rubber);
    body(.367+breath,.503+breath,.078,.078,rubber,1.12);
    body(.357+breath,.425+breath,.061,.06,0x383747,1,.044);
    body(.374+breath,.4+breath,.022,.038,rubber,1,.101);
    for(const s of [-1,1]){
        body(.411+breath,.481+breath,.044,.021,plate,1,0,s*.087);
        body(.42+breath,.466+breath,.027,.012,rubber,1,0,s*.104);
    }
    body(.428+breath,.475+breath,.048,.081,red?0xf3893b:0x5bdbed,1,.062);
    body(.454+breath,.462+breath,.05,.073,0xffefc4,1,.064);
    body(.47+breath,.523+breath,.111,.099,team,.83);
    body(.521+breath,.55+breath,.092,.082,suit,.56);
    body(.468+breath,.486+breath,.108,.096,rubber,1,.011);
    body(.526+breath,.553+breath,.095,.019,plate,.62);
}
