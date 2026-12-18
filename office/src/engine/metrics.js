// Avoid synchronizing the CPU with WebGL. Only read completed queries.
export class Metrics{
    constructor(renderer){
        const gl=this.gl=renderer.getContext();
        this.ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
        this.queries=[];
        this.ms=null;
        this.opening={frames:0,maxMs:0,over33:0};
    }
    begin(s,seconds){
        const {gl,ext,queries,opening}=this;
        if(s.ready&&!opening.done&&s.first.p>0){
            const ms=seconds*1000;
            opening.frames++;opening.maxMs=Math.max(opening.maxMs,ms);
            if(ms>33)opening.over33++;
            if(s.first.p===1)opening.done=true;
        }
        if(!ext)return;
        if(gl.getParameter(ext.GPU_DISJOINT_EXT)){
            this.dispose();this.ms=null;return;
        }
        while(queries.length&&gl.getQueryParameter(queries[0],gl.QUERY_RESULT_AVAILABLE)){
            const q=queries.shift();
            this.ms=gl.getQueryParameter(q,gl.QUERY_RESULT)*1e-6;
            gl.deleteQuery(q);
        }
        if(queries.length>=4)return;
        this.current=gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT,this.current);
    }
    end(){
        if(!this.current)return;
        this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
        this.queries.push(this.current);
        this.current=null;
    }
    get label(){return this.ms==null?'GPU —':'GPU '+this.ms.toFixed(1)+' ms';}
    dispose(){this.end();for(const q of this.queries)this.gl.deleteQuery(q);this.queries.length=0;}
}
