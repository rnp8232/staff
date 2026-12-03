// ============================================================================
// PWA API LAYER  -  paste at the VERY END of code2.gs (after "END OF FIX")
// Keeps doGet / index2 working as before. Adds doPost so the GitHub-hosted
// PWA (index.html) can call your functions with fetch().
// After pasting: Deploy > Manage deployments > Edit > New version > Deploy.
// ============================================================================

// every function the PWA is allowed to call (stf_debugUsers etc. are NOT here)
function stf_apiTable_(){
  return {
    stf_login:stf_login, stf_logout:stf_logout, stf_getLoginInfo:stf_getLoginInfo,
    stf_getMyPhoto:stf_getMyPhoto, stf_getPhotos:stf_getPhotos,
    stf_myClasses:stf_myClasses, stf_searchStudents:stf_searchStudents,
    stf_getDashboard:stf_getDashboard, stf_getStudents:stf_getStudents,
    stf_getStudentDetail:stf_getStudentDetail,
    stf_getAttendanceDates:stf_getAttendanceDates, stf_getAttendance:stf_getAttendance,
    stf_getMarksSubjects:stf_getMarksSubjects, stf_getMarksEntry:stf_getMarksEntry,
    stf_getTabulation:stf_getTabulation, stf_getDispatch:stf_getDispatch,
    stf_getSyllabus:stf_getSyllabus, stf_getLessons:stf_getLessons,
    stf_getHomework:stf_getHomework, stf_getClassTests:stf_getClassTests,
    stf_getTestMarks:stf_getTestMarks, stf_getMyPeriods:stf_getMyPeriods,
    stf_getNotices:stf_getNotices, stf_getEvents:stf_getEvents, stf_getSyncInfo:stf_getSyncInfo,
    stf_saveAttendance:stf_saveAttendance, stf_saveMarks:stf_saveMarks,
    stf_saveDispatch:stf_saveDispatch, stf_saveLessonStatus:stf_saveLessonStatus,
    stf_addHomework:stf_addHomework, stf_saveTestMarks:stf_saveTestMarks,
    stf_sync:stf_sync
  };
}
// calls that change data: a retry with the same request id must NOT run twice
var STF_WRITE_FNS = ['stf_saveAttendance','stf_saveMarks','stf_saveDispatch',
  'stf_saveLessonStatus','stf_addHomework','stf_saveTestMarks'];

function stf_doneGet_(rid){
  try{ var v=CacheService.getScriptCache().get('STF_DONE_'+rid); return v?JSON.parse(v):null; }
  catch(e){ return null; }
}
function stf_doneSet_(rid, r){
  try{
    CacheService.getScriptCache().put('STF_DONE_'+rid,
      JSON.stringify({success:true, saved:(r&&r.saved)||0, errors:[], duplicate:true}), 21600);
  }catch(e){}
}

function doPost(e){
  var out;
  try{
    var req=JSON.parse(e.postData.contents);
    var name=String(req.fn||''), args=req.args||[], rid=String(req.rid||'');
    var table=stf_apiTable_(), fn=table[name];
    if(!fn) throw new Error('Unknown action');
    var cache=CacheService.getScriptCache();

    if(name==='stf_login'){                       // slow down password guessing
      var uk='STF_LF_'+Utilities.base64EncodeWebSafe(String(args[0]||'').trim().toLowerCase()).slice(0,60);
      var tries=parseInt(cache.get(uk)||'0',10);
      if(tries>=8) throw new Error('Too many attempts. Wait 10 minutes and try again.');
      out=fn.apply(null,args);
      if(out&&out.success) cache.remove(uk); else cache.put(uk,String(tries+1),600);
    }else if(STF_WRITE_FNS.indexOf(name)>=0 && rid){
      out=stf_doneGet_(rid);                      // already applied? answer without writing again
      if(!out){
        out=fn.apply(null,args);
        if(out&&out.success) stf_doneSet_(rid,out);
      }
    }else{
      out=fn.apply(null,args);
    }
  }catch(err){ out={success:false, error:String(err&&err.message||err)}; }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

// Replaces the old stf_sync (same name = this one wins; you may delete the old one).
// Each queued item carries its id, so a batch that is re-sent after a dropped
// connection never adds the same homework / test-mark row twice.
function stf_sync(token, items){
  try{
    var sc=stf_gate_(token);
    var list=(items||[]).slice(0,30), out=[];
    list.forEach(function(it){
      var fn=String((it&&it.fn)||''), id=String((it&&it.id)||'');
      if(STF_SYNC_ALLOW.indexOf(fn)<0){ out.push({id:id, ok:false, error:'Not allowed offline'}); return; }
      var d=id?stf_doneGet_(id):null;
      if(d){ out.push({id:id, ok:true, saved:d.saved||0, error:'', errors:[], duplicate:true}); return; }
      var p=(it&&it.p)||{}, r;
      try{
        if(fn==='stf_saveAttendance') r=stf_saveAttendance(token,p);
        else if(fn==='stf_saveMarks') r=stf_saveMarks(token,p);
        else if(fn==='stf_saveDispatch') r=stf_saveDispatch(token,p);
        else if(fn==='stf_saveLessonStatus') r=stf_saveLessonStatus(token,p);
        else if(fn==='stf_addHomework') r=stf_addHomework(token,p);
        else r=stf_saveTestMarks(token,p);
        if(r&&r.success&&id) stf_doneSet_(id,r);
        out.push({id:id, ok:!!(r&&r.success), saved:(r&&r.saved)||0,
          error:(r&&r.error)||'', errors:(r&&r.errors)||[]});
      }catch(e2){ out.push({id:id, ok:false, error:e2.message}); }
    });
    stf_log_(sc.name,'STF_SYNC',out.filter(function(x){ return x.ok; }).length+'/'+list.length+' synced');
    return {success:true, results:out};
  }catch(e){ return {success:false, error:e.message, results:[]}; }
}

// Login tokens are stored in Script Properties and never deleted unless used
// after expiry. Properties are capped (~500 KB), so purge old ones.
// Add a time-driven trigger: Triggers > Add > stf_purgeTokens > Day timer.
function stf_purgeTokens(){
  var props=PropertiesService.getScriptProperties(), all=props.getProperties();
  var limit=new Date().getTime()-STF_TOKEN_HOURS*3600000, n=0;
  Object.keys(all).forEach(function(k){
    if(k.indexOf('STF_T_')!==0) return;
    var at=0; try{ at=Number(JSON.parse(all[k]).at||0); }catch(e){}
    if(at<limit){ props.deleteProperty(k); n++; }
  });
  Logger.log('Purged '+n+' expired token(s)');
}
