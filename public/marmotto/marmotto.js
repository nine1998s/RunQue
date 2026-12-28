/* ARMKANGHORA Marmotto sprite runtime — no framework dependencies. */
(function (root) {
  "use strict";
  const COLS=8, ROWS=11, CW=192, CH=208;
  const STATES=Object.freeze({
    idle:{row:0,frames:6,fps:5,loop:true},
    "running-right":{row:1,frames:8,fps:10,loop:true},
    "running-left":{row:2,frames:8,fps:10,loop:true},
    waving:{row:3,frames:4,fps:5,loop:false},
    jumping:{row:4,frames:5,fps:9,loop:false},
    failed:{row:5,frames:8,fps:7,loop:false},
    waiting:{row:6,frames:6,fps:5,loop:true},
    running:{row:7,frames:6,fps:8,loop:true},
    review:{row:8,frames:6,fps:5,loop:true}
  });
  const DIRECTION_ANGLES=Object.freeze(Array.from({length:16},(_,i)=>22.5*i));
  class Marmotto {
    constructor(element, options={}) {
      if (!(element instanceof HTMLElement)) throw new TypeError("Provide a DOM element.");
      this.element=element; this.state="idle"; this.index=0; this.raf=null;
      this.motion=matchMedia("(prefers-reduced-motion: reduce)");
      this.trackHandler=null; this.destroyed=false; this.mode="state";
      element.classList.add("marmotto");
      element.style.backgroundImage='url('+JSON.stringify(options.spriteUrl||"./assets/marmotto-spritesheet.webp")+')';
      element.style.backgroundSize="800% 1100%";
      element.style.backgroundRepeat="no-repeat";
      this.onMotion=()=>this.play(this.state);
      this.motion.addEventListener?.("change",this.onMotion);
      this.play("idle");
      if(options.followPointer) this.trackPointer(options.pointerTarget||window);
    }
    frame(row,col) {
      this.element.style.backgroundPosition=(col/(COLS-1)*100)+"% "+(row/(ROWS-1)*100)+"%";
      this.element.dataset.row=String(row);this.element.dataset.column=String(col);
      return this;
    }
    stopAnimation() {if(this.raf!==null) cancelAnimationFrame(this.raf);this.raf=null;}
    neutral() {this.stopAnimation();this.mode="neutral";return this.frame(0,6);}
    play(state, opts={}) {
      const spec=STATES[state];if(!spec) throw new RangeError("Unknown state: "+state);
      this.stopAnimation(); this.state=state;this.mode="state";this.element.dataset.state=state;
      const fps=opts.fps??spec.fps, loop=opts.loop??spec.loop;
      if(!Number.isFinite(fps)||fps<=0) throw new RangeError("fps must be positive.");
      let tickStart=performance.now(), last=-1;
      if(this.motion.matches){this.neutral();return this;}
      this.frame(spec.row,0);
      const step=(now)=>{
        if(this.destroyed)return;
        const frame=Math.floor((now-tickStart)*fps/1000);
        if(!loop&&frame>=spec.frames) {
          this.raf=null;
          if(typeof opts.onEnd==="function")opts.onEnd(this);
          else this.play("idle");
          return;
        }
        const n=frame%spec.frames;
        if(n!==last){this.frame(spec.row,n);last=n;}
        this.raf=requestAnimationFrame(step);
      };
      this.raf=requestAnimationFrame(step);
      return this;
    }
    lookAt(clientX,clientY) {
      if(this.motion.matches) return this.neutral();
      const r=this.element.getBoundingClientRect();
      const dx=clientX-(r.left+r.width/2),dy=clientY-(r.top+r.height*.28);
      if(Math.hypot(dx,dy)<8)return this.neutral();
      const angle=(Math.atan2(dx,-dy)*180/Math.PI+360)%360;
      return this.lookDirection(angle);
    }
    lookDirection(deg) {
      if(!Number.isFinite(deg))throw new TypeError("Direction must be finite.");
      if(this.motion.matches) return this.neutral();
      this.stopAnimation();this.mode="look";
      const d=Math.round(((deg%360+360)%360)/22.5)%16;
      return this.frame(9+Math.floor(d/8),d%8);
    }
    trackPointer(target=window) {
      this.untrackPointer();
      this.trackTarget=target;
      this.trackHandler=(evt)=>{if(evt.pointerType==="touch")return;
        if(this.state==="idle"||this.mode==="look"||this.mode==="neutral")this.lookAt(evt.clientX,evt.clientY);
      };
      this.leaveHandler=()=>{if(this.mode==="look"||this.mode==="neutral")this.play("idle");};
      target.addEventListener("pointermove",this.trackHandler,{passive:true});
      target.addEventListener("pointerleave",this.leaveHandler);
      return this;
    }
    untrackPointer() {
      if(this.trackHandler){this.trackTarget.removeEventListener("pointermove",this.trackHandler);this.trackTarget.removeEventListener("pointerleave",this.leaveHandler);}
      this.trackHandler=null;this.leaveHandler=null;this.trackTarget=null;return this;
    }
    destroy() {this.destroyed=true;this.stopAnimation();this.untrackPointer();this.motion.removeEventListener?.("change",this.onMotion);}
  }
  Marmotto.states=STATES;Marmotto.directions=DIRECTION_ANGLES;
  root.Marmotto=Marmotto;
})(window);
