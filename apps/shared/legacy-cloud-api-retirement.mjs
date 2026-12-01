// Owner 2026-12-01: archive failed/expired legacy cloud API roster NV11-NV20.
// Do not re-enable automatically; new provider cohort requires explicit fresh acceptance.
// Existing DB rows, event/job history, model definitions and protected credentials are retained.
export const RETIRED_CLOUD_API_IDS=Object.freeze(['NV11','NV12','NV13','NV14','NV15','NV16','NV17','NV18','NV19','NV20']);
export function isRetiredCloudApi(id){return RETIRED_CLOUD_API_IDS.includes(String(id||'').toUpperCase());}
export function activeCloudApiRoster(rows=[]){return rows.filter(r=>!isRetiredCloudApi(r?.employee_id||r?.id));}
// Disable only idle rows, under the same row-lock boundary as shared lease
// acquisition. Never clear a running job, revoke a credential or delete history.
export async function retireIdleCloudApiResources(db){
 const client=await db.connect();
 try{
  await client.query('begin');
  const locked=await client.query("select resource_id,current_job_id from tigeriq_ai_resources where enabled=true and employee_id=any($1::text[]) order by resource_id for update",[RETIRED_CLOUD_API_IDS]);
  const changed=[];
  for(const row of locked.rows){
   if(row.current_job_id)continue;
   const result=await client.query("update tigeriq_ai_resources r set enabled=false,updated_at=now() where resource_id=$1 and enabled=true and current_job_id is null and not exists(select 1 from tigeriq_ai_resource_leases l where l.resource_id=r.resource_id and l.lease_until>now()) returning resource_id,employee_id",[row.resource_id]);
   changed.push(...result.rows);
  }
  await client.query('commit');
  return changed;
 }catch(error){await client.query('rollback').catch(()=>{});throw error;}finally{client.release();}
}
