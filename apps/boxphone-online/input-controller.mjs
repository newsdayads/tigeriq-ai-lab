import {preflight,FRAME_MAX_AGE_MS} from './request-preflight.mjs';
import {validateWindowScope} from './window-scope.mjs';

// One controller per verified Owner session. No listener, credentials or OS input.
// Native adapter MUST revalidate frame, window, S7 device set and session on its
// UI dispatcher immediately before applying the typed intent, or reject it.
export function createInputController({sessionId, readContext, applyNative, clock=Date.now,
  monotonic=()=>performance.now(), maxPerSecond=8}) {
  if (typeof sessionId!=='string' || !sessionId || typeof readContext!=='function' ||
      typeof applyNative!=='function' || !Number.isSafeInteger(maxPerSecond) ||
      maxPerSecond<1 || maxPerSecond>30) throw Error('INVALID_CONTROLLER');
  let busy=false, faulted=false, closed=false, lastSequence=0, lastTick=-Infinity;
  let recent=[];
  const deny=reason=>({ok:false,reason});
  const point=p=>p && {x:p.x,y:p.y};
  return {
    close(){closed=true;},
    nextSequence(){return lastSequence+1;},
    async submit(raw){
      if (closed || faulted) return deny('CONTROLLER_STOPPED');
      if (busy) return deny('CONTROLLER_BUSY');
      busy=true;
      try {
        if (!raw || typeof raw!=='object') return deny('INVALID_REQUEST');
        const request={frameId:raw.frameId,sequence:raw.sequence,action:raw.action,
          point:point(raw.point),end:point(raw.end),delta:raw.delta,durationMs:raw.durationMs};
        const c=readContext();
        if (c?.session?.id!==sessionId) return deny('SESSION_DENIED');
        const policy=preflight(request,{...c,lastSequence},clock());
        if(!policy.ok) return policy;
        const {expectedWindow,observedWindow}=c;
        if(expectedWindow?.frameId!==request.frameId || observedWindow?.frameId!==request.frameId)
          return deny('STALE_FRAME');
        const scope=validateWindowScope(expectedWindow,observedWindow,request.point);
        if(!scope.ok) return scope;
        if(expectedWindow.width!==observedWindow.width || expectedWindow.height!==observedWindow.height)
          return deny('CLIENT_RESIZED');
        if(request.action==='swipe'){
          const end=validateWindowScope(expectedWindow,observedWindow,request.end);
          if(!end.ok) return end;
          if(!Number.isSafeInteger(request.durationMs)||request.durationMs<80||request.durationMs>1500)
            return deny('INVALID_DURATION');
        }
        if(request.action==='scroll'&&(!Number.isSafeInteger(request.delta)||request.delta===0||Math.abs(request.delta)>8))
          return deny('INVALID_SCROLL');
        const t=monotonic();
        if(!Number.isFinite(t)||t<lastTick){faulted=true;return deny('CLOCK_INVALID');}
        lastTick=t;
        recent=recent.filter(x=>t-x<1000);
        if(recent.length>=maxPerSecond) return deny('RATE_LIMITED');
        recent.push(t);
        lastSequence=request.sequence; // Consume before calling the adapter, even on failure.
        const intent={sessionId,frameId:request.frameId,sequence:lastSequence,
          action:request.action,point:request.point,
          ...(request.action==='swipe'?{end:request.end,durationMs:request.durationMs}:{}),
          ...(request.action==='scroll'?{delta:request.delta}:{}),
          window:{hwnd:expectedWindow.hwnd,pid:expectedWindow.pid,
            processStartId:expectedWindow.processStartId,generation:expectedWindow.generation,
            frameId:expectedWindow.frameId,width:observedWindow.width,height:observedWindow.height},
          deviceIds:[...c.currentDeviceIds],expiresAt:Math.min(c.session.expiresAt,c.frame.capturedAt+FRAME_MAX_AGE_MS)};
        let ack;
        try{ack=await applyNative(intent);}catch{faulted=true;return deny('NATIVE_OUTCOME_UNKNOWN');}
        if(ack?.sequence!==intent.sequence || ack?.frameId!==intent.frameId ||
           !['applied','rejected'].includes(ack?.outcome)){
          faulted=true;return deny('NATIVE_OUTCOME_UNKNOWN');
        }
        if(ack.outcome==='rejected') return deny('NATIVE_REJECTED');
        return {ok:true,sequence:lastSequence,receipt:'NATIVE_ACK_ONLY'};
      }catch{return deny('CONTEXT_UNAVAILABLE');}
      finally{busy=false;}
    }
  };
}
