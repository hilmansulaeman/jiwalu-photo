import {useState,useEffect,useCallback} from 'react';
import {backendRequest} from './backendApi.js';
import {fetchCompleteReportRows} from './adminReportScope.js';

export async function readReportSource(source,token,signal,query='') {
  if (!['payments','sessions'].includes(source))throw new Error('Sumber tidak tersedia.');
  return fetchCompleteReportRows((page,pageSize)=>{
    const params=new URLSearchParams({page:String(page),pageSize:String(pageSize)});
    if(source==='sessions'&&query)params.set('q',query);
    return backendRequest('/api/admin/'+source+'?'+params,token,{signal,cache:'no-store'});
  },{signal}).then(rows=>rows.map(r=>source==='sessions'?{id:r.id,shortCode:r.shortCode}:{
    id:r.id,sessionId:r.sessionId,createdAt:r.createdAt,updatedAt:r.updatedAt,amount:r.amount,
    currency:r.currency,status:r.status,provider:r.provider,
  }));
}
export function useAdminReportRows(active,token,source,query=''){
  const [refresh,setRefresh]=useState(0),[snapshot,setSnapshot]=useState(null);
  const retry=useCallback(()=>setRefresh(n=>n+1),[]);
  useEffect(()=>{
    setSnapshot(null);
    if(!active||!token)return;
    const c=new AbortController();
    readReportSource(source,token,c.signal,query)
      .then(rows=>{if(!c.signal.aborted)setSnapshot({token,source,query,refresh,rows,asOf:new Date()});})
      .catch(()=>{if(!c.signal.aborted)setSnapshot({token,source,query,refresh,failed:true});});
    return ()=>c.abort();
  },[active,token,source,query,refresh]);
  const current=active && token && snapshot?.token===token && snapshot?.source===source &&
    snapshot?.query===query && snapshot?.refresh===refresh ? snapshot : null;
  return {rows:current?.rows,asOf:current?.asOf,failed:!!current?.failed,loading:!!active&&!current,retry};
}
