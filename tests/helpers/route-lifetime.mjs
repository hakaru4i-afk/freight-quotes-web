// Keep intercepted real HTTP work alive until its context has drained.
export function routeLifetime(handle) {
 const pending=new Set(), failures=[];
 let closing=false, shutdown;
 const targetClosed=error=>/Target page, context or browser has been closed|Target closed|Browser context closed/i.test(String(error?.message||error));
 const routeHandler=route=>{
  const cancelled=closing;
  const task=Promise.resolve().then(()=>cancelled?route.abort('aborted'):handle(route)).catch(async error=>{
   // Only shutdown cancellation is benign. A real HTTP, hash or file error is not.
   if(!(closing&&targetClosed(error)))failures.push(error);
   try{await route.abort('failed');}catch(abortError){if(!closing&&!targetClosed(abortError))failures.push(abortError);}
  });
  pending.add(task);
  task.then(()=>pending.delete(task));
  return task;
 };
 const drain=async()=>{while(pending.size)await Promise.all([...pending]);};
 return {routeHandler,close(closeContext){
  if(!shutdown)shutdown=(async()=>{
   closing=true;
   // Do not unroute: the production-request guard must stay installed.
   try{await drain();}finally{try{await closeContext();}finally{await drain();}}
   if(failures.length)throw new AggregateError(failures,'Intercepted browser request failed: '+failures.map(e=>String(e?.message||e)).join('; ').slice(0,1000));
  })();
  return shutdown;
 }};
}
