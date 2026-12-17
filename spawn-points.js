import {W,H,map,adjacent,cell,stairs,ceiling,ledgeAt,ground} from './districts.js';
import {visible} from './sunmarket.js';

const squareDistance=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2;
const offsets=[1,-1,W,-W];
function clearFloor(x,y){
    for(const dx of [-.23,0,.23])for(const dy of [-.23,0,.23]){
        if(ledgeAt(x+dx,y+dy))return false;
    }
    return true;
}

// Look down an open lane, with breathing room on both sides of the crosshair.
function lane(x,y){
    let face=0,openness=0;
    for(let i=0;i<16;i++){
        const a=i*Math.PI/8;
        let score=0;
        for(const skew of [-.37,0,.37]){
            const dx=Math.cos(a+skew),dy=Math.sin(a+skew);
            let d=.3;
            while(d<10){
                const u=x+dx*d,v=y+dy*d;
                if(map[cell(u,v)]||ledgeAt(u,v)>.5)break;
                d+=.3;
            }
            score+=d*(skew===0?2:1);
        }
        if(score>openness){openness=score;face=a;}
    }
    return {face,openness};
}

// Only include open cells reached from the original south start, with a way out.
// Run once per map. No ray tests or weighting in the per-frame movement loop.
function sunmarketSpawns(){
    const seen=new Set([cell(30,48)]),points=[];
    for(const i of seen){
        const x=i%W+.5,y=Math.floor(i/W)+.5;
        let exits=0,cover=0;
        for(const d of offsets){
            const k=i+d;
            if(map[k]||!adjacent(i,k)||!clearFloor(k%W+.5,Math.floor(k/W)+.5)){
                cover++;
                continue;
            }
            if(map[i+2*d])cover++;
            exits++;
            seen.add(k);
        }
        if(exits>=2&&!stairs[i]&&!ceiling[i]&&!ground(x,y)&&i%3===0&&clearFloor(x,y)){
            const {face,openness}=lane(x,y);
            if(openness>=15)points.push({x,y,cover,face,openness});
        }
    }
    return points;
}
let sunmarket;
export class SpawnPoints {
    constructor(points=sunmarket??=sunmarketSpawns()){
        this.points=points;
        this.used=new Map();
        this.heat=[];
    }
    record(p,time,death=false){
        const event={x:p.x,y:p.y,at:time,death};
        // Coalesce bursts and keep memory bounded even in an unlimited match.
        if(!death&&p.burst&&time-p.burst.at<.6&&squareDistance(p,p.burst)<2)return;
        if(!death)p.burst=event;
        this.heat.push(event);
        if(this.heat.length>96)this.heat.shift();
    }
    // Adapted from Dive, SpawningManager.getSpawnPoint (MIT, solstice-licenses.md).
    choose(player,competitors,time,teams){
        this.heat=this.heat.filter(e=>time-e.at<(e.death?14:6));
        const live=competitors.filter(p=>p!==player&&p.hp>0);
        let maxScore=-Infinity,bestSpawningPoint=null;
        candidate: for(const spawningPoint of this.points){
            let closestDistance=Infinity,friend=Infinity,exposed=0;
            for(const competitor of live){
                const distance=squareDistance(spawningPoint,competitor);
                if(distance<1.44)continue candidate;
                if(teams&&competitor.team===player.team){
                    friend=Math.min(friend,distance);
                    continue;
                }
                if(distance<closestDistance)closestDistance=distance;
                if(visible(competitor,spawningPoint)){
                    const toward=(spawningPoint.x-competitor.x)*Math.cos(competitor.face)
                        +(spawningPoint.y-competitor.y)*Math.sin(competitor.face);
                    exposed+=toward>Math.sqrt(distance)*.52?600:85;
                }
            }
            let score=Math.min(closestDistance,196)*.27+(spawningPoint.cover||0)*3+(spawningPoint.openness||0)*.44+Math.random()*14-exposed;
            if(closestDistance<25)score-=900;
            if(teams){
                score+=(player.team?H-spawningPoint.y:spawningPoint.y)*.42;
                if(friend<121)score+=friend<6?-18:14;
            }
            for(const e of this.heat){
                const ds=squareDistance(e,spawningPoint);
                if(ds<64)score-=(1-ds/64)*(e.death?4:3)*((e.death?14:6)-(time-e.at));
            }
            score-=Math.max(0,15-time+(this.used.get(spawningPoint)??-Infinity))*4;
            if(spawningPoint===player.spawn)score-=75;
            if(score>maxScore){
                maxScore=score;
                bestSpawningPoint=spawningPoint;
            }
        }
        if(bestSpawningPoint)this.used.set(bestSpawningPoint,time);
        return bestSpawningPoint;
    }
}
