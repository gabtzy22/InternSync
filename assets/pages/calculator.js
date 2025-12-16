(function(){
  const {
    loadStore, saveStore, getActiveProfile,
    setSelectOptions,
    upsertWorkLog, deleteWorkLog,
    computeWorkedMinutes, computeTotals, computeFinishDate,
    listWorkLogsSorted,
    parseIsoDate, formatDateMedium, isoDateFromDate,
    formatTime12hFromMinutes, parseTimeToMinutes,
    formatHoursCompact,
    renderBreakRow
  } = window.InternSync;

  const CLIPBOARD_KEY = "internsync:calculatorClipboard:v1";
  const SIM_KEY = "internsync:calculatorSim:v1";

  const profileSelect = document.getElementById("profileSelect");

  const form = document.getElementById("logForm");
  const dateEl = document.getElementById("date");
  const startTimeEl = document.getElementById("startTime");
  const endTimeEl = document.getElementById("endTime");
  const overtimeHoursEl = document.getElementById("overtimeHours");
  const notesEl = document.getElementById("notes");
  const breaksWrap = document.getElementById("breaks");
  const addBreakBtn = document.getElementById("addBreak");
  const deleteLogBtn = document.getElementById("deleteLog");
  const computedHoursEl = document.getElementById("computedHours");
  const formErrorEl = document.getElementById("formError");
  const formNoticeEl = document.getElementById("formNotice");
  const copyDayBtn = document.getElementById("copyDay");
  const pasteDayBtn = document.getElementById("pasteDay");

  const attendanceLabel = document.getElementById("attendanceLabel");
  const attendanceList = document.getElementById("attendanceList");

  const statTotal = document.getElementById("statTotal");
  const statRemaining = document.getElementById("statRemaining");
  const statFinish = document.getElementById("statFinish");

  let profileStore = loadStore();
  let simStore = loadSimStore();
  let activeProfileId = resolveActiveProfileId();
  let breakRows = [];

  function loadSimStore(){
    try{
      const raw = localStorage.getItem(SIM_KEY);
      if(!raw) return { version: 1, activeProfileId: null, workLogs: {} };
      const parsed = JSON.parse(raw);
      if(!parsed || parsed.version !== 1) return { version: 1, activeProfileId: null, workLogs: {} };
      parsed.workLogs ||= {};
      return parsed;
    }catch{
      return { version: 1, activeProfileId: null, workLogs: {} };
    }
  }

  function saveSimStore(){
    localStorage.setItem(SIM_KEY, JSON.stringify(simStore));
  }

  function resolveActiveProfileId(){
    const ids = Object.keys(profileStore.profiles || {});
    if(ids.length === 0) return null;
    const preferred = simStore.activeProfileId;
    if(preferred && profileStore.profiles[preferred]) return preferred;
    return ids[0];
  }

  function getCalcStore(){
    // Simulation-only store: shares profile definitions but uses separate workLogs.
    return {
      version: 1,
      activeProfileId,
      profiles: profileStore.profiles,
      workLogs: simStore.workLogs,
      absences: {} // simulation ignores Calendar unavailability
    };
  }

  function getActiveProfileSafe(){
    if(!activeProfileId) return null;
    return profileStore.profiles?.[activeProfileId] || null;
  }

  function renderProfileSelect(){
    const profiles = Object.values(profileStore.profiles);
    profiles.sort((a,b)=> String(a.name).localeCompare(String(b.name)));

    if(profiles.length === 0){
      setSelectOptions(profileSelect, [{value:"", label:"No profiles (go to Main)"}], "");
      profileSelect.disabled = true;
      return;
    }

    profileSelect.disabled = false;
    setSelectOptions(profileSelect, profiles.map(p=>({value:p.id, label:p.name || "(Unnamed profile)"})), activeProfileId);
  }

  function setActiveProfile(id){
    activeProfileId = id;
    simStore.activeProfileId = id;
    saveSimStore();
    refreshAll();
  }

  function getBreakValues(){
    return breakRows.map(r=>r.getValue()).filter(b=> b.startTime || b.endTime || b.description);
  }

  function showError(message){
    if(!formErrorEl) return;
    formErrorEl.textContent = message || "";
    formErrorEl.hidden = !message;
  }

  function showNotice(message){
    if(!formNoticeEl) return;
    formNoticeEl.textContent = message || "";
    formNoticeEl.hidden = !message;
  }

  function clearMessages(){
    showError(null);
    showNotice(null);
  }

  function validateLog(){
    const startM = parseTimeToMinutes(startTimeEl.value);
    const endM = parseTimeToMinutes(endTimeEl.value);
    const overtimeH = Number(overtimeHoursEl?.value || 0);
    if(!Number.isFinite(overtimeH) || overtimeH < 0){
      return "Overtime must be 0 or more.";
    }

    if(startM === null || endM === null){
      return "Please select both start and end time.";
    }
    if(endM <= startM){
      return "End time must be after start time.";
    }

    const breaks = getBreakValues();
    for(const br of breaks){
      const hasAny = Boolean(br.startTime || br.endTime || br.description);
      if(!hasAny) continue;
      if(!br.startTime || !br.endTime){
        return "Each break needs both From and To.";
      }
      const bs = parseTimeToMinutes(br.startTime);
      const be = parseTimeToMinutes(br.endTime);
      if(bs === null || be === null){
        return "Break times must be valid.";
      }
      if(be <= bs){
        return "Break end must be after break start.";
      }
      if(bs < startM || be > endM){
        return "Breaks must be within your working time.";
      }
    }
    return null;
  }

  function getDraft(){
    return {
      startTime: startTimeEl.value,
      endTime: endTimeEl.value,
      breaks: getBreakValues(),
      notes: notesEl.value,
      overtimeHours: overtimeHoursEl.value
    };
  }

  function applyDraft(draft){
    startTimeEl.value = draft?.startTime || "";
    endTimeEl.value = draft?.endTime || "";
    notesEl.value = draft?.notes || "";
    overtimeHoursEl.value = (draft?.overtimeHours ?? "");

    clearBreaks();
    const breaks = Array.isArray(draft?.breaks) ? draft.breaks : [];
    if(breaks.length === 0){
      addBreak();
    }else{
      for(const br of breaks){
        addBreak(br);
      }
    }

    renderComputed();
  }

  function saveClipboard(payload){
    localStorage.setItem(CLIPBOARD_KEY, JSON.stringify(payload));
  }

  function loadClipboard(){
    try{
      const raw = localStorage.getItem(CLIPBOARD_KEY);
      if(!raw) return null;
      return JSON.parse(raw);
    }catch{
      return null;
    }
  }

  function computePreviewMinutes(){
    const log = {
      startTime: startTimeEl.value,
      endTime: endTimeEl.value,
      breaks: getBreakValues(),
      overtimeHours: overtimeHoursEl?.value
    };
    return computeWorkedMinutes(log);
  }

  function renderComputed(){
    // Calculator preview should be quiet: only show validation errors on Save.
    showNotice(null);

    const startM = parseTimeToMinutes(startTimeEl.value);
    const endM = parseTimeToMinutes(endTimeEl.value);
    const overtimeH = Number(overtimeHoursEl?.value || 0);

    if(startM === null || endM === null) {
      computedHoursEl.textContent = "Hours: —";
      return;
    }
    if(endM <= startM){
      computedHoursEl.textContent = "Hours: —";
      return;
    }
    if(!Number.isFinite(overtimeH) || overtimeH < 0){
      computedHoursEl.textContent = "Hours: —";
      return;
    }

    // If breaks are invalid, keep preview blank.
    const breaks = getBreakValues();
    for(const br of breaks){
      const hasAny = Boolean(br.startTime || br.endTime || br.description);
      if(!hasAny) continue;
      if(!br.startTime || !br.endTime){
        computedHoursEl.textContent = "Hours: —";
        return;
      }
      const bs = parseTimeToMinutes(br.startTime);
      const be = parseTimeToMinutes(br.endTime);
      if(bs === null || be === null || be <= bs){
        computedHoursEl.textContent = "Hours: —";
        return;
      }
      if(bs < startM || be > endM){
        computedHoursEl.textContent = "Hours: —";
        return;
      }
    }

    const mins = computePreviewMinutes();
    const hours = mins / 60;
    computedHoursEl.textContent = `Hours: ${formatHoursCompact(hours)} h`;
  }

  function clearBreaks(){
    // Remove existing break rows but keep header.
    for(const r of breakRows){
      r.row.remove();
    }
    breakRows = [];
  }

  function addBreak(b){
    const rowObj = renderBreakRow(breaksWrap, b || {startTime:"", endTime:"", description:""}, (rowEl)=>{
      breakRows = breakRows.filter(x=>x.row !== rowEl);
      rowEl.remove();
      renderComputed();
    });
    rowObj.onChange(renderComputed);
    breakRows.push(rowObj);
  }

  function loadLogIntoForm(dateIso){
    const active = getActiveProfileSafe();
    if(!active) return;

    const logs = simStore.workLogs?.[active.id] || {};
    const existing = logs[dateIso];

    dateEl.value = dateIso;

    if(existing){
      startTimeEl.value = existing.startTime || "";
      endTimeEl.value = existing.endTime || "";
      notesEl.value = existing.notes || "";
      overtimeHoursEl.value = (existing.overtimeHours ?? "");
      clearBreaks();
      const breaks = Array.isArray(existing.breaks) ? existing.breaks : [];
      if(breaks.length === 0) addBreak();
      for(const br of breaks){
        addBreak(br);
      }
      deleteLogBtn.disabled = false;
    }else{
      startTimeEl.value = "";
      endTimeEl.value = "";
      notesEl.value = "";
      overtimeHoursEl.value = "";
      clearBreaks();
      addBreak();
      deleteLogBtn.disabled = true;
    }

    showError(null);
    showNotice(null);
    renderComputed();
  }

  function renderStats(){
    const active = getActiveProfileSafe();
    if(!active){
      statTotal.textContent = "—";
      statRemaining.textContent = "—";
      statFinish.textContent = "—";
      return;
    }

    const calcStore = getCalcStore();
    const totals = computeTotals(calcStore, active.id);
    const remaining = Math.max(0, (active.hoursRequired || 0) - totals.totalHours);
    const finish = computeFinishDate(calcStore, active.id);

    statTotal.textContent = `${formatHoursCompact(totals.totalHours)} h`;
    statRemaining.textContent = `${formatHoursCompact(remaining)} h`;
    statFinish.textContent = finish ? formatDateMedium(finish) : "—";
  }

  function renderAttendance(){
    const active = getActiveProfileSafe();

    if(!active){
      attendanceList.innerHTML = `<div class="notice">Create a profile on the Main page first.</div>`;
      return;
    }

    const calcStore = getCalcStore();
    const logs = listWorkLogsSorted(calcStore, active.id);
    if(logs.length === 0){
      attendanceList.innerHTML = `<div class="notice">No logs yet. Add your first day on the left.</div>`;
      attendanceLabel.textContent = `OJT Attendance as of: —`;
      return;
    }

    const firstDt = parseIsoDate(logs[0].date);
    attendanceLabel.textContent = `OJT Attendance as of: ${firstDt ? formatDateMedium(firstDt) : "—"}`;

    attendanceList.innerHTML = "";

    for(const log of logs){
      const dt = parseIsoDate(log.date);
      if(!dt) continue;
      const startM = parseTimeToMinutes(log.startTime);
      const endM = parseTimeToMinutes(log.endTime);
      const workedH = computeWorkedMinutes(log) / 60;

      const line = document.createElement("div");
      line.className = "attendance__row";

      const left = document.createElement("div");
      left.className = "attendance__left";

      const main = document.createElement("div");
      main.className = "attendance__line";
      const dateText = dt.toLocaleDateString(undefined, { year:"numeric", month:"short", day:"numeric" });
      const startText = (startM === null) ? "—" : formatTime12hFromMinutes(startM);
      const endText = (endM === null) ? "—" : formatTime12hFromMinutes(endM);
      main.textContent = `${dateText} - ${startText} - ${endText} = ${formatHoursCompact(workedH)} Hours`;

      const sub = document.createElement("div");
      sub.className = "attendance__sub";
      const breakCount = Array.isArray(log.breaks) ? log.breaks.length : 0;
      const ot = Number(log.overtimeHours || 0);
      const otPart = (Number.isFinite(ot) && ot > 0) ? ` • OT: ${formatHoursCompact(ot)} h` : "";
      const notePart = log.notes ? ` • ${log.notes}` : "";
      sub.textContent = `${breakCount} break(s)${otPart}${notePart}`;

      left.appendChild(main);
      left.appendChild(sub);

      const actions = document.createElement("div");
      actions.className = "attendance__actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn--sm";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", ()=>{
        loadLogIntoForm(log.date);
        window.scrollTo({ top: 0, behavior: "smooth" });
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn--sm btn--danger";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", ()=>{
        const ok = confirm("Delete this simulated day log?");
        if(!ok) return;
        deleteWorkLog(simStore, active.id, log.date);
        saveSimStore();
        // If currently editing this date, clear form.
        if(dateEl.value === log.date){
          loadLogIntoForm(log.date);
        }
        renderStats();
        renderAttendance();
      });

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);

      line.appendChild(left);
      line.appendChild(actions);

      attendanceList.appendChild(line);
    }
  }

  function refreshAll(){
    profileStore = loadStore();
    simStore = loadSimStore();
    activeProfileId = resolveActiveProfileId();
    renderProfileSelect();
    const active = getActiveProfileSafe();
    if(active){
      profileSelect.value = active.id;
      // default to today
      const iso = isoDateFromDate(new Date());
      loadLogIntoForm(dateEl.value || iso);
    }else{
      form.reset();
      clearBreaks();
      addBreak();
      computedHoursEl.textContent = "Hours: —";
      deleteLogBtn.disabled = true;
      showError(null);
      showNotice(null);
      attendanceLabel.textContent = `OJT Attendance as of: —`;
    }
    renderStats();
    renderAttendance();
  }

  profileSelect.addEventListener("change", ()=>{
    const id = profileSelect.value;
    if(!id) return;
    setActiveProfile(id);
  });

  addBreakBtn.addEventListener("click", ()=>{
    addBreak();
  });

  copyDayBtn?.addEventListener("click", ()=>{
    clearMessages();
    const payload = {
      savedAt: new Date().toISOString(),
      draft: getDraft()
    };
    saveClipboard(payload);
    showNotice("Copied. Select another date and click Paste day.");
  });

  pasteDayBtn?.addEventListener("click", ()=>{
    clearMessages();
    const active = getActiveProfileSafe();
    if(!active){
      showError("Create a profile on the Main page first.");
      return;
    }
    const iso = dateEl.value;
    if(!iso){
      showError("Please select a date first.");
      return;
    }

    const clip = loadClipboard();
    if(!clip?.draft){
      showError("Nothing copied yet. Click Copy day first.");
      return;
    }

    const existing = simStore.workLogs?.[active.id]?.[iso];
    if(existing){
      const ok = confirm("This date already has a log. Overwrite it with the copied day?");
      if(!ok) return;
    }

    applyDraft(clip.draft);

    const validationError = validateLog();
    if(validationError){
      showError(validationError);
      return;
    }

    try{
      upsertWorkLog(simStore, active.id, iso, {
        ...getDraft()
      });
      saveSimStore();
      loadLogIntoForm(iso);
      renderStats();
      renderAttendance();
      showNotice("Pasted and saved.");
    }catch(err){
      showError(String(err?.message || err));
    }
  });

  dateEl.addEventListener("change", ()=>{
    if(dateEl.value) loadLogIntoForm(dateEl.value);
  });

  startTimeEl.addEventListener("input", renderComputed);
  endTimeEl.addEventListener("input", renderComputed);
  overtimeHoursEl.addEventListener("input", renderComputed);
  notesEl.addEventListener("input", ()=>{});

  deleteLogBtn.addEventListener("click", ()=>{
    const active = getActiveProfileSafe();
    if(!active) return;
    const iso = dateEl.value;
    if(!iso) return;
    const ok = confirm("Delete this day log?");
    if(!ok) return;
    deleteWorkLog(simStore, active.id, iso);
    saveSimStore();
    loadLogIntoForm(iso);
    renderStats();
    renderAttendance();
  });

  form.addEventListener("submit", (e)=>{
    e.preventDefault();
    clearMessages();
    const active = getActiveProfileSafe();
    if(!active){
      alert("Create a profile on the Main page first.");
      return;
    }

    const iso = dateEl.value;
    if(!iso){
      alert("Please select a date.");
      return;
    }

    const validationError = validateLog();
    if(validationError){
      showError(validationError);
      return;
    }

    try{
      upsertWorkLog(simStore, active.id, iso, {
        startTime: startTimeEl.value,
        endTime: endTimeEl.value,
        breaks: getBreakValues(),
        notes: notesEl.value,
        overtimeHours: overtimeHoursEl.value
      });
      saveSimStore();
      loadLogIntoForm(iso);
      renderStats();
      renderAttendance();
    }catch(err){
      alert(String(err?.message || err));
    }
  });

  // Initial
  const todayIso = isoDateFromDate(new Date());
  if(!dateEl.value) dateEl.value = todayIso;
  refreshAll();

  window.addEventListener("internsync:storeUpdated", ()=>{
    refreshAll();
  });
})();
