import {setTimeout as delay} from 'node:timers/promises';
import {requireCheck} from './locked-release.mjs';

const base='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-owner-467-runner-dispatch-qa';
const endpoints=Object.freeze({
  reserve:{path:'/reserve',audience:'freight-owner-467-runner-reserve',type:'application/zip'},
  ack:{path:'/ack',audience:'freight-owner-467-runner-ack',type:'application/json'},
  eligible:{path:'/eligible',audience:'freight-owner-467-bot-sink',type:'application/json'},
  finalize:{path:'/finalize',audience:'freight-owner-467-runner-finalize',type:'application/zip'}
});
const positive=value=>Number.isSafeInteger(value)&&value>0;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sha256=/^[a-f0-9]{64}$/;
const decimal=/^[1-9][0-9]{0,15}$/;
const opaqueNonce=/^[A-Za-z0-9_-]{22,128}$/;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const limit=4096;
const pendingAckDelaysMs=[2000,8000];
const check=(condition,code)=>requireCheck(condition,'OWNER_467_STAGE_HTTPS_'+code);
const exactFields=(value,keys)=>value&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&
  keys.every(key=>Object.hasOwn(value,key));
const boundedBytes=(value,max)=>value instanceof Uint8Array&&value.byteLength>0&&value.byteLength<=max;

function requirePurpose(token,audience){
  check(typeof token==='string'&&token.length<=16000&&jwt.test(token),'OIDC_UNVERIFIED');
  let claims;
  try{
    const encoded=token.split('.')[1];
    const bytes=Buffer.from(encoded,'base64url');
    check(bytes.toString('base64url')===encoded,'OIDC_UNVERIFIED');
    claims=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }catch{throw Error('OWNER_467_STAGE_HTTPS_OIDC_UNVERIFIED');}
  // Routing check only. The Staging verifier authenticates signed OIDC claims.
  check(claims?.aud===audience,'OIDC_PURPOSE_UNVERIFIED');
}

async function boundedJson(response,status=200){
  check(response?.status===status,'HTTP_UNVERIFIED');
  check(response.body&&/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(response.headers.get('content-type')??''),
    'CONTENT_TYPE_UNVERIFIED');
  const size=response.headers.get('content-length');
  check(size===null||(/^[1-9][0-9]{0,3}$/.test(size)&&Number(size)<=limit),'RESPONSE_LIMIT');
  const chunks=[];
  let length=0;
  try{
    for await(const chunk of response.body){
      length+=chunk.byteLength;
      check(length<=limit,'RESPONSE_LIMIT');
      chunks.push(chunk);
    }
  }catch(error){
    if(error?.message==='OWNER_467_STAGE_HTTPS_RESPONSE_LIMIT')throw error;
    throw Error('OWNER_467_STAGE_HTTPS_RESPONSE_UNVERIFIED');
  }
  let value;
  try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,length)));}
  catch{throw Error('OWNER_467_STAGE_HTTPS_JSON_UNVERIFIED');}
  check(value&&typeof value==='object'&&!Array.isArray(value),'RESPONSE_UNVERIFIED');
  return value;
}

// These callbacks implement the launcher and sink transport contracts. The
// launcher and sink independently verify their corresponding receipt fields.
export function createOwner467RunnerStageAdapters(fetcher=fetch,wait=delay){
  check(typeof fetcher==='function'&&typeof wait==='function','CONFIGURATION_UNVERIFIED');

  async function post(action,token,body,headers={}){
    const endpoint=endpoints[action];
    requirePurpose(token,endpoint.audience);
    let response;
    try{
      response=await fetcher(base+endpoint.path,{method:'POST',redirect:'error',cache:'no-store',
        signal:AbortSignal.timeout(75000),
        headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':endpoint.type,...headers},body});
    }catch{throw Error('OWNER_467_STAGE_HTTPS_TRANSPORT_UNVERIFIED');}
    if(action==='eligible'&&response?.status===409){
      const error=await boundedJson(response,409);
      check(exactFields(error,['error'])&&error.error==='RUNNER_ACK_PENDING','HTTP_UNVERIFIED');
      throw Error('OWNER_467_STAGE_HTTPS_ACK_PENDING');
    }
    return boundedJson(response);
  }

  return Object.freeze({
    reserve(input){
      check(exactFields(input,['oidcToken','sourceRunId','artifactId','archiveBytes'])&&positive(input.sourceRunId)&&
        positive(input.artifactId)&&boundedBytes(input.archiveBytes,65536),'RESERVE_REQUEST_UNVERIFIED');
      return post('reserve',input.oidcToken,new Uint8Array(input.archiveBytes),
        {'X-FQ-Source-Run-Id':String(input.sourceRunId),'X-FQ-Artifact-Id':String(input.artifactId)});
    },
    acknowledge(input){
      check(exactFields(input,['oidcToken','nonce','requestDigest','dispatchKey','epoch','githubStatus',
        'postedAtMs','acknowledgedAtMs','githubResponseBytes'])&&typeof input.nonce==='string'&&uuid.test(input.nonce)&&
        typeof input.requestDigest==='string'&&sha256.test(input.requestDigest)&&typeof input.dispatchKey==='string'&&
        uuid.test(input.dispatchKey)&&typeof input.epoch==='string'&&decimal.test(input.epoch)&&input.githubStatus===200&&
        positive(input.postedAtMs)&&positive(input.acknowledgedAtMs)&&input.acknowledgedAtMs>=input.postedAtMs&&
        input.acknowledgedAtMs-input.postedAtMs<=10000&&boundedBytes(input.githubResponseBytes,4096),'ACK_REQUEST_UNVERIFIED');
      const {nonce,requestDigest,dispatchKey,epoch,githubStatus,postedAtMs,acknowledgedAtMs}=input;
      const githubResponseBase64=Buffer.from(input.githubResponseBytes).toString('base64');
      return post('ack',input.oidcToken,
        JSON.stringify({nonce,requestDigest,dispatchKey,epoch,githubStatus,postedAtMs,acknowledgedAtMs,githubResponseBase64}));
    },
    async readEligibility(input){
      check(exactFields(input,['oidcToken','nonce','launcherRunId','sinkRunId'])&&typeof input.nonce==='string'&&
        opaqueNonce.test(input.nonce)&&positive(input.launcherRunId)&&positive(input.sinkRunId)&&
        input.sinkRunId!==input.launcherRunId,'ELIGIBILITY_REQUEST_UNVERIFIED');
      const {nonce,launcherRunId,sinkRunId}=input;
      const body=JSON.stringify({nonce,launcherRunId,sinkRunId});
      for(let attempt=0;;attempt++){
        try {return await post('eligible',input.oidcToken,body);}
        catch(error){
          if(attempt===pendingAckDelaysMs.length||error?.message!=='OWNER_467_STAGE_HTTPS_ACK_PENDING')throw error;
          await wait(pendingAckDelaysMs[attempt]);
        }
      }
    },
    finalize(input){
      check(exactFields(input,['oidcToken','sourceRunId','launcherRunId','artifactId','archiveBytes'])&&
        [input.sourceRunId,input.launcherRunId,input.artifactId].every(positive)&&input.sourceRunId!==input.launcherRunId&&
        boundedBytes(input.archiveBytes,65536),'FINALIZE_REQUEST_UNVERIFIED');
      return post('finalize',input.oidcToken,new Uint8Array(input.archiveBytes),
        {'X-FQ-Source-Run-Id':String(input.sourceRunId),'X-FQ-Launcher-Run-Id':String(input.launcherRunId),
          'X-FQ-Artifact-Id':String(input.artifactId)});
    }
  });
}
