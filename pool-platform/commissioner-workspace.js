import {authErrorMessage,cleanDisplayName,cleanWorkspaceReason,cleanWorkspaceEmail} from './auth-core.js';
import {readableGame,weekCanAcceptPicks,weekSubmission} from './commissioner-workflow.js';

// CRM PR #19's role presets, restricted to the capabilities backed by
// Commercial. The database independently authorizes every action.
export const PRESETS=Object.freeze({
  viewer:Object.freeze({label:'View only',description:'See the selected pool, roster and submission status.'}),
  scorekeeper:Object.freeze({label:'Pick reviewer',description:'See the roster, and the picks and standings of weeks whose deadline has passed.'}),
  assistant:Object.freeze({label:'Roster assistant',description:'Manage entries and invitations, and see the picks and standings of weeks whose deadline has passed.'})
});
const ROLE_NAMES={owner:'Owner',commissioner:'Commissioner',co_commissioner:'Co-commissioner'};
const ENTRY_STATUS={active:'Active',inactive:'Inactive',eliminated:'Eliminated',archived:'Archived'};
const INVITATIONS={accepted:'Accepted',pending:'Pending',expired:'Expired',not_invited:'Not invited',unknown:'Not accepted'};
const INVITE_STATE={pending:'Waiting for them to accept',accepted:'Accepted',revoked:'Withdrawn',expired:'Expired'};
const WEEK_STATUS={draft:'Draft',open:'Open',locked:'Locked',final:'Final'};
const roleLabel=role=>PRESETS[role]?.label||ROLE_NAMES[role]||'No access';
const $=id=>document.getElementById(id);
const sameName=(a,b)=>String(a??'').trim().toLowerCase()===String(b??'').trim().toLowerCase();

export function workspaceAccess(context){
  // A reviewed frontend can still use the accepted pre-workspace backend.
  return context?.workspace_access||{contest_operations:true,review_picks:true,manage_players:true,manage_staff:false};
}
// Whether another entry of the season already shows this name. Names may repeat (the entry code tells entries
// apart), so this is said in the review, never refused.
export function nameAlreadyUsed(entries,name,exceptId=null){
  return (entries||[]).some(row=>row.id!==exceptId&&sameName(row.display_name,name));
}
// One line about one week for the season's list: what state it is in for picks, and what its schedule is.
export function describeWeek(week,now=new Date()){
  const games=Array.isArray(week?.config?.games)?week.config.games.length:0;
  const closed=Number.isFinite(Date.parse(week?.deadline_at))&&Date.parse(week.deadline_at)<=now.getTime();
  const state=week?.status==='open'?(closed?'Picks closed':weekCanAcceptPicks(week,now).ok?'Open for picks':'Scheduled to open'):
    WEEK_STATUS[week?.status]||'Unknown';
  const schedule=!games?'No games yet':`${games} game${games===1?'':'s'} · ${week.config.scheduleVerification==='verified'?'verified schedule':
    week.config.scheduleVerification==='pending'?'unverified manual schedule':'schedule on record'}`;
  return {state,schedule};
}
// The picks of one entry for one week as short labels in schedule order: the picked team of every game, or the one
// Survivor team. null when the entry has no submission the page was given.
export function pickLabels(poolType,games,submission){
  const payload=submission?.payload;
  if(!payload)return null;
  const label=team=>String(typeof team==='object'?(team?.key??team?.label??''):team??'');
  if(poolType==='survivor')return typeof payload.team==='string'&&payload.team?[payload.team]:null;
  if(!payload.picks||typeof payload.picks!=='object')return null;
  return (games||[]).map((game,index)=>{
    const side=payload.picks[game?.id??`g${index+1}`];
    return side==='away'||side==='home'?(label(game[side])||side):'—';
  });
}

