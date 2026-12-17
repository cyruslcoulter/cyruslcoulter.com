import {surfaceGrid} from './impact-surfaces.js';
import {casings,effectPass} from './armory-render.js';
import {preferences as pref} from './armory-settings.js';
import {gear} from './weapons.js';
import {W,H,map,ceiling,sites,roofs,groundAt,stairs,cell,ground} from './districts.js';
import {eye,dist} from './sunmarket.js';
import {Mesh,architecture,paintings} from './market-art.js';
import {operator} from './squads.js';
import {vertex,distant,fragment,shadowVertex,shadowFragment} from './market-light.js';

import {droppedGun} from './world-weapons.js';
export {droppedGun};

function sheet(images){
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=2048;
    const c=canvas.getContext('2d');
    images.forEach((img,i)=>c.drawImage(img,i%2*1024,(i>>1)*1024));
    return canvas;
}

function ambientMap(){
    const mask=document.createElement('canvas');
    mask.width=mask.height=1024;
    const c=mask.getContext('2d');
    c.scale(1024/W,1024/H);
    c.fillStyle='white';c.fillRect(0,0,W,H);
    for(let i=0;i<map.length;i++){
        if(!map[i]&&!ceiling[i])continue;
        c.fillStyle=map[i]?'#161616':'#929292';
        c.fillRect(i%W,i/W|0,1.02,1.02);
    }
    const result=mask.cloneNode(),out=result.getContext('2d');
    out.filter='blur(12px)';out.drawImage(mask,0,0);
    out.filter='blur(3px)';out.globalAlpha=.56;out.drawImage(mask,0,0);
    return result;
}

// Bin triangles once. The main pass draws near cells first to take advantage
// of early depth rejection. Only the static light pass needs the whole city.
function sectors(m){
    const groups=new Map(),v=m.data,indices=m.indices;
    for(let i=0;i<indices.length;i+=3){
        const a=indices[i]*8,b=indices[i+1]*8,c=indices[i+2]*8;
        const x=Math.floor((v[a]+v[b]+v[c])/12)*4+2,y=Math.floor((v[a+1]+v[b+1]+v[c+1])/12)*4+2;
        const key=100*x+y;
        if(!groups.has(key))groups.set(key,{x,y,list:[],radius:0,top:0});
        const g=groups.get(key);
        g.list.push(indices[i],indices[i+1],indices[i+2]);
        for(let j=0;j<3;j++){
            const k=indices[i+j]*8;
            g.top=Math.max(g.top,v[k+2]);
            g.radius=Math.max(g.radius,(v[k]-x)**2+(v[k+1]-y)**2);
        }
    }
    let offset=0;
    const sorted=new Uint32Array(indices.length);
    const chunks=[];
    for(const {x,y,list,radius,top} of groups.values()){
        chunks.push({x,y,top,offset:offset*4,count:list.length,r:Math.sqrt(radius)+.01});
        sorted.set(list,offset);
        offset+=list.length;
    }
    return {sorted,chunks};
}

// Conservative horizontal occlusion. A bin must be fully covered by a
// solid building, closer than the nearest possible point in the chunk,
// and tall enough to hide its highest vertex. High flight sees over roofs.
function visibility(){
    const walls=[];
    for(let i=0;i<map.length;i++){
        if(map[i]!==1)continue;
        if([i-1,i+1,i-W,i+W].every(k=>map[k]===1&&roofs[k]>=roofs[i]))continue;
        walls.push({x:i%W,y:i/W|0,top:roofs[i]});
    }
    const depths=new Float32Array(384),heights=new Float32Array(384);
    return (p,dx,dy,fov,chunks,angle)=>{
        const h=eye(p),margin=Math.hypot(fov,1),lift=Math.abs(Math.sin(angle))*12;
        depths.fill(Infinity);
        for(const wall of walls){
            const x=wall.x-p.x,y=wall.y-p.y;
            const d=x*dx+y*dy,side=y*dx-x*dy;
            if(wall.top<=h||d<1.5||d>28||Math.abs(side)>1.5*d+3)continue;
            const a=side/d,b=(side-dy)/(d+dx),c=(side+dx)/(d+dy),e=(side+dx-dy)/(d+dx+dy);
            const lo=Math.max(0,Math.ceil(192+128*Math.min(a,b,c,e)));
            const hi=Math.min(384,Math.floor(192+128*Math.max(a,b,c,e)));
            const far=d+Math.max(0,dx)+Math.max(0,dy);
            for(let i=lo;i<hi;i++){
                if(depths[i]<=far)continue;
                depths[i]=far;
                heights[i]=(wall.top-h)/far;
            }
        }
        for(const b of chunks){
            const x=b.x-p.x,y=b.y-p.y;
            const d=x*dx+y*dy,side=y*dx-x*dy;
            b.distance=x*x+y*y;
            b.visible=Math.abs(side)<Math.max(d*Math.cos(angle),d)*fov+margin*b.r+lift;
            const near=d-b.r;
            if(!b.visible||near<1||b.distance<49)continue;
            const r=1.81*b.r;
            const lo=Math.floor(192+128*(side-r)/d),hi=Math.ceil(192+128*(side+r)/d);
            if(lo<0||hi>384)continue;
            const top=(b.top-h+.03)/near;
            b.visible=false;
            for(let i=lo;i<hi;i++)if(near<=depths[i]||top>=heights[i]){b.visible=true;break;}
        }
    };
}

