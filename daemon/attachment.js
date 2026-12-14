'use strict';

function frontendUrl(value,origin) {
    try {
        const u = new URL(value);
        if (u.username || u.password || u.origin!==origin) return null;
        if (['https:', 'http:'].includes(u.protocol) && u.hostname==='127.0.0.1' && u.port) return u;
    } catch {}
    return null;
}
function trustedDocument(value,origin) {
    const u=frontendUrl(value,origin);
    return !!u && (u.pathname==='/' || /^\/c\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/?$/i.test(u.pathname) ||
        /^\/customizations(?:\/[a-z0-9-]+)*\/?$/.test(u.pathname));
}
function trustedTarget(target,port,origins) {
    if (!target || target.type!=='page' || !/^[a-zA-Z0-9-]{1,100}$/.test(target.id)) return false;
    try {
        const debuggerUrl = new URL(target.webSocketDebuggerUrl);
        if (debuggerUrl.href!=='ws://127.0.0.1:'+port+'/devtools/page/'+target.id) return false;
        return [...origins].some(origin=>trustedDocument(target.url,origin));
    } catch {return false;}
}

function attach({target,origin,source,dispatch,save,onClose,log,WebSocketImpl=globalThis.WebSocket}) {
    const ws = new WebSocketImpl(target.webSocketDebuggerUrl);
    const pending = new Map(), contexts = new Map();
    let nextId=0, frame=null, active=null, done=false, booting=false, removing;
    const deadline = setTimeout(()=>close(),6000);
    function send(method,params={}) {
        return new Promise((resolve,reject)=>{
            if (ws.readyState!==1 || done) return reject(Error('Connection unavailable'));
            const id=++nextId;
            const timer=setTimeout(()=>{pending.delete(id);reject(Error('Desktop request timed out'));},4500);
            pending.set(id,{resolve,reject,timer});
            try {ws.send(JSON.stringify({id,method,params}));}
            catch(e) {clearTimeout(timer);pending.delete(id);reject(e);}
        });
    }
    function current(ctx) {
        return ctx && !done && contexts.get(ctx.id)===ctx && ctx.auxData.frameId===frame?.id &&
            trustedDocument(frame.url,origin) && ctx.origin===origin;
    }
    function evaluate(ctx,expression) {
        if (!current(ctx)) return Promise.reject(Error('Page changed'));
        return send('Runtime.evaluate',{uniqueContextId:ctx.uniqueId,expression,awaitPromise:false}).then(result=>{
            if (result.exceptionDetails) throw Error('Theme code could not run in this document');
            return result;
        });
    }
    async function reconcile() {
        if (booting || done || removing) return;
        if (!current(active)) active=null;
        const ctx=[...contexts.values()].find(current);
        if (!ctx || active===ctx) return;
        booting=true;
        try {
            for (const name of ['agyBridgeCall','agySaveThemeConfig']) {
                if (!current(ctx)) return;
                await send('Runtime.addBinding',{name,executionContextId:ctx.id});
            }
            if (!current(ctx)) return;
            active=ctx;
            await inject();
            log('Theme attached to a verified desktop window.');
        } catch(e) {active=null;log(e.message);close();}
        finally {
            booting=false;
            if (!done && !active && !current(ctx)) void reconcile();
        }
    }
    async function inject() {
        if (!current(active) || removing) return;
        const script = source();
        if (script) await evaluate(active,script);
    }
    function close() {
        if (done) return;
        done=true;
        clearTimeout(deadline);
        for(const p of pending.values()) {clearTimeout(p.timer);p.reject(Error('Connection closed'));}
        pending.clear();contexts.clear();active=null;
        try {ws.close();} catch {}
        onClose();
    }
    function remove() {
        if (removing) return removing;
        const ctx=active;
        removing=(async()=>{
            try {
                if (current(ctx)) await evaluate(ctx,'window.__ANTIGRAVITY_REMOVE_CUSTOM_THEME__?.()');
                if (current(ctx)) await Promise.allSettled(['agyBridgeCall','agySaveThemeConfig'].map(name=>send('Runtime.removeBinding',{name})));
            } finally {close();}
        })();
        return removing;
    }
    ws.addEventListener('open',async()=>{
        try {
            await send('Page.enable');
            const tree=await send('Page.getFrameTree');
            frame=tree.frameTree.frame;
            if (!trustedDocument(frame.url,origin)) return close();
            await send('Runtime.enable');
            clearTimeout(deadline);
            await reconcile();
        } catch {close();}
    });
    ws.addEventListener('message',async event=>{
        let msg;
        try {msg=JSON.parse(String(event.data));} catch {return;}
        const p=pending.get(msg.id);
        if (p) {
            pending.delete(msg.id);clearTimeout(p.timer);
            if (msg.error) p.reject(Error('Desktop rejected '+(msg.error.message || 'request')));
            else p.resolve(msg.result);
            return;
        }
        const data=msg.params || {};
        switch(msg.method) {
            case 'Page.frameNavigated':
                if (!data.frame.parentId) {
                    active=null;frame=data.frame;
                    if (!trustedDocument(frame.url,origin)) return close();
                    await reconcile();
                }
                break;
            case 'Page.navigatedWithinDocument':
                if (frame?.id===data.frameId) {
                    if (trustedDocument(data.url,origin)) frame={...frame,url:data.url};
                    // This navigation preserves the verified context. Keep its previous URL
                    // only for teardown and block the bridge while that teardown runs.
                    else if (frontendUrl(data.url,origin)) await remove().catch(e=>log(e.message));
                    else close();
                }
                break;
            case 'Runtime.executionContextCreated': {
                const ctx=data.context;
                if (ctx.auxData?.isDefault && ctx.auxData.frameId===frame?.id && ctx.uniqueId && ctx.origin===origin) contexts.set(ctx.id,ctx);
                await reconcile();break;
            }
            case 'Runtime.executionContextsCleared':
                contexts.clear();active=null;break;
            case 'Runtime.executionContextDestroyed':
                contexts.delete(data.executionContextId);
                if (active?.id===data.executionContextId) active=null;
                break;
            case 'Runtime.bindingCalled': {
                const ctx=active;
                if (removing || !current(ctx) || data.executionContextId!==ctx.id || typeof data.payload!=='string') return;
                try {
                    if (data.name==='agySaveThemeConfig' && data.payload.length<=32*1024*1024) return save(JSON.parse(data.payload));
                    if (data.name!=='agyBridgeCall' || data.payload.length>380000) return;
                    const req=JSON.parse(data.payload);
                    if (typeof req.reqId!=='string' || !/^[\w-]{1,80}$/.test(req.reqId)) return;
                    let body;
                    try {body=await dispatch(req.path,req.data);}
                    catch(e) {body={ok:false,error:e.message};}
                    if (!removing && current(ctx) && ctx===active) await evaluate(ctx,'window.__AGY_BRIDGE_RESOLVE__?.('+JSON.stringify(req.reqId)+','+JSON.stringify(JSON.stringify(body))+')');
                } catch(e) {log('Theme request: '+e.message);}
                break;
            }
        }
    });
    ws.addEventListener('close',close);
    ws.addEventListener('error',close);
    return {
        origin,close,reinject:inject,remove,
        sync:cfg=>!removing && current(active)?evaluate(active,'window.__ANTIGRAVITY_SYNC_EXTERNAL_CONFIG__?.('+JSON.stringify(cfg)+')'):Promise.resolve(),
    };
}

module.exports={trustedDocument,trustedTarget,attach};