export function createCommissionerWorkspace({client,state,show,msg,esc,formatDate,reload,onInvitationChange}){
  let roster=null,rosterScope=null,rosterVersion=0,entry=null,entryDraft=null,entrySave=null,revokeArmed=null,revokeSave=null;
  // True from the moment the roster details on hand are known to be out of date (an entry was just saved, or a save
  // was refused as stale) until they have been read again. An entry is not opened for editing in between: the editor
  // would be filled from the version that was just replaced.
  let rosterPending=false;
  let staff=null,staffScope=null,staffVersion=0,staffDraft=null,staffSave=null;
  let historyScope=null,historyVersion=0,picksVersion=0;
  const scope=()=>({
    session:state.session,poolId:state.context?.pool?.id,seasonId:state.season?.id,
    weekId:state.week?.id,role:state.context?.workspace_access?.role
  });
  function sameScope(left,right,{season=false,week=false}={}){
    return !!left&&!!right&&left.session===right.session&&left.poolId===right.poolId&&left.role===right.role
      &&(!season||left.seasonId===right.seasonId)&&(!week||left.weekId===right.weekId);
  }
  const canEditEntry=()=>!!roster?.editable&&workspaceAccess(state.context).manage_players;
  // The roster must identify the specific invitation to review and withdraw.
  const canReadInvite=()=>roster?.invite_management===true&&workspaceAccess(state.context).manage_players;
  const canRevokeInvite=()=>canReadInvite()&&!!entry?.invite?.id;
  const details=()=>new Map((roster?.entries||[]).map(row=>[row.id,row]));
  const labelChanges=(before,after)=>[
    before.display_name!==after.display_name?`Name: ${before.display_name} → ${after.display_name}`:null,
    before.status!==after.status?`Participation: ${ENTRY_STATUS[before.status]} → ${ENTRY_STATUS[after.status]}`:null
  ].filter(Boolean);
  // Who did something, as far as this reader was told: themselves, a named account, or simply pool staff.
  const who=(byYou,address)=>byYou===true?'you':address||'pool staff';
  const inviteLine=detail=>!detail?.invite?'':
    `${detail.invite.email} · ${detail.invitation==='expired'?'expired':'until'} ${formatDate(detail.invite.expires_at)}`;

  function renderRoster(){
    const entries=state.season?.entries||[],week=state.week;
    const search=$('workspaceRosterSearch').value.trim().toLowerCase();
    const filter=$('workspaceRosterFilter').value;
    const editable=canEditEntry(),known=details();
    const active=entries.filter(row=>row.status==='active');
    const submitted=week?active.filter(row=>weekSubmission(row,week)).length:null;
    $('workspaceActiveCount').textContent=active.length;
    $('workspacePicksIn').textContent=submitted??'—';
    $('workspacePicksMissing').textContent=week?active.length-submitted:'—';
    const shown=entries.filter(row=>{
      const name=`${row.display_name||''} ${row.entry_code||''}`.toLowerCase();
      if(search&&!name.includes(search))return false;
      if(filter==='missing')return !!week&&row.status==='active'&&!weekSubmission(row,week);
      if(filter==='unclaimed')return !row.claimed;
      return filter!=='inactive'||row.status==='inactive';
    });
    show('workspaceRosterActionHeading',editable);
    $('workspaceRosterCount').textContent=`${shown.length} of ${entries.length} entries`;
    // Explicit roles: on a phone each row is laid out as a block, and a browser may then stop treating it as a row.
    $('entriesBody').innerHTML=shown.map(row=>{
      const detail=known.get(row.id);
      const sub=weekSubmission(row,week);
      const weekly=week?(!sub?'Not submitted':sub.source==='participant'?'Submitted by player':'Entered by commissioner'):'—';
      const invitation=INVITATIONS[detail?.invitation]||(row.claimed?INVITATIONS.accepted:INVITATIONS.unknown);
      const name=row.display_name||row.entry_code,invited=inviteLine(detail);
      return `<tr role="row"><td role="cell" data-label="Entry"><strong>${esc(name)}</strong><small>${esc(row.entry_code)} · ${esc(ENTRY_STATUS[row.status]||row.status)}</small></td>
        <td role="cell" data-label="Invitation"><span>${esc(invitation)}</span>${invited?`<small>${esc(invited)}</small>`:''}</td><td role="cell" data-label="This week"><span>${esc(weekly)}</span></td>
        ${editable?`<td role="cell" data-label="Actions">${detail&&['active','inactive'].includes(detail.status)?
          `<button type="button" class="button compact secondary" data-manage-entry="${esc(row.id)}" aria-label="Manage ${esc(name)}"${rosterPending?' disabled':''}>Manage</button>`:
          '<span class="meta">Read-only</span>'}</td>`:''}</tr>`;
    }).join('')||`<tr role="row"><td role="cell" colspan="${editable?4:3}">${entries.length?'No entries match this filter.':'No entries yet.'}</td></tr>`;
    renderInviteHint();
  }
  $('workspaceRosterSearch').addEventListener('input',renderRoster);
  $('workspaceRosterFilter').addEventListener('change',renderRoster);

  // Under the invitation form: what creating an invitation will do to one that is already out for the chosen entry.
  function renderInviteHint(){
    const detail=details().get($('inviteEntry').value);
    const open=detail&&['pending','expired'].includes(detail.invitation);
    const whom=detail?.invite?.email?` for ${detail.invite.email}`:'';
    msg('workspaceInviteReissue',!open?'':detail.invitation==='pending'?
      `This entry already has a pending invitation${whom}. Creating a new one cancels it: the earlier link stops working.`:
      `The earlier invitation${whom} has expired. A new invitation replaces it.`);
  }
  $('inviteEntry').addEventListener('change',renderInviteHint);

  function clearEntryDraft(){
    entryDraft=null;msg('workspaceEntryReview','');show('workspaceEntryConfirm',false);msg('workspaceEntryError','');
  }
  function disarmRevoke(){
    revokeArmed=null;msg('workspaceInviteRevokeError','');
    show('workspaceInviteRevokeConfirm',false);show('workspaceInviteRevokeCancel',false);
  }
  // The invitation of the entry being managed, and what became of its earlier ones.
  function renderEntryInvite(){
    disarmRevoke();
    const detail=entry?details().get(entry.id):null;
    const supported=canReadInvite()&&!!detail;
    show('workspaceEntryInvite',supported);show('workspaceEntryInvitesWrap',supported&&detail.invitations?.length>0);
    if(!supported)return;
    const open=['pending','expired'].includes(detail.invitation);
    $('workspaceEntryInviteStatus').textContent=detail.invitation==='accepted'?'Accepted: a signed-in participant owns this entry.':
      detail.invitation==='pending'?`Pending for ${detail.invite?.email||'the invited address'}, until ${formatDate(detail.invite?.expires_at)}.`:
      detail.invitation==='expired'?`Expired on ${formatDate(detail.invite?.expires_at)} for ${detail.invite?.email||'the invited address'}.`:
      detail.status==='active'?'No open invitation. Use “Invite a participant” to send one.':'No open invitation. An inactive entry cannot be invited.';
    show('workspaceInviteRevoke',open&&canRevokeInvite());$('workspaceInviteRevoke').disabled=!!revokeSave;
    $('workspaceEntryInvites').innerHTML=(detail.invitations||[]).map(item=>{
      const issued=`issued ${formatDate(item.created_at)} by ${who(item.invited_by_you,item.invited_by)}`;
      const fate=item.state==='accepted'?`Accepted ${formatDate(item.claimed_at)}`:
        item.state==='pending'?`Pending until ${formatDate(item.expires_at)}`:
        item.state==='expired'?`Expired ${formatDate(item.expires_at)}`:
        item.revoked_by_staff?`Revoked ${formatDate(item.revoked_at)} by ${who(item.revoked_by_you,item.revoked_by)}`:
        `No longer valid since ${formatDate(item.revoked_at)}: replaced by a newer invitation, or the entry was deactivated`;
      return `<li><strong>${esc(item.email)} · ${esc(fate)}</strong><p class="meta">${esc(issued)}</p></li>`;
    }).join('');
  }
  function closeEntry({focus=false}={}){
    const id=entry?.id;
    entry=null;entrySave=null;revokeSave=null;clearEntryDraft();disarmRevoke();show('workspaceEntryEditor',false);
    $('workspaceEntryForm').reset();$('workspaceEntryHistory').replaceChildren();$('workspaceEntryInvites').replaceChildren();
    for(const input of $('workspaceEntryForm').elements)input.disabled=false;
    if(focus)focusEntry(id);
  }
  const focusEntry=id=>[...$('entriesBody').querySelectorAll('[data-manage-entry]')].find(button=>button.dataset.manageEntry===id)?.focus();
  function openEntry(row){
    entry=row;
    $('workspaceEntryHeading').textContent=`Manage ${row.display_name}`;
    $('workspaceEntryName').value=row.display_name;
    $('workspaceEntryStatus').value=row.status;
    $('workspaceEntryHistory').innerHTML=(row.activity||[]).map(item=>`<li>
      <strong>${item.created===true?'Entry created':esc(labelChanges({display_name:item.previous_name,status:item.previous_status},
        {display_name:item.next_name,status:item.next_status}).join(' · '))}</strong>
      <p>${item.created===true?'':esc(item.reason)}</p><small>${esc(formatDate(item.performed_at))}${item.by_you===undefined?'':` · by ${esc(who(item.by_you,item.actor))}`}</small></li>`).join('')||'<li>No changes recorded.</li>';
    renderEntryInvite();
    show('workspaceEntryEditor');
  }
  async function refreshRoster(){
    const selected=scope();
    rosterScope=selected;const version=++rosterVersion;
    if(!client.live||!state.context?.workspace_access||!selected.seasonId){rosterPending=false;return}
    const current=()=>version===rosterVersion&&sameScope(selected,scope(),{season:true});
    try{
      const result=await client.workspaceRoster(selected.seasonId);
      if(!current())return;
      if(result?.season_id!==selected.seasonId||!Array.isArray(result.entries))throw new Error('invalid_workspace_roster');
      roster=result;rosterPending=false;msg('workspaceRosterError','');renderRoster();
      // An editor that is open keeps working only on the version of the entry its fields were filled from: its
      // invitation is shown as it is now, and if the entry itself changed elsewhere the editor is closed and says so,
      // rather than carrying what was typed onto the newer version.
      if(entry&&!entrySave&&!revokeSave){
        const now=result.entries.find(item=>item.id===entry.id);
        if(now&&now.updated_at===entry.updated_at&&canEditEntry()){entry=now;if(!revokeArmed)renderEntryInvite()}
        else{closeEntry();msg('workspaceRosterError',authErrorMessage('workspace_entry_stale'))}
      }
    }catch(e){
      if(!current())return;
      roster=null;rosterPending=false;closeEntry();renderRoster();
      msg('workspaceRosterError',`Participant management details are unavailable. ${authErrorMessage(e?.code||e?.message)}`);
    }
  }
  $('entriesBody').addEventListener('click',e=>{
    const id=e.target.closest('[data-manage-entry]')?.dataset.manageEntry;
    if(!id||!canEditEntry()||entrySave||revokeSave||rosterPending)return;
    const row=roster.entries.find(item=>item.id===id);
    if(!row||!['active','inactive'].includes(row.status))return;
    closeEntry();msg('workspaceRosterNotice','');
    openEntry(row);$('workspaceEntryName').focus();
  });
  $('workspaceEntryForm').addEventListener('input',clearEntryDraft);
  $('workspaceEntryCancel').addEventListener('click',()=>closeEntry({focus:true}));
  $('workspaceEntryForm').addEventListener('submit',e=>{
    e.preventDefault();clearEntryDraft();
    if(!entry||!canEditEntry()||entrySave||revokeSave)return;
    const display_name=cleanDisplayName($('workspaceEntryName').value),status=$('workspaceEntryStatus').value;
    const reason=cleanWorkspaceReason($('workspaceEntryReason').value);
    if(!display_name){msg('workspaceEntryError','Enter a display name of 1–120 characters, on one line.');return}
    if(!reason){msg('workspaceEntryError',authErrorMessage('workspace_invalid_entry_reason'));return}
    const changes=labelChanges(entry,{display_name,status});
    if(!changes.length){msg('workspaceEntryError','Change the name or participation status first.');return}
    // What is reviewed is what is sent: the fields show the cleaned text.
    $('workspaceEntryName').value=display_name;$('workspaceEntryReason').value=reason;
    entryDraft={scope:scope(),entryId:entry.id,displayName:display_name,status,reason,expectedUpdatedAt:entry.updated_at};
    const impact=status!==entry.status&&status==='inactive'?
      ' Inactive entries are omitted from standings and cannot submit picks. Their previous picks are kept, and any unclaimed invite is revoked.':
      status!==entry.status?' The entry returns to the standings with the picks it had. An invitation that was revoked is not restored; send a new one if it is still unclaimed.':'';
    const duplicate=display_name!==entry.display_name&&nameAlreadyUsed(state.season?.entries,display_name,entry.id)?
      ' Another entry already shows this name; their entry codes tell them apart.':'';
    msg('workspaceEntryReview',`${changes.join(' · ')}.${impact}${duplicate}`);show('workspaceEntryConfirm');
    $('workspaceEntryConfirm').focus();
  });
  $('workspaceEntryConfirm').addEventListener('click',async()=>{
    const draft=entryDraft;
    if(!draft||entrySave||revokeSave||!sameScope(draft.scope,scope(),{season:true}))return;
    entrySave=draft;entryDraft=null;
    for(const input of $('workspaceEntryForm').elements)input.disabled=true;
    const current=()=>entrySave===draft&&sameScope(draft.scope,scope(),{season:true});
    let refused=false;
    try{
      await client.updateWorkspaceEntry({...draft,seasonId:draft.scope.seasonId});
      if(!current())return;
      closeEntry();rosterPending=true;
      const stillHere=()=>sameScope(draft.scope,scope(),{season:true});
      msg('workspaceRosterNotice','Participant entry updated. The change is in its history.');
      let reloaded=true;
      try{await reload()}catch{reloaded=false}
      // The roster is read again whatever became of the pool context: until it has been, no entry can be opened.
      if(stillHere())await refreshRoster();
      if(stillHere()){
        if(!reloaded)msg('workspaceRosterError','The change was saved. Reload to see the updated roster.');
        focusEntry(draft.entryId);
      }
    }catch(e){
      if(!current())return;
      const error=authErrorMessage(e?.code||e?.message);
      if(String(e?.code).includes('workspace_entry_stale')){
        // What changed the entry may have changed what the pool context carries of it (its name, its participation,
        // whether it is claimed): both are read again, so the roster shows what the refusal was about.
        closeEntry();rosterPending=true;
        try{await reload()}catch{}
        if(sameScope(draft.scope,scope(),{season:true}))await refreshRoster();
        if(sameScope(draft.scope,scope(),{season:true})){msg('workspaceRosterError',error);focusEntry(draft.entryId)}
      }else{
        clearEntryDraft();msg('workspaceEntryError',error);refused=true;
      }
    }finally{
      if(current()){
        entrySave=null;
        for(const input of $('workspaceEntryForm').elements)input.disabled=false;
        // The editor stays open with what was typed; the button that was pressed is hidden again.
        if(refused)$('workspaceEntryName').focus();
      }
    }
  });

  // Revoking an invitation: asked for, then confirmed, like every other change here.
  $('workspaceInviteRevoke').addEventListener('click',()=>{
    if(!entry||!canRevokeInvite()||revokeSave||entrySave)return;
    msg('workspaceInviteRevokeError','');
    revokeArmed={scope:scope(),entryId:entry.id,expectedGrantId:entry.invite.id};
    // The question replaces the button that asked it: two choices, not three.
    const whom=details().get(entry.id)?.invite?.email;
    $('workspaceEntryInviteStatus').textContent=`Revoke the invitation${whom?` for ${whom}`:''}? Its link stops working at once. The entry itself is not changed and can be invited again.`;
    show('workspaceInviteRevoke',false);show('workspaceInviteRevokeConfirm');show('workspaceInviteRevokeCancel');
    $('workspaceInviteRevokeConfirm').focus();
  });
  $('workspaceInviteRevokeCancel').addEventListener('click',()=>{renderEntryInvite();$('workspaceInviteRevoke').focus()});
  $('workspaceInviteRevokeConfirm').addEventListener('click',async()=>{
    const armed=revokeArmed;
    if(!armed||revokeSave||entrySave||armed.entryId!==entry?.id||!sameScope(armed.scope,scope(),{season:true}))return;
    disarmRevoke();revokeSave=armed;$('workspaceInviteRevoke').disabled=true;
    // Nothing else in the editor can be used until the answer is in: closing it now would discard the answer.
    const hold=held=>{for(const input of $('workspaceEntryForm').elements)input.disabled=held};
    hold(true);
    $('workspaceEntryInviteStatus').textContent='Revoking the invitation…';
    const current=()=>revokeSave===armed&&sameScope(armed.scope,scope(),{season:true});
    try{
      const result=await client.revokeWorkspaceInvite({
        seasonId:armed.scope.seasonId,entryId:armed.entryId,expectedGrantId:armed.expectedGrantId
      });
      if(!current())return;
      revokeSave=null;hold(false);
      onInvitationChange(armed.entryId);
      msg('workspaceRosterNotice',result?.changed?'Invitation revoked. Its link no longer works; the entry itself is unchanged.':
        'The reviewed invitation is no longer open.');
      // A claim that got there first changes the entry, which the pool context carries; a revocation changes only
      // what the roster details carry. Both are read again.
      try{await reload()}catch{}
      if(sameScope(armed.scope,scope(),{season:true}))await refreshRoster();
      // The button that was pressed is gone: the keyboard continues from what the block now says, if it is still open.
      if(entry?.id===armed.entryId)$('workspaceEntryInviteStatus').focus();
    }catch(e){
      if(!current())return;
      if(String(e?.code).includes('workspace_invite_stale')){
        onInvitationChange(armed.entryId);
        closeEntry();rosterPending=true;
        await refreshRoster();
        if(!sameScope(armed.scope,scope(),{season:true}))return;
        msg('workspaceRosterError',authErrorMessage(e.code));
        focusEntry(armed.entryId);
        return;
      }
      revokeSave=null;hold(false);renderEntryInvite();
      msg('workspaceInviteRevokeError',authErrorMessage(e?.code||e?.message));
      $($('workspaceInviteRevoke').classList.contains('hidden')?'workspaceEntryInviteStatus':'workspaceInviteRevoke').focus();
    }
  });

  function clearStaffDraft(){
    staffDraft=null;msg('workspaceStaffReview','');msg('workspaceStaffError','');show('workspaceStaffConfirm',false);
  }
  // Someone who already holds a role is changed or removed here. Anyone else, a person whose access was removed included,
  // is invited by address and holds a role only once they accept the invitation.
  function staffChoice(){
    clearStaffDraft();
    const member=staff?.staff.find(person=>person.id===$('workspaceStaffPerson').value);
    show('workspaceStaffEmailWrap',!member);
    $('workspaceStaffEmail').required=!member;
    $('workspaceStaffEmail').value='';
    $('workspaceStaffRole').replaceChildren(...Object.entries(PRESETS).map(([value,{label}])=>new Option(label,value)));
    if(member)$('workspaceStaffRole').add(new Option('Remove pool access','none'));
    $('workspaceStaffRole').value=member?(member.role??'none'):'viewer';
    $('workspaceStaffPreview').textContent=member?'Review access change':'Review invitation';
    $('workspaceStaffConfirm').textContent=member?'Save reviewed access':'Create reviewed invitation';
    staffRoleHelp();
  }
  function staffRoleHelp(){
    $('workspaceStaffRoleHelp').textContent=PRESETS[$('workspaceStaffRole').value]?.description||
      'Remove this person’s permission for this pool. An open workspace refreshes access when they return to the page.';
  }
  async function refreshStaff(){
    const selected=scope();staffScope=selected;
    const version=++staffVersion;
    $('workspaceStaffStatus').textContent='Loading pool staff…';
    const current=()=>version===staffVersion&&sameScope(selected,scope());
    try{
      const result=await client.workspaceStaff(selected.poolId);
      if(!current())return;
      if(!Array.isArray(result?.staff)||!Array.isArray(result?.activity))throw new Error('invalid_workspace_staff');
      staff=result;
      const choice=$('workspaceStaffPerson').value;
      const assigned=result.staff.filter(person=>person.role);
      // A backend that has not installed pool role invitations says nothing about them. Then nobody can be given a role by
      // address, here or anywhere else: the page offers only to change or remove the roles that are held.
      const invitable=Array.isArray(result.invites);
      staff.invitable=invitable;
      // Only people who hold a role can be changed or removed. Someone whose access was removed is invited again, like anyone else.
      $('workspaceStaffPerson').replaceChildren(...invitable?[new Option('Invite someone new by email','')]:[],...assigned.map(person=>
        new Option(`${person.email||'Unavailable account'} · ${roleLabel(person.role)}`,person.id)));
      if(assigned.some(person=>person.id===choice))$('workspaceStaffPerson').value=choice;
      staffChoice();
      $('workspaceStaffList').innerHTML=assigned.map(person=>
        `<li><strong>${esc(person.email||'Unavailable account')}</strong><span>${esc(roleLabel(person.role))}</span></li>`).join('');
      show('workspaceStaffList',assigned.length>0);
      // What was offered and has not been answered, and what became of the rest. A backend without invitations sends none.
      const invites=Array.isArray(result.invites)?result.invites:[];
      $('workspaceStaffInvites').innerHTML=invites.map(item=>{
        const pending=item.state==='pending';
        return `<li><div><strong>${esc(item.email)}</strong><span>${esc(roleLabel(item.role))} · ${esc(INVITE_STATE[item.state]||'Unavailable')}${
          pending?` · until ${esc(formatDate(item.expires_at))}`:''}</span></div>${
          pending?`<button type="button" class="button secondary" data-staff-invite="${esc(item.id)}" aria-label="Withdraw the invitation to ${esc(item.email)}">Withdraw</button>`:''}</li>`;
      }).join('');
      show('workspaceStaffInvitesWrap',invites.length>0);
      const waiting=invites.filter(item=>item.state==='pending').length;
      $('workspaceStaffHistory').innerHTML=result.activity.map(item=>`<li>
        <strong>${esc(item.email||'Unavailable account')} · ${esc(roleLabel(item.previous_role))} → ${esc(roleLabel(item.next_role))}</strong>
        <p class="meta">${esc(item.actor||'Former staff account')} · ${esc(formatDate(item.performed_at))}</p></li>`).join('')||
        '<li>No role changes recorded.</li>';
      $('workspaceStaffStatus').textContent=[
        assigned.length?`${assigned.length} ${assigned.length===1?'person has':'people have'} a role in this pool.`:'No delegated staff for this pool.',
        waiting?`${waiting} ${waiting===1?'invitation is':'invitations are'} waiting to be accepted.`:'',
        invitable?'':'Inviting new staff is not available on this backend yet.'].filter(Boolean).join(' ');
      show('workspaceStaffForm',invitable||assigned.length>0);
    }catch(e){
      if(!current())return;
      staff=null;show('workspaceStaffForm',false);show('workspaceStaffList',false);show('workspaceStaffInvitesWrap',false);
      $('workspaceStaffInvites').replaceChildren();$('workspaceStaffHistory').replaceChildren();
      $('workspaceStaffStatus').textContent='';
      msg('workspaceStaffError',authErrorMessage(e?.code||e?.message));
    }
  }
  $('workspaceStaffPerson').addEventListener('change',()=>{msg('workspaceStaffNotice','');staffChoice()});
  $('workspaceStaffRole').addEventListener('change',()=>{clearStaffDraft();staffRoleHelp()});
  $('workspaceStaffEmail').addEventListener('input',clearStaffDraft);
  $('workspaceStaffForm').addEventListener('submit',e=>{
    e.preventDefault();clearStaffDraft();msg('workspaceStaffNotice','');
    if(!staff||staffSave)return;
    const member=staff.staff.find(person=>person.id===$('workspaceStaffPerson').value);
    const email=cleanWorkspaceEmail($('workspaceStaffEmail').value);
    const role=$('workspaceStaffRole').value;
    if(!member&&!email){msg('workspaceStaffError','Enter the email address of the person to invite.');return}
    const nextRole=role==='none'?null:role;
    if(member&&member.role===nextRole){msg('workspaceStaffError','Choose a different role to change this assignment.');return}
    if(member){
      staffDraft={kind:'change',scope:scope(),userId:member.id,role:nextRole,expectedRevision:member.revision};
      msg('workspaceStaffReview',`${member.email||'Selected account'} · ${roleLabel(member.role)} → ${roleLabel(nextRole)}${nextRole?'':
        '. This person will no longer be able to open this pool.'}`);
    }else{
      // An address is invited, never assigned: nothing is granted, and nothing about the address is looked up, until the
      // person signs in with that verified address and accepts.
      staffDraft={kind:'invite',scope:scope(),email,role:nextRole};
      // V1 sends nothing to an invited person. That is said here, before the invitation is confirmed, and not only afterwards.
      msg('workspaceStaffReview',`Invite ${email} as ${roleLabel(nextRole)}. They have this role only after they sign in with that verified email address and accept the invitation; until then they cannot open this pool. The invitation lasts 7 days and you can withdraw it before it is accepted. This system sends no message to them, by email or otherwise: after you create the invitation, you must tell them yourself to sign in with that email address and accept it.`);
    }
    show('workspaceStaffConfirm');$('workspaceStaffConfirm').focus();
  });
  $('workspaceStaffConfirm').addEventListener('click',async()=>{
    const draft=staffDraft;
    if(!draft||staffSave||!sameScope(draft.scope,scope()))return;
    staffSave=draft;staffDraft=null;
    for(const input of $('workspaceStaffForm').elements)input.disabled=true;
    const current=()=>staffSave===draft&&sameScope(draft.scope,scope());
    try{
      if(draft.kind==='invite')await client.inviteWorkspaceStaff({poolId:draft.scope.poolId,email:draft.email,role:draft.role});
      else await client.setWorkspaceStaff({poolId:draft.scope.poolId,userId:draft.userId,email:null,role:draft.role,expectedRevision:draft.expectedRevision});
      if(!current())return;
      await refreshStaff();
      if(current())msg('workspaceStaffNotice',draft.kind==='invite'?
        `Invitation created for ${draft.email}. Nothing is sent: tell them to sign in with that email address, where the invitation will be waiting for them to accept.`:
        draft.role?'Pool role saved.':'Pool access removed.');
    }catch(e){
      if(!current())return;
      if(String(e?.code).includes('workspace_staff_stale'))await refreshStaff();
      if(!current())return;
      clearStaffDraft();msg('workspaceStaffError',authErrorMessage(e?.code||e?.message));
    }finally{
      if(current()){
        staffSave=null;
        for(const input of $('workspaceStaffForm').elements)input.disabled=false;
        // The button that was pressed is hidden again, saved or refused: the keyboard continues from the top of the form.
        $('workspaceStaffPerson').focus();
      }
    }
  });

  // Withdrawing an invitation that has not been accepted. It takes effect at once; the person it was for finds nothing waiting.
  $('workspaceStaffInvites').addEventListener('click',async e=>{
    const button=e.target.closest?.('button[data-staff-invite]');
    if(!button||!staff||staffSave)return;
    const draft={kind:'withdraw',scope:scope(),inviteId:button.dataset.staffInvite};
    if(!draft.inviteId)return;
    staffSave=draft;msg('workspaceStaffNotice','');clearStaffDraft();
    for(const control of $('workspaceStaffInvites').querySelectorAll('button'))control.disabled=true;
    const current=()=>staffSave===draft&&sameScope(draft.scope,scope());
    try{
      await client.revokeWorkspaceStaffInvite({poolId:draft.scope.poolId,inviteId:draft.inviteId});
      if(!current())return;
      await refreshStaff();
      if(current())msg('workspaceStaffNotice','Invitation withdrawn.');
    }catch(error){
      if(!current())return;
      await refreshStaff();
      if(!current())return;
      msg('workspaceStaffError',authErrorMessage(error?.code||error?.message));
    }finally{
      if(current())staffSave=null;
    }
  });

  async function refreshResultHistory(){
    const selected=scope(),version=++historyVersion;
    if(!$('workspaceResultHistory').open||!selected.weekId||
       $('workspaceResultHistoryCard').classList.contains('hidden'))return;
    $('workspaceResultHistoryStatus').textContent='Loading revisions…';
    $('workspaceResultHistoryRows').replaceChildren();
    const current=()=>version===historyVersion&&sameScope(selected,scope(),{week:true});
    try{
      const rows=await client.workspaceResultHistory(selected.weekId);
      if(!current())return;
      if(!Array.isArray(rows))throw new Error('invalid_workspace_result_history');
      $('workspaceResultHistoryStatus').textContent=rows.length?'':'No finals have been recorded for this week.';
      const schedule=(state.week?.config?.games||[]).map((game,index)=>[game.id,readableGame(game,index)]);
      // In schedule order, as the scores were entered; a game the schedule no longer names comes after them.
      const scores=results=>[...schedule.filter(([id])=>results[id]),...Object.keys(results).filter(id=>!schedule.some(([known])=>known===id)).map(id=>[id,id])]
        .map(([id,name])=>`${name}: ${results[id].away_score}–${results[id].home_score}`).join(' · ');
      $('workspaceResultHistoryRows').innerHTML=rows.map(row=>`<li>
        <strong>Revision ${esc(row.revision)} · ${esc(formatDate(row.attested_at))}</strong>
        <p>${esc(row.correction_reason||'Initial final scores')}</p>
        <p class="meta">${esc(row.source_reference||'Source reference unavailable for this revision.')}</p>
        <p class="meta">${esc(scores(row.results||{}))}</p>
        ${row.actor?`<small>${esc(row.actor)}</small>`:''}</li>`).join('');
    }catch(e){
      if(current())$('workspaceResultHistoryStatus').textContent=authErrorMessage(e?.code||e?.message);
    }
  }
  $('workspaceResultHistory').addEventListener('toggle',refreshResultHistory);

  // What each entry picked for the selected week. The database hands picks over only once the deadline has passed,
  // to commissioners and staff alike; before that this says so and shows nothing.
  async function refreshPicks(){
    const selected=scope(),version=++picksVersion,week=state.week,pool=state.context?.pool;
    if(!$('workspacePicks').open||!selected.weekId||$('workspacePicksCard').classList.contains('hidden'))return;
    $('workspacePicksStatus').textContent='Loading picks…';
    $('workspacePicksRows').replaceChildren();
    const current=()=>version===picksVersion&&sameScope(selected,scope(),{week:true});
    try{
      const snapshot=await client.weekProjectionSnapshot(selected.weekId);
      if(!current())return;
      if(snapshot?.week_id!==selected.weekId||!Array.isArray(snapshot.entries)||!['sealed','after_deadline'].includes(snapshot.visibility))
        throw new Error('invalid_workspace_picks');
      if(snapshot.visibility==='sealed'){
        $('workspacePicksStatus').textContent=`Picks are sealed until the deadline, ${formatDate(snapshot.deadline_at)}. Nobody can read them before then, commissioners and staff included.`;
        return;
      }
      const games=week?.config?.games||[];
      const submitted=snapshot.entries.filter(row=>row.submission).length;
      $('workspacePicksStatus').textContent=`${submitted} of ${snapshot.entries.length} ${snapshot.entries.length===1?'entry':'entries'} submitted. `
        +(pool?.pool_type==='survivor'?'Each entry’s team for the week.':'Each entry’s picked team for every game, in schedule order.')
        +' Read-only: a pick cannot be changed after the deadline. Inactive entries are not listed.';
      $('workspacePicksRows').innerHTML=snapshot.entries.map(row=>{
        const labels=pickLabels(pool?.pool_type,games,row.submission);
        const source=!row.submission?'No pick submitted':row.submission.source==='participant'?'Submitted by player':'Entered by commissioner';
        return `<li><strong>${esc(row.display_name||row.entry_code)}</strong><small>${esc(row.entry_code)} · ${esc(source)}</small>
          ${labels?`<span class="pick-chips">${labels.map(label=>`<span class="pick-chip">${esc(label)}</span>`).join('')}</span>`:''}</li>`;
      }).join('')||'<li>No entries.</li>';
    }catch(e){
      if(current())$('workspacePicksStatus').textContent=`Picks are unavailable. ${authErrorMessage(e?.code||e?.message)}`;
    }
  }
  $('workspacePicks').addEventListener('toggle',refreshPicks);

  function renderWeeks(){
    const weeks=state.season?.weeks||[];
    $('workspaceWeekList').innerHTML=weeks.map(week=>{
      const {state:status,schedule}=describeWeek(week);
      return `<li${week.id===state.week?.id?' aria-current="true"':''}><strong>Week ${esc(week.week)}</strong>
        <span>${esc(status)} · deadline ${esc(formatDate(week.deadline_at))}</span><small>${esc(schedule)}</small></li>`;
    }).join('')||'<li>No weeks yet. Set up the first one below.</li>';
  }

  function clearStaff(){
    staff=null;staffScope=null;staffSave=null;staffVersion++;
    clearStaffDraft();msg('workspaceStaffNotice','');show('workspaceStaffForm',false);show('workspaceStaffList',false);
    $('workspaceStaffForm').reset();
    for(const input of $('workspaceStaffForm').elements)input.disabled=false;
    $('workspaceStaffPerson').replaceChildren();$('workspaceStaffHistory').replaceChildren();$('workspaceStaffList').replaceChildren();
    $('workspaceStaffInvites').replaceChildren();show('workspaceStaffInvitesWrap',false);
    $('workspaceStaffStatus').textContent='';
  }
  function clearResultHistory(){
    historyScope=null;historyVersion++;picksVersion++;
    $('workspaceResultHistory').open=false;show('workspaceResultHistoryCard',false);
    $('workspaceResultHistoryRows').replaceChildren();$('workspaceResultHistoryStatus').textContent='';
    $('workspacePicks').open=false;show('workspacePicksCard',false);
    $('workspacePicksRows').replaceChildren();$('workspacePicksStatus').textContent='';
  }
  function clearRoster(){
    roster=null;rosterScope=null;rosterVersion++;rosterPending=false;
    closeEntry();msg('workspaceRosterError','');msg('workspaceRosterNotice','');msg('workspaceInviteReissue','');
    $('workspaceRosterSearch').value='';$('workspaceRosterFilter').value='all';
  }
  function reset(){
    clearRoster();clearStaff();clearResultHistory();
    $('entriesBody').replaceChildren();$('workspaceWeekList').replaceChildren();
    for(const id of ['workspaceWeeks','workspaceResults','workspaceStaff','workspaceSettings'])show(id,false);
  }

  function showCurrent(){
    const selected=scope(),pool=state.context.pool,access=workspaceAccess(state.context);
    const currentSeason=state.season?.season;
    $('workspacePoolMeta').textContent=[
      pool.pool_type==='survivor'?'Survivor':'Pick’em',
      currentSeason?String(currentSeason):'No season selected',
      access.role?roleLabel(access.role):null
    ].filter(Boolean).join(' · ');
    const rules=pool.rules||{};
    const entries=pool.pool_type==='survivor'?
      [['Picks per week','One team'],['Team reuse',rules.repeatTeamsAllowed===true?'Allowed':'No repeats'],['Tied NFL game',rules.tiesEliminate===false?'Per pool rules':'Selection eliminated']]:
      [['Correct pick',`${rules.pointsPerCorrectPick??1} point${(rules.pointsPerCorrectPick??1)===1?'':'s'}`],
        ['Tied NFL game',rules.tiesBothLose===false?'Per pool rules':'No points for either team'],['Equal standings totals','Shared rank']];
    $('workspaceRules').innerHTML=entries.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('');
    show('workspaceWeeks',access.contest_operations);
    show('workspaceWeeksLink',access.contest_operations);
    show('workspaceResults',client.live&&access.review_picks);
    show('workspaceResultsLink',client.live&&access.review_picks);
    show('workspaceSettings');show('workspaceSettingsLink');
    show('workspaceStaff',access.manage_staff);show('workspaceStaffLink',access.manage_staff);
    renderWeeks();
    if(!sameScope(rosterScope,selected,{season:true})){
      clearRoster();void refreshRoster();
    }
    renderRoster();
    if(access.manage_staff&&!sameScope(staffScope,selected)){
      clearStaff();void refreshStaff();
    }else if(!access.manage_staff&&staffScope)clearStaff();
    if(!sameScope(historyScope,selected,{week:true})){
      clearResultHistory();historyScope=selected;
    }
    const deadline=Date.parse(state.week?.deadline_at);
    show('workspaceResultHistoryCard',client.live&&!!state.context.workspace_access&&access.contest_operations&&
      Number.isFinite(deadline)&&deadline<=Date.now());
    show('workspacePicksCard',client.live&&access.review_picks&&!!state.week&&Array.isArray(state.week.config?.games)&&state.week.config.games.length>0);
  }

  return {showCurrent,reset,refreshRoster,refreshResultHistory};
}