export function scenery(el,bazaar,maps,models,powder){
    const gl=el.getContext('webgl',{alpha:true,antialias:false,powerPreference:'high-performance'});
    if(!gl||!gl.getExtension('OES_standard_derivatives')||!gl.getExtension('OES_element_index_uint'))
        throw Error('WebGL is unavailable. Enable hardware acceleration in your browser.');
    gl.getExtension('EXT_shader_texture_lod');
    function link(v,f){
        const program=gl.createProgram();
        for(const [type,source] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
            const shader=gl.createShader(type);
            gl.shaderSource(shader,source);gl.compileShader(shader);
            if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
            gl.attachShader(program,shader);
            gl.deleteShader(shader);
        }
        for(const [i,name] of ['pos','uv','shade'].entries())gl.bindAttribLocation(program,i,name);
        gl.linkProgram(program);
        if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
        return program;
    }
    const lit=link(vertex,fragment),shadow=link(shadowVertex,shadowFragment);
    const contact=link(vertex,`
        precision mediump float;
        varying vec2 tex;
        varying vec3 color;
        void main(){
            vec2 r=(tex-vec2(.875))*8.;
            float a=(1.-smoothstep(.03,1.,dot(r,r)))*.65*color.r;
            gl_FragColor=vec4(vec3(.058,.041,.095)*a,a);
        }`);
    const contactUniform=k=>gl.getUniformLocation(contact,k);
    const footEye=contactUniform('origin'),footAim=contactUniform('aim'),footTilt=contactUniform('tilt'),footFocal=contactUniform('focal');
    // The immutable buffers retain the mesh after the upload.
    const fixed=new Mesh(2600000,true),moving=new Mesh(960000);
    architecture(fixed,models);
    const trace=surfaceGrid(fixed);
    const {sorted,chunks}=sectors(fixed),cull=visibility();
    const buildings=gl.createBuffer(),actors=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buildings);
    gl.bufferData(gl.ARRAY_BUFFER,fixed.data.subarray(0,fixed.n),gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,sorted,gl.STATIC_DRAW);
    const count=sorted.length;
    fixed.data=fixed.indices=null;
    gl.useProgram(lit);
    const far=link(vertex,distant);
    gl.useProgram(far);
    const farUniform=name=>gl.getUniformLocation(far,name);
    const farEye=farUniform('origin'),farAim=farUniform('aim'),farTilt=farUniform('tilt'),farFocal=farUniform('focal');
    for(const [name,slot] of [['atlas',0],['props',1],['baseMap',2],['city',5]])gl.uniform1i(farUniform(name),slot);
    gl.useProgram(lit);
    gl.enable(gl.DEPTH_TEST);
    for(let i=0;i<3;i++)gl.enableVertexAttribArray(i);
    const uniform=name=>gl.getUniformLocation(lit,name);
    const atlasView=gl.getUniformLocation(shadow,'atlasView');
    const origin=uniform('origin'),aim=uniform('aim'),focal=uniform('focal'),tilt=uniform('tilt');
    const localView=uniform('localView'),clock=uniform('clock'),actor=uniform('actor');
    function upload(name,index,img){
        gl.activeTexture(gl.TEXTURE0+index);
        gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        const ext=gl.getExtension('EXT_texture_filter_anisotropic');
        if(ext&&index<4)gl.texParameterf(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT,
            Math.min(2,gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.uniform1i(uniform(name),index);
    }
    upload('atlas',0,paintings());
    upload('props',1,bazaar);
    upload('baseMap',2,sheet(maps.slice(0,4)));
    upload('normalMap',3,sheet(maps.slice(4)));
    upload('occlusion',4,ambientMap());

    function lightTarget(name,slot,size){
        gl.uniform1i(uniform(name),slot);
        gl.activeTexture(gl.TEXTURE0+slot);
        const tex=gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D,tex);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        const target=gl.createFramebuffer(),depth=gl.createRenderbuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER,target);
        gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
        gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,size,size);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('WebGL shadow buffer unavailable.');
        return {target,depth,size};
    }
    function lightPass(buffer,x,y,width){
        gl.bindFramebuffer(gl.FRAMEBUFFER,buffer.target);
        gl.viewport(0,0,buffer.size,buffer.size);
        gl.useProgram(shadow);
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform3f(atlasView,x,y,1/width);
    }
    function bind(buffer,data){
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
        if(data)gl.bufferData(gl.ARRAY_BUFFER,data,gl.STREAM_DRAW);
        gl.vertexAttribPointer(0,3,gl.FLOAT,false,32,0);
        gl.vertexAttribPointer(1,2,gl.FLOAT,false,32,12);
        gl.vertexAttribPointer(2,3,gl.FLOAT,false,32,20);
    }
    const city=lightTarget('city',5,2048),local=lightTarget('actors',6,1024);
    bind(buildings);
    lightPass(city,0,0,72);
    gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
    gl.deleteFramebuffer(city.target);
    gl.deleteRenderbuffer(city.depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    const pass=effectPass(gl,link,vertex,gl.createBuffer(),bind,powder);
    const flare=uniform('flare'),extraLight=uniform('extraLight');
    function draw(game,face,fov,time,shake=0){
        const p=game.view,angle=Math.atan(p.pitch||0)+shake;
        const dx=Math.cos(face),dy=Math.sin(face);
        const m=moving;
        m.n=0;
        const actorMargin=3+Math.abs(Math.sin(angle))*12;
        for(const b of game.units){
            const x=b.x-p.x,y=b.y-p.y,forward=x*dx+y*dy;
            if(b===p||forward< -2)continue;
            // Keep nearby shadow casters. Avoid building distant, off-screen
            // character meshes as the deathmatch population grows.
            if((Math.abs(x)>18||Math.abs(y)>18)&&Math.abs(y*dx-x*dy)>forward*fov+actorMargin)continue;
            const distanceSquared=x*x+y*y;
            if(b===game.me&&distanceSquared<.24**2&&time-b.fallAt<.2)continue;
            operator(m,b,time,distanceSquared<64);
            if(b.hp){
                const z=eye(b)+.36;
                if(b.safeUntil>game.t)m.ring(b.x,b.y,z+.105,0,.083,.035,0x9ddaff,8,22);
                m.ring(b.x,b.y,z,0,.049,.063,b.team===game.team?0x69ffdc:0xff5256,4,22);
            }
        }
        for(const item of game.ground.items){
            const x=item.x-p.x,y=item.y-p.y,forward=x*dx+y*dy;
            if(item.kind!=='gun'||forward<-.5||Math.abs(y*dx-x*dy)>forward*fov+actorMargin)continue;
            if(x*x+y*y<(item.rare?900:225))droppedGun(m,item,time);
        }
        const castCount=m.n/8;
        if(game.effects)casings(m,game.effects,time,p);
        if(!game.dm)for(const s of sites){
            const glow=game.lit===s?0xff5323:0xffc451;
            m.ring(s.x,s.y,.016,.41,.29,.23,0x563048,8);
            m.ring(s.x,s.y,.246,.33,.33,.045,glow,8);
            const z=.78+.038*Math.sin(time*2);
            m.ring(s.x,s.y,z-.42,0,.29,.42,glow,6,22);
            m.ring(s.x,s.y,z,.29,0,.42,0xffe8a4,6,22);
        }
        if(game.cloud&&dist(game.cloud,p)>1.52){
            for(let i=0;i<16;i++){
                const a=i*2.4;
                m.ring(game.cloud.x+Math.sin(a)*.99,game.cloud.y+Math.cos(a)*.99,game.cloud.z,.68,.46,1.73+.21*Math.cos(a+time),0xdbbada,7);
            }
        }
        // Close contact remains visible under cover where the sun is blocked.
        const solid=m.n/8;
        for(const b of game.units){
            if(b===p||dist(p,b)>10)continue;
            const height=groundAt(b)+(b.perch||0);
            const radius=b.hp?.31:.52;
            const strength=Math.round(201/(1+b.jump*4));
            m.flat(b.x-radius,b.y-radius,height+.021,radius*2,radius*2,strength<<16);
        }
        for(const item of game.ground.items){
            if(item.kind!=='gun'||dist(p,item)>10)continue;
            const size=gear[item.id].slot===1?.115:.25;
            m.flat(item.x-size,item.y-size,item.z+.019,size*2,size*2,0xac0000);
        }
        const lx=Math.round(p.x*8)/8-12,ly=Math.round(p.y*8)/8-12;
        bind(actors,m.data.subarray(0,m.n));
        lightPass(local,lx,ly,24);
        gl.drawArrays(gl.TRIANGLES,0,castCount);
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        gl.useProgram(lit);
        gl.viewport(0,0,el.width,el.height);
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform3f(origin,p.x,p.y,eye(p));
        gl.uniform2f(localView,lx,ly);
        gl.uniform2f(aim,dx,dy);
        gl.uniform2f(tilt,Math.cos(angle),Math.sin(angle));
        gl.uniform2f(focal,1/fov,el.width/(el.height*fov));
        gl.uniform1f(clock,time);
        gl.uniform4f(flare,0,0,0,0);
        gl.uniform4f(extraLight,0,0,0,0);
        let lights=0;
        if(pref.lighting&&game.effects){
            const bursts=game.effects.bursts;
            for(let i=bursts.length-1;i>=0&&lights<2;i--){
                const b=bursts[i],age=time-b.t;
                if(age>.085)break;
                const gain=b.power*pref.intensity*(pref.reduced?.006:.026)*(1-age/.085);
                if(gain>0)gl.uniform4f(lights++?extraLight:flare,b.x,b.y,b.z,gain);
            }
        }
        if(lights<2)for(const item of game.ground.items){
            if(item.rare&&dist(item,p)<10){
                gl.uniform4f(extraLight,item.x,item.y,item.z+.12,.66+.28*Math.sin(time*3.4));
                break;
            }
        }
        gl.uniform1f(actor,1);
        gl.drawArrays(gl.TRIANGLES,0,solid);
        gl.uniform1f(actor,0);
        bind(buildings);
        cull(p,dx,dy,fov,chunks,angle);
        chunks.sort((a,b)=>a.distance-b.distance);
        let close=true;
        for(const b of chunks){
            if(!b.visible)continue;
            if(close&&b.distance>100){
                gl.useProgram(far);
                gl.uniform3f(farEye,p.x,p.y,eye(p));
                gl.uniform2f(farAim,dx,dy);
                gl.uniform2f(farTilt,Math.cos(angle),Math.sin(angle));
                gl.uniform2f(farFocal,1/fov,el.width/(el.height*fov));
                close=false;
            }
            gl.drawElements(gl.TRIANGLES,b.count,gl.UNSIGNED_INT,b.offset);
        }
        if(m.n/8>solid){
            gl.useProgram(contact);
            gl.uniform3f(footEye,p.x,p.y,eye(p));
            gl.uniform2f(footAim,dx,dy);
            gl.uniform2f(footTilt,Math.cos(angle),Math.sin(angle));
            gl.uniform2f(footFocal,1/fov,el.width/(el.height*fov));
            bind(actors);
            gl.enable(gl.BLEND);
            gl.depthMask(false);
            gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
            gl.drawArrays(gl.TRIANGLES,solid,m.n/8-solid);
            gl.depthMask(true);
            gl.disable(gl.BLEND);
        }
        if(game.effects)pass(m,game.effects,p,time,dx,dy,angle,fov,el.width/el.height);
    }
    draw.trace=trace;
    return draw;
}
