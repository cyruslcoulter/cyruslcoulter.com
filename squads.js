import {gear} from './weapons.js';
import {clamp,wrap} from './sunmarket.js';
import {groundAt,ground} from './districts.js';
const tau=Math.PI*2;
const blend=x=>{const k=clamp(x,0,1);return k*k*(3-2*k);};
const mix=(a,b,t)=>a+(b-a)*t;
const between=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t));
const minus=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=v=>{const l=Math.hypot(...v)||1;return v.map(x=>x/l);};
// Analytic two-link IK with a pole vector, in the pelvis coordinate frame.
function solve(a,b,pole,upper,lower){
    const line=minus(b,a),axis=unit(line),span=Math.max(.001,Math.hypot(...line));
    const plane=unit(cross(cross(axis,pole),axis));
    const along=clamp((upper*upper-lower*lower+span*span)/(2*span),0,upper);
    const bend=Math.sqrt(Math.max(0,upper*upper-along*along));
    return a.map((v,i)=>v+axis[i]*along+plane[i]*bend);
}
const offset=(p,x,y,z)=>[p[0]+x,p[1]+y,p[2]+z];

// Build the pose in local forward, right and up coordinates. The hips, knees,
// heels, shoulders, elbows and head each have their own pivot.
export function operator(m,b,time,detail=true){
    const red=b.enemy??(b.team===0),team=red?0xbb3536:0x1c969b,trim=red?0xff794e:0x5be9df;
    const suit=0x404053,plate=0x5e6372,rubber=0x222230;
    const age=b.fallAt===null?0:time-b.fallAt;
    const x=Math.cos(b.heading),y=Math.sin(b.heading),z=groundAt(b)+(b.perch||0)+Math.max(0,b.jump-4.9*age*age);
    const world=([u,v,h])=>[b.x+x*u-y*v,b.y+y*u+x*v,z+h];
    // Loft a sleeve or a piece of gear along a bone. The moving contour
    // follows the joint in three dimensions, including lateral strafes.
    function band(a,end,w,d,hue,taper=1,n=8,mat=15){
        if(!detail)n=5;
        const dir=unit(minus(end,a));
        const tangent=unit(cross(Math.abs(dir[1])>.97?[0,0,1]:[0,1,0],dir));
        const normal=cross(dir,tangent);
        const A=[],B=[];
        for(let i=0;i<n;i++){
            const r=i*tau/n,u=w*Math.cos(r),v=d*Math.sin(r);
            const delta=tangent.map((q,j)=>q*u+normal[j]*v);
            A.push(world(offset(a,...delta)));
            B.push(world(end.map((q,j)=>q+delta[j]*taper)));
        }
        for(let i=0;i<n;i++){
            const j=(i+1)%n;
            m.face(A[i],A[j],B[j],B[i],hue,mat,.93+.07*Math.cos(i*tau/n+b.heading+1));
        }
        for(let i=1;i<n-1;i++){
            m.face(A[0],A[i],A[i+1],A[0],hue,mat,.78);
            m.face(B[0],B[i],B[i+1],B[0],hue,mat,1.08);
        }
    }
    function cuff(from,to,start,end,r,hue,taper=1,mat=15){
        band(between(from,to,start),between(from,to,end),r,r*.94,hue,taper,7,mat);
    }
    const fold=blend(age/.44),drop=blend((age-.14)/.56),settle=blend((age-.62)/.23);
    const air=clamp(b.jump*2,0,1)*(1-fold);
    const weight=(1-fold)*b.blend*(1-air*.64),phase=b.phase;
    const side=b.fallSide||1;
    const fwd=x*b.dirX+y*b.dirY,right=x*b.dirY-y*b.dirX;
    const hip=[-.10*fold,.08*side*drop+.016*weight*Math.sin(phase),.475-.369*fold-.024*weight*Math.cos(phase)**2-.14*b.duck*(1-fold)];
    const bend=((b.sprinting?.165:.06)*weight+.16*b.duck)*(1-fold)-1.53*drop+.10*Math.sin(settle*Math.PI);
    const up=Math.cos(bend),lean=Math.sin(bend);
    const swing=.082*weight*Math.sin(phase);
    const twist=clamp(wrap(b.face-b.heading),-.66,.66)*(1-fold);
    const ct=Math.cos(twist),st=Math.sin(twist);
    const joint=(a,h,u=0,v=0)=>{
        const forward=h*lean+u*up-v*swing,right=v+u*swing;
        return offset(a,ct*forward-st*right,st*forward+ct*right,h*up-u*lean);
    };
    const reload=b.refill?Math.sin(Math.PI*b.refill/gear[b.slots[b.slot]].load):0;
    const pitch=clamp(b.pitch||0,-.52,.52);
    const grip=(h,u,v)=>joint(hip,h+(u-.11)*pitch-.09*reload,u-.055*reload,v);

    const body=(a,end,w,d,tint,taper=1,u=0,v=0,n=8,mat=15)=>band(joint(hip,a,u,v),joint(hip,end,u,v),w,d,tint,taper,n,mat);
    for(const s of [-1,1]){
        const t=(phase/tau+(s>0?.5:0))%1;
        // Foot stays planted for half a cycle. During recovery the heel lifts,
        // swings past the other foot, then touches down before weight transfer.
        const reach=(t<.5?.235-.94*t:-.235+.47*blend((t-.5)*2))*weight+s*.046*(1-weight)*(1-fold);
        const lift=t<.5?0:Math.sin((t-.5)*tau)*.127*weight;
        const ankle=[fwd*reach+s*.042*(1-weight)*(1-fold)+fold*(.22+.04*s)+drop*.085,s*(.085+.038*fold)+right*reach,.049+lift+air*(s>0?.15:.075)];
        const [ax,ay]=world(ankle);
        if(!b.jump&&!b.perch&&!age)ankle[2]+=clamp(ground(ax,ay)-z,-.088,.088);
        const thigh=offset(hip,0,.066*s,0);
        const knee=solve(thigh,ankle,[1,.1*s,.17],.225,.218);
        band(knee,thigh,.064,.066,suit,1.18);
        band(ankle,knee,.044,.047,0x454657,1.31);
        if(detail){
            cuff(ankle,knee,.21,.48,.056,suit,1.16);
            cuff(ankle,knee,.49,.55,.060,0x292d3a,.9);
            cuff(knee,thigh,.26,.32,.071,rubber);
            cuff(knee,thigh,.69,.76,.078,rubber);
            const pocket=offset(between(knee,thigh,.51),0,.06*s,0);
            band(offset(pocket,0,0,-.049),offset(pocket,0,0,.049),.043,.026,0x515563,1.17,6);
            band(offset(pocket,0,0,.021),offset(pocket,0,0,.052),.046,.033,0x292b37,1.06,6);
            band(offset(knee,.06,0,-.037),offset(knee,.069,0,.032),.032,.043,plate,.86,7,21);
            cuff(ankle,knee,.065,.19,.059,rubber,.96);
            band(offset(ankle,.032,0,-.049),offset(ankle,.032,0,-.029),.102,.054,0x161720,.99,9);
        }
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
    if(detail){
        for(const s of [-1,1]){
            body(.104,.284,.039,.035,suit,.94,-.112,s*.108);
            body(.215,.233,.045,.038,rubber,1,-.114,s*.108);
            body(.093,.244,.026,.024,trim,1,-.151,s*.084,5);
            body(.026,.066,.04,.053,0x373745,1,0,s*.128,5);
            band(joint(hip,.135,.134,s*.104),joint(hip,.303,.114,s*.08),.013,.021,0x807763,.88);
        }
        for(let j=0;j<3;j++)body(.082+.028*j,.094+.028*j,.012,.092,0x2c2c3c,1,-.166,0,5);
        body(.31,.352,.101,.123,0x282936,.89,.014);
        body(.355,.38,.093,.108,0x545664,.87,.011);
        body(.251,.269,.022,.061,0xe4cf9e,1,-.169);
        body(.228,.36,.009,.01,rubber,.66,-.088,-.146,6);
    }
    body(.297,.31,.019,.068,0x938375,1,-.148);
    body(.18,.217,.017,.075,0x1e1c25,1,.116);
    body(.24,.30,.017,.09,team,1,.117);
    for(const s of [-1,1]){
        body(.164,.322,.021,.02,0x252439,1,.103,s*.092);
        body(.257,.276,.022,.02,0xd89d69,1,.106,s*.092);
        body(.067,.167,.034,.048,rubber,1,.1,s*.061);
        const shoulder=joint(hip,.303,0,s*.143);
        const wrist=grip(mix(s>0?.211:.244,-.045,drop),mix(s>0?.174:.296,.01,drop),mix(s>0?.052:.025,s*.292,drop));
        const elbow=solve(shoulder,wrist,[-.25,s*.68,-1],.169,.178);
        if(detail){
            cuff(elbow,shoulder,.09,.29,.066,0x32313e,.96);
            cuff(elbow,wrist,.16,.4,.06,0x404153,.98);
            cuff(elbow,wrist,.42,.49,.059,0x272936,.97);
            cuff(elbow,wrist,.75,.88,.052,rubber);
            cuff(elbow,wrist,.8,.83,.053,trim);
            for(let i=0;i<4;i++){
                const knuckle=offset(wrist,i*.018-.026,0,-.014);
                band(offset(knuckle,0,-.042,0),offset(knuckle,0,.04,0),.022,.012,0x393846,.93,5);
            }
        }
        band(elbow,shoulder,.057,.052,suit,1.27);
        band(offset(shoulder,0,0,-.044),offset(shoulder,0,0,.047),.084,.075,team,.83);
        band(offset(shoulder,0,0,-.021),offset(shoulder,0,0,-.007),.087,.078,trim);
        band(elbow,wrist,.057,.052,plate,.72);
        band(offset(wrist,0,0,-.042),offset(wrist,0,0,.042),.05,.046,rubber);
    }
    if(b.hp){
        const rear=grip(.268,.11,.04),front=grip(.26,.47,.04);
        band(rear,front,.042,.038,rubber,.47);
        if(detail){
            cuff(rear,front,.39,.8,.032,0x494854,.68,21);
            cuff(rear,front,.83,.95,.024,rubber);
            band(grip(.25,.229,.04),grip(.156,.249,.04),.027,.02,rubber);
            band(grip(.29,.17,.04),grip(.292,.232,.04),.023,.015,plate,1,6,21);
        }
        if(b.flash)m.ring(...world(grip(.26,.45,.04)),.036,0,.08,0xffc77b,5);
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
    body(.428+breath,.475+breath,.048,.081,red?0xf3893b:0x5bdbed,1,.062,0,14,20);
    body(.454+breath,.462+breath,.05,.073,0xffefc4,1,.064,0,14);
    body(.47+breath,.523+breath,.111,.099,team,.83);
    body(.521+breath,.55+breath,.092,.082,suit,.56);
    body(.468+breath,.486+breath,.108,.096,rubber,1,.011);
    if(detail){
        body(.484+breath,.496+breath,.118,.102,0x232735,.98,.007,0,14);
        body(.494+breath,.54+breath,.113,.103,0x414354,.65,0,0,14);
        body(.507+breath,.52+breath,.108,.098,team,.95,0,0,14);
        for(const s of [-1,1]){
            body(.44+breath,.471+breath,.03,.014,0x373f4f,1,-.028,s*.098);
            body(.38+breath,.413+breath,.024,.019,0x202431,.85,.076,s*.045);
            body(.39+breath,.403+breath,.025,.022,plate,1,.076,s*.045);
        }
        for(let i=0;i<3;i++)body(.372+breath+i*.011,.377+breath+i*.011,.019,.032,0x58545b,1,.11);
    }
    body(.526+breath,.553+breath,.095,.019,plate,.62);
}
