// Original faceted arcade props. Project painted planes into a cached viewmodel
// for each item so a larger collection doesn't add work to the frame loop.
export function modelArt(item){
    const image=document.createElement('canvas');
    image.width=840;image.height=720;
    const c=image.getContext('2d');
    c.scale(2,2);
    c.lineJoin='round';
    const id=item.id,v=id%3;
    const ink='#100f1c',night='#1c1c30',shade='#31304a',edge='#a5adc2',gold='#ffcc85';
    const accent=['#ef7350','#4cddd5','#ffaa43','#50dfcd','#e36c43','#efce80','#ea7851','#fdaf6e','#cc616a','#53aecd','#7fcac1','#ab8edc','#db9b54','#efd064','#eb714c','#76e8df'][id];
    function shape(fill,pts,stroke=ink,width=1.2){
        c.beginPath();
        pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
        c.closePath();c.fillStyle=fill;c.fill();
        if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}
    }
    function glove(x,y,size,angle){
        c.save();c.translate(x,y);c.rotate(angle);c.scale(size,size);
        const layer=(f,...a)=>shape(f,Array.from({length:a.length/2},(_,i)=>[a[i*2],a[i*2+1]]));
        layer(ink,-37,4,38,-12,57,48,104,108,172,320,-21,320,-38,88,-45,57);
        layer(shade,-42,56,-1,26,35,19,58,48,3,52,-20,69,-35,98);
        layer(night,-12,75,31,47,57,51,104,128,81,158,38,117,-8,169,-31,112);
        layer('#4b465c',-34,105,-32,81,18,49,47,50,-3,79);
        layer(ink,-29,59,-9,35,45,19,56,35,8,54,-23,75);
        layer(accent,-27,57,-1,36,34,23,37,28,3,41,-25,63);
        layer(night,-49,-43,-19,-69,16,-62,44,-29,43,17,2,40,-29,51,-49,21);
        layer('#504659',-46,-42,-18,-66,14,-60,-13,-48,-32,-12);
        layer('#393446',-38,-9,-18,-31,10,-40,32,-29,39,-11,12,-24,-16,-7,-24,12);
        for(let i=0;i<4;i++){
            c.save();c.translate(-34+i*18,-32-Math.sin(i)*7);
            layer(ink,-10,3,-9,-12,-3,-17,7,-15,10,-4,6,6);
            layer('#605467',-9,-9,-4,-15,6,-14,8,-9,0,-11);
            c.restore();
        }
        c.restore();
    }
    if(id===15){
        glove(194,216,1.25,-.42);
        shape(shade,[[38,8],[126,70],[175,144],[161,164],[72,74]]);
        shape('#c9e0de',[[38,8],[78,74],[164,159],[145,157],[53,69]]);
        shape(accent,[[38,8],[124,70],[146,109],[110,79]]);
        shape(ink,[[118,166],[175,117],[191,133],[167,153],[183,179],[165,195],[141,174]]);
        return {image};
    }
    const pistol=id<3,smg=id===3,rifle=id===4||id===5,shot=item.group===2;
    const scope=item.group===3,heavy=item.group===4;
    const start=pistol?85-v*15:smg?58:shot?31:heavy?20:13;
    const end=pistol?203:smg?253:shot?325:scope?343:heavy?370:334;
    const y0=pistol?53:smg?37:shot?22:16;
    const width=pistol?29+v*3:smg?40:heavy?62:shot?47:39;
    const depth=z=>.39+z/325;
    function pt(z,x,y){
        const d=depth(z);
        return [z+x*d,y0+z*.55+(y-.12*x)*d];
    }
    function face(color,points,stroke=null,lw){
        shape(color,points.map(t=>pt(...t)),stroke,lw);
    }
    const steel=['#797b90','#3c4059','#27263b'];
    const black=['#404157','#252537','#151629'];
    const paint=[gold,accent,'#833e3e'];
    const light=['#e1d7bb','#a99d94','#675564'];
    function panel(a,b,x,y,w,h,pal=steel){
        const [top,left,back]=pal;
        const l=x-w,r=x+w,t=y-h,u=y+h,f=Math.min(w*.25,6);
        const ring=z=>[[z,l+f,t],[z,r-f,t],[z,r,t+f],[z,r,u-f],[z,r-f,u],[z,l+f,u],[z,l,u-f],[z,l,t+f]];
        const A=ring(a),B=ring(b);
        for(const i of [4,5,6,7,0,1]){
            const j=(i+1)%8;
            face([top,shade,ink,ink,ink,ink,left,edge][i],[A[i],A[j],B[j],B[i]],ink,.72);
        }
        face(back,B,ink,1.3);
        face(top,[B[0],B[1],B[2],[b,l+f,t+f*.65]]);
        face(left,[B[7],[b,l+f,t+f*.65],[b,l+f,u-f],B[6]]);
    }
    function round(a,b,x,y,r,glass=false){
        const ring=(z,size)=>Array.from({length:16},(_,i)=>{
            const t=i*Math.PI/8;
            return [z,x+Math.cos(t)*size,y+Math.sin(t)*size];
        });
        const A=ring(a,r),B=ring(b,r);
        for(let i=4;i<15;i++)face([ink,night,shade,'#393747','#585774','#74768a','#a8a6b6','#e5c8ac','#726e85',shade,night][i-4],[A[i],A[i+1],B[i+1],B[i]],ink,.55);
        face(shade,B,ink,1.6);
        face(ink,ring(b,r*.85));
        if(glass){
            face('#312743',ring(b,r*.74));
            face('#64558c',ring(b,r*.74).slice(7,15));
            face(accent,ring(b,r*.69).slice(8,13));
            face('#fff5da',ring(b,r*.63).slice(9,12));
        }
    }
    // Overlapping illustrated shapes give each family its own outline.
    glove(pistol?202:247,pistol?221:249,1.18,-.43);
    if(!pistol){
        const z=smg?122:heavy?129:147;
        glove(z-26,y0+z*.55+62,.85,.56);
        panel(start,start+19,0,0,shot?30:17,shot?22:16,black);
        panel(start+19,112,0,0,shot?24:12,shot?19:11);
        panel(start+23,start+29,0,0,shot?25:15,shot?20:14,paint);
        const front=smg?78:scope?118:rifle?77:58;
        panel(front,201,0,2,width*.76,shot?27:23,shot?paint:smg?light:black);
        for(let i=front+7;i<174;i+=14)panel(i,i+6,0,8,width*.79,19,shot?black:steel);
        if(heavy||id===8)round(152,220,-33,50,49);
        if(rifle||smg){
            face(night,[[147,-22,21],[181,-24,18],[184,-29,99],[144,-33,113],[152,-28,65]],ink);
            face(accent,[[150,-30,83],[182,-29,76],[182,-30,83],[149,-31,91]]);
        }
    }
    const a=pistol?start:smg?98:heavy?117:165;
    const h=pistol?21:heavy?38:shot?28:29;
    panel(a,a+6,0,0,width,h,black);
    panel(a+5,a+13,0,0,width+1,h+1,paint);
    panel(a+13,end-25,0,0,width,h,v===2&&!pistol?light:steel);
    panel(end-31,end,0,1,width+2,h+1,black);
    // Broad planes and break lines stay readable on a phone.
    if(!pistol){
        const t=-h-1;
        face(shade,[[a+15,-width+9,t],[end-32,-width+9,t],[end-32,-width+17,t],[a+35,-width+17,t]]);
        for(let i=a+23;i<end-58;i+=13){
            face(ink,[[i,-width+10,t],[i+8,-width+10,t],[i+11,-width+15,t],[i+3,-width+15,t]]);
        }
    }
    if(shot){
        round(a-32,end-16,0,-h+1,13);
        panel(a+4,a+16,0,-h+2,13,11,paint);
    }else if(heavy){
        panel(130,258,-width+9,15,17,19,black);
        for(let i=142;i<240;i+=16)panel(i,i+9,-width+4,12,17,18,paint);
    }else if(rifle){
        panel(84,149,0,-21,11,7,black);
        panel(84,90,0,-31,4,13,steel);
    }else if(smg){
        panel(125,157,-31,19,10,15,black);
        panel(133,142,-32,19,10,16,paint);
    }
    // Side inlays and a thin warm rim catching the light from the skyline.
    face(accent,[[a+16,-width,-h+7],[end-35,-width,-h+8],[end-51,-width,-h+16],[a+16,-width,-h+13]]);
    face(gold,[[a,-width+5,-h],[end-32,-width+5,-h],[a+5,-width+10,-h]]);
    for(let i=0;i<4;i++){
        const z=end-44-i*9;
        face(ink,[[z,-width,1],[z+4,-width,1],[z-2,-width,h-5],[z-6,-width,h-5]]);
    }
    panel(end,end+5,0,3,width*.69,h*.58,black);
    for(const sign of [-1,1]){
        face(shade,[[end+5,sign*width*.55,-5],[end+5,sign*width*.37,-4],[end+5,sign*width*.4,9],[end+5,sign*width*.55,5]]);
    }
    face(accent,[[end+5,-10,0],[end+5,11,0],[end+5,7,5],[end+5,-10,5]]);
    if(scope){
        panel(173,258,0,-40,16,19,black);
        round(125,185,0,-71,32+v*4);
        round(175,265,0,-71,23);
        panel(215,234,0,-96,13,8,black);
        round(246,290,0,-71,33+v*5,true);
    }else if(heavy||id===5){
        panel(146,164,0,-h-12,15,14,black);
        panel(154,232,0,-h-27,17,6,paint);
        panel(222,247,0,-h-13,15,15,black);
    }else{
        panel(a+1,a+12,0,-h-6,5,7,black);
        if(smg){
            panel(end-95,end-55,0,-h-3,23,6,black);
            for(const side of [-1,1])panel(end-83,end-67,side*17,-h-19,4,15,black);
            panel(end-85,end-67,0,-h-36,20,4,steel);
            face('#7ee2d735',[[end-67,-13,-h-31],[end-67,13,-h-31],[end-67,13,-h-9],[end-67,-13,-h-9]]);
        }else for(const side of [-1,1]){
            panel(end-28,end-12,side*13,-h-5,7,6,black);
            panel(end-12,end-11,side*13,-h-5,2,2,paint);
        }
    }
    // Cache the sky sheen and wear on each model. Multiply only the opaque
    // coverage so the sight picture stays clean against the world.
    c.globalCompositeOperation='source-atop';
    const wash=c.createLinearGradient(92,35,74,257);
    wash.addColorStop(0,'#ffd08d33');wash.addColorStop(.47,'#8bb8ed0b');wash.addColorStop(1,'#1016285c');
    c.fillStyle=wash;c.fillRect(0,0,420,360);
    c.globalCompositeOperation='source-over';
    const bitmap=c.getImageData(0,0,image.width,image.height);
    let seed=id+1;
    for(let i=0;i<bitmap.data.length;i+=4){
        if(!bitmap.data[i+3])continue;
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const grain=(seed>>>28)-7;
        const rim=bitmap.data[i-840*4+3]===0||bitmap.data[i-1]===0;
        for(let j=i;j<i+3;j++)bitmap.data[j]+=grain+(rim?46:0);
    }
    c.putImageData(bitmap,0,0);
    return {image,x:start,y:y0+start*.55};
}
