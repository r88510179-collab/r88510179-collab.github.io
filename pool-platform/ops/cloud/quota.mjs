// The free-allowance guard for hosted runs. Before anything is installed, a run may start only when GitHub's billing
// usage report shows that this month's free Actions allowance covers it and that Actions is charging nothing.
//
// The report (GET /users/{username}/settings/billing/usage: "only available to users with access to the enhanced
// billing platform"; items {date, product, sku, quantity, unitType, pricePerUnit, grossAmount, discountAmount,
// netAmount, repositoryName}) needs a token that can read it: a fine-grained personal access token with the account
// permission "Plan", read-only (GitHub's list of permissions for fine-grained tokens). Without one the allowance cannot
// be verified, and the run stops (QUOTA_POLICY strict, the default) unless the owner has chosen QUOTA_POLICY
// github-enforced, which relies on GitHub's own stop at a $0 budget instead. When the allowance is used up GitHub itself
// does not start the job at all, so nothing here can run, and nothing is charged.
//
// Figures, from GitHub's billing documentation (read 2026-11-28): GitHub Free includes $12 of Actions compute a month
// (Pro $18), a standard Linux 2-core runner costs $0.006 a minute, and the included amount resets at the start of each
// billing cycle. The report is asked for the current calendar month; when a billing cycle does not start on the 1st the
// figure is approximate, which is why any charge at all also stops the run.
export const PRICE_PER_LINUX_MINUTE_USD=0.006;
export const DEFAULT_INCLUDED_USD=12;
// What one job may use at most: its timeout in the workflow (a test holds the two equal). A run starts only while the
// allowance covers that worst case and, on top, runs the report may not show yet (it is not real-time): an hour in all.
export const JOB_TIMEOUT_MINUTES=20;
export const REPORT_LAG_MINUTES=40;
export const RESERVE_MINUTES=JOB_TIMEOUT_MINUTES+REPORT_LAG_MINUTES;
// What a run typically takes, for the answer only (measured: a few minutes, most of it installing the client tools).
export const ESTIMATED_MINUTES=Object.freeze({rehearsal:5,'production-export':7});

export class QuotaError extends Error{constructor(message){super(message);this.name='QuotaError'}}
const money=value=>Number.isFinite(value)?Math.round(value*1000)/1000:0;

export async function githubActionsUsage({owner,token,now=new Date(),api='https://api.github.com',fetchImpl=fetch,includedUsd=DEFAULT_INCLUDED_USD}){
  if(!token)throw new QuotaError('no billing read token is configured (OPS_READ_TOKEN with the Plan permission, read-only)');
  if(!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner??''))throw new QuotaError('the account owner is not known');
  const url=`${api.replace(/\/$/,'')}/users/${owner}/settings/billing/usage?year=${now.getUTCFullYear()}&month=${now.getUTCMonth()+1}`;
  let response;
  try{response=await fetchImpl(url,{headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}})}
  catch(error){throw new QuotaError(`the billing usage report could not be reached (${error.cause?.code??error.name})`)}
  if(response.status===401||response.status===403)
    throw new QuotaError(`the billing usage report refused the read token (HTTP ${response.status}): it needs the account permission Plan, read-only, and an account on GitHub's enhanced billing platform`);
  if(response.status===404)throw new QuotaError('GitHub has no billing usage report for this account (the report needs the enhanced billing platform)');
  if(!response.ok)throw new QuotaError(`the billing usage report answered HTTP ${response.status}`);
  let body;
  try{body=await response.json()}catch{throw new QuotaError('the billing usage report was not JSON')}
  if(!Array.isArray(body?.usageItems))throw new QuotaError('the billing usage report has no usage items');
  const of=product=>body.usageItems.filter(item=>String(item?.product??'').toLowerCase()===product);
  const sum=(items,field)=>money(items.reduce((total,item)=>total+(Number(item[field])||0),0));
  const actions=of('actions');
  const grossUsd=sum(actions,'grossAmount'),netUsd=sum(actions,'netAmount');
  return{includedUsd,grossUsd,netUsd,remainingUsd:money(includedUsd-grossUsd),codespacesNetUsd:sum(of('codespaces'),'netAmount'),
    month:`${now.getUTCFullYear()}-${String(now.getUTCMonth()+1).padStart(2,'0')}`};
}

// Whether the run may start, and the sentence that says why.
export function quotaDecision({usage,operation,policy='strict',error=null}){
  const minutes=ESTIMATED_MINUTES[operation];
  if(!minutes)return{proceed:false,reason:'stopped: unknown operation'};
  if(!usage){
    if(policy==='github-enforced')return{proceed:true,verified:false,reason:`not verified (${error??'no report'}); relying on GitHub's own stop at the $0 budget (QUOTA_POLICY github-enforced)`};
    return{proceed:false,verified:false,reason:`stopped before anything started: the free allowance could not be verified (${error??'no report'})`};
  }
  const left=Math.max(0,Math.floor(usage.remainingUsd/PRICE_PER_LINUX_MINUTE_USD));
  if(usage.netUsd>0)return{proceed:false,verified:true,reason:`stopped before anything started: GitHub reports $${usage.netUsd} of Actions charges in ${usage.month}`};
  // Codespaces is the other product this setup uses: while it is being charged, nothing more runs until the owner looks.
  if(usage.codespacesNetUsd>0)return{proceed:false,verified:true,reason:`stopped before anything started: GitHub reports $${usage.codespacesNetUsd} of Codespaces charges in ${usage.month}`};
  if(usage.remainingUsd<RESERVE_MINUTES*PRICE_PER_LINUX_MINUTE_USD)
    return{proceed:false,verified:true,reason:`stopped before anything started: about ${left} Linux minutes of free allowance are left in ${usage.month}; a run starts only while at least ${RESERVE_MINUTES} are left (its ${JOB_TIMEOUT_MINUTES}-minute limit, and runs the report may not show yet)`};
  return{proceed:true,verified:true,reason:`free allowance left in ${usage.month}: about ${left} Linux minutes; this takes about ${minutes} (at most ${JOB_TIMEOUT_MINUTES}); no Actions or Codespaces charges`};
}
