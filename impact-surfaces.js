import {W,H} from './districts.js';

// A read-only triangle grid built from the actual visible world. The bot
// navigation and gameplay hitscan keep using the original cover rules.
function material(v,i){
    const u=v[i+3],t=v[i+4],id=Math.floor(u);
    if(id===1){
        if(u>1.5&&t<.5)return 'metal';
        if(u<1.5&&t>.5)return 'fabric';
        return 'wood';
    }
    if(id===18)return 'wood';
    if(id===20)return 'glass';
    if(id===21||id===22)return 'metal';
    if(id===23)return 'water';
    if(id===24)return 'fabric';
    if(id===0&&Math.abs(v[i+2]-.67)<.006)return 'dirt';
    return id===17&&v[i+5]>v[i+6]*1.5?'brick':'stone';
}

export function surfaceGrid(mesh){
    const v=mesh.data,idx=mesh.indices;
    const bins=Array.from({length:W*H},()=>[]);
    // Origin, two edge vectors and a material index per triangle.
    const data=new Float32Array(idx.length/3*10),types=[];
    for(let j=0;j<idx.length;j+=3){
        const a=idx[j]*8,b=idx[j+1]*8,c=idx[j+2]*8,o=j/3*10;
        const kind=material(v,a);
        if(!types.includes(kind))types.push(kind);
        for(let i=0;i<3;i++){
            data[o+i]=v[a+i];
            data[o+3+i]=v[b+i]-v[a+i];
            data[o+6+i]=v[c+i]-v[a+i];
        }
        data[o+9]=types.indexOf(kind);
        const l=Math.max(0,Math.floor(Math.min(v[a],v[b],v[c]))),r=Math.min(W-1,Math.max(v[a],v[b],v[c]));
        const s=Math.max(0,Math.floor(Math.min(v[a+1],v[b+1],v[c+1]))),n=Math.min(H-1,Math.max(v[a+1],v[b+1],v[c+1]));
        for(let y=s;y<=n;y++)for(let x=l;x<=r;x++)bins[x+y*W].push(o);
    }
    const grid=bins.map(b=>Uint32Array.from(b));
    return (x,y,z,dx,dy,dz,max=60)=>{
        let i=Math.floor(x),j=Math.floor(y),best=max,hit=-1,sign=1;
        const sx=dx<0?-1:1,sy=dy<0?-1:1;
        const tx=1/Math.max(1e-9,Math.abs(dx)),ty=1/Math.max(1e-9,Math.abs(dy));
        let ax=tx*(dx<0?x-i:i+1-x),ay=ty*(dy<0?y-j:j+1-y);
        while(i>=0&&j>=0&&i<W&&j<H){
            for(const o of grid[i+j*W]){
                const ex=data[o+3],ey=data[o+4],ez=data[o+5],fx=data[o+6],fy=data[o+7],fz=data[o+8];
                const px=dy*fz-dz*fy,py=dz*fx-dx*fz,pz=dx*fy-dy*fx;
                const det=ex*px+ey*py+ez*pz;
                if(Math.abs(det)<1e-9)continue;
                const rx=x-data[o],ry=y-data[o+1],rz=z-data[o+2];
                const u=(rx*px+ry*py+rz*pz)/det;
                if(u<-.00001||u>1.00001)continue;
                const qx=ry*ez-rz*ey,qy=rz*ex-rx*ez,qz=rx*ey-ry*ex;
                const v=(dx*qx+dy*qy+dz*qz)/det;
                if(v<-.00001||u+v>1.00001)continue;
                const d=(fx*qx+fy*qy+fz*qz)/det;
                if(d>.002&&d<best){best=d;hit=o;sign=Math.sign(det);}
            }
            if(best<=Math.min(ax,ay))break;
            if(ax<ay){i+=sx;ax+=tx;}else{j+=sy;ay+=ty;}
        }
        if(hit<0)return null;
        const a=hit+3,b=a+3;
        const nx=data[a+1]*data[b+2]-data[a+2]*data[b+1],ny=data[a+2]*data[b]-data[a]*data[b+2],nz=data[a]*data[b+1]-data[a+1]*data[b];
        const k=sign/Math.hypot(nx,ny,nz);
        return {x:x+dx*best,y:y+dy*best,z:z+dz*best,nx:nx*k,ny:ny*k,nz:nz*k,kind:types[data[hit+9]],d:best};
    };
}
