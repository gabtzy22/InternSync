(function(){
  const {
    loadStore, saveStore, getActiveProfile,
    setSelectOptions,
    upsertWorkLog, deleteWorkLog,
    setAbsent, isAbsent,
    computeWorkedMinutes, computeTotals, computeFinishDate,
    isoDateFromDate, parseIsoDate,
    formatDateMedium, formatHoursCompact,
    renderBreakRow,
    parseTimeToMinutes
  } = window.InternSync;

  const CLIPBOARD_KEY = "internsync:calendarClipboard:v1";

  const profileSelect = document.getElementById("profileSelect");

  const prevMonthBtn = document.getElementById("prevMonth");
  const nextMonthBtn = document.getElementById("nextMonth");
  const todayBtn = document.getElementById("today");
  const monthLabel = document.getElementById("monthLabel");
  const calendarGrid = document.getElementById("calendarGrid");

  const selectedDateLabel = document.getElementById("selectedDateLabel");
  const form = document.getElementById("dayForm");
  const isAbsentEl = document.getElementById("isAbsent");
  const startTimeEl = document.getElementById("startTime");
  const endTimeEl = document.getElementById("endTime");
  const overtimeHoursEl = document.getElementById("overtimeHours");
  const notesEl = document.getElementById("notes");
  const breaksWrap = document.getElementById("breaks");
  const addBreakBtn = document.getElementById("addBreak");
  const deleteDayBtn = document.getElementById("deleteDay");
  const computedHoursEl = document.getElementById("computedHours");
  const formErrorEl = document.getElementById("formError");
  const copyDayBtn = document.getElementById("copyDay");
  const pasteDayBtn = document.getElementById("pasteDay");

  const finishPill = document.getElementById("finishPill");
  const totalPill = document.getElementById("totalPill");

  let store = loadStore();
  let viewDate = new Date();
  viewDate = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1);

  let selectedIso = null;
  let breakRows = [];

  function renderProfileSelect(){
    const profiles = Object.values(store.profiles);
    profiles.sort((a,b)=> String(a.name).localeCompare(String(b.name)));

    if(profiles.length === 0){
      setSelectOptions(profileSelect, [{value:"", label:"No profiles (go to Main)"}], "");
      profileSelect.disabled = true;
      return;
    }

    profileSelect.disabled = false;
    setSelectOptions(profileSelect, profiles.map(p=>({value:p.id, label:p.name || "(Unnamed profile)"})), store.activeProfileId);
  }

  function setActiveProfile(id){
    store.activeProfileId = id;
    saveStore(store);
    refreshAll();
  }

  function clearBreaks(){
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

  function getBreakValues(){
    return breakRows.map(r=>r.getValue()).filter(b=> b.startTime || b.endTime || b.description);
  }

  function showError(message){
    if(!formErrorEl) return;
    formErrorEl.textContent = message || "";
    formErrorEl.hidden = !message;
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

  function getDraft(){
    return {
      isAbsent: Boolean(isAbsentEl.checked),
      startTime: startTimeEl.value,
      endTime: endTimeEl.value,
      breaks: getBreakValues(),
      notes: notesEl.value,
      overtimeHours: overtimeHoursEl.value
    };
  }

  function applyDraft(draft){
    isAbsentEl.checked = Boolean(draft?.isAbsent);
    setInputsEnabled(!isAbsentEl.checked);

    startTimeEl.value = draft?.startTime || "";
    endTimeEl.value = draft?.endTime || "";
    notesEl.value = draft?.notes || "";
    overtimeHoursEl.value = (draft?.overtimeHours ?? "");

    clearBreaks();
    const breaks = Array.isArray(draft?.breaks) ? draft.breaks : [];
    if(breaks.length === 0){
      addBreak();
    }else{
      for(const br of breaks) addBreak(br);
    }

    // Mirror existing behavior: absent disables and clears overtime.
    if(isAbsentEl.checked){
      overtimeHoursEl.value = "";
    }
    renderComputed();
  }

  function validateDay(){
    if(isAbsentEl.checked) return null;

    const overtimeH = Number(overtimeHoursEl?.value || 0);
    if(!Number.isFinite(overtimeH) || overtimeH < 0){
      return "Overtime must be 0 or more.";
    }

    const startVal = startTimeEl.value;
    const endVal = endTimeEl.value;
    const breaks = getBreakValues();

    const anyBase = Boolean(startVal || endVal || breaks.length);
    if(!anyBase) return null; // allow overtime-only

    if(!startVal || !endVal){
      return "Please select both start and end time.";
    }

    const startM = parseTimeToMinutes(startVal);
    const endM = parseTimeToMinutes(endVal);
    if(startM === null || endM === null){
      return "Start/end time must be valid.";
    }
    if(endM <= startM){
      return "End time must be after start time.";
    }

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

  function renderComputed(){
    if(isAbsentEl.checked){
      computedHoursEl.textContent = `Hours: 0 h`;
      showError(null);
      return;
    }
    const err = validateDay();
    showError(err);
    const log = { startTime: startTimeEl.value, endTime: endTimeEl.value, breaks: getBreakValues(), overtimeHours: overtimeHoursEl?.value };
    const h = computeWorkedMinutes(log) / 60;
    computedHoursEl.textContent = `Hours: ${formatHoursCompact(h)} h`;
  }

  function setInputsEnabled(enabled){
    startTimeEl.disabled = !enabled;
    endTimeEl.disabled = !enabled;
    overtimeHoursEl.disabled = !enabled;
    notesEl.disabled = !enabled;
    addBreakBtn.disabled = !enabled;
    for(const input of breaksWrap.querySelectorAll("input, button")){
      if(input === addBreakBtn) continue;
      input.disabled = !enabled;
    }
  }

  function loadDayIntoForm(dateIso){
    selectedIso = dateIso;
    const dt = parseIsoDate(dateIso);
    selectedDateLabel.textContent = dt ? formatDateMedium(dt) : "Selected date";

    const active = getActiveProfile(store);
    if(!active){
      form.reset();
      clearBreaks();
      addBreak();
      deleteDayBtn.disabled = true;
      renderComputed();
      return;
    }

    const existing = store.workLogs?.[active.id]?.[dateIso];
    const absent = isAbsent(store, active.id, dateIso);
    isAbsentEl.checked = absent;

    if(existing){
      startTimeEl.value = existing.startTime || "";
      endTimeEl.value = existing.endTime || "";
      notesEl.value = existing.notes || "";
      overtimeHoursEl.value = (existing.overtimeHours ?? "");
      clearBreaks();
      const breaks = Array.isArray(existing.breaks) ? existing.breaks : [];
      if(breaks.length === 0) addBreak();
      for(const br of breaks) addBreak(br);
      deleteDayBtn.disabled = false;
    }else{
      startTimeEl.value = "";
      endTimeEl.value = "";
      notesEl.value = "";
      overtimeHoursEl.value = "";
      clearBreaks();
      addBreak();
      deleteDayBtn.disabled = true;
    }

    setInputsEnabled(!isAbsentEl.checked);
    showError(null);
    renderComputed();
  }

  function mondayFirstIndex(dateObj){
    // Convert JS getDay (Sun=0..Sat=6) to Monday-first index (Mon=0..Sun=6)
    return (dateObj.getDay() + 6) % 7;
  }

  function renderHeaderPills(){
    const active = getActiveProfile(store);
    if(!active){
      finishPill.textContent = "Finish: —";
      totalPill.textContent = "Total: —";
      return;
    }

    const totals = computeTotals(store, active.id);
    const finish = computeFinishDate(store, active.id);
    finishPill.textContent = `Finish: ${finish ? formatDateMedium(finish) : "—"}`;
    totalPill.textContent = `Total: ${formatHoursCompact(totals.totalHours)} h`;
  }

  function renderCalendar(){
    const active = getActiveProfile(store);

    const monthName = viewDate.toLocaleDateString(undefined, { month:"long", year:"numeric" });
    monthLabel.textContent = monthName;

    calendarGrid.innerHTML = "";

    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const first = new Date(year, month, 1);
    const firstIdx = mondayFirstIndex(first);
    const start = new Date(year, month, 1 - firstIdx);

    const finish = active ? computeFinishDate(store, active.id) : null;
    const finishIso = finish ? isoDateFromDate(finish) : null;

    const todayIso = isoDateFromDate(new Date());

    // 6 weeks grid
    for(let i=0; i<42; i++){
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const iso = isoDateFromDate(d);
      const inMonth = d.getMonth() === month;

      const cell = document.createElement("div");
      cell.className = "calendar__cell";
      if(!inMonth) cell.classList.add("calendar__cell--muted");
      if(iso === todayIso) cell.classList.add("calendar__cell--today");
      if(iso === selectedIso) cell.classList.add("calendar__cell--selected");
      if(finishIso && iso === finishIso) cell.classList.add("calendar__cell--finish");

      const dateEl = document.createElement("div");
      dateEl.className = "calendar__date";
      dateEl.textContent = String(d.getDate());

      const badges = document.createElement("div");
      badges.className = "calendar__badges";

      if(active){
        const log = store.workLogs?.[active.id]?.[iso];
        if(log){
          const h = computeWorkedMinutes(log) / 60;
          const b = document.createElement("div");
          b.className = "badge badge--hours";
          b.textContent = `${formatHoursCompact(h)} h`;
          badges.appendChild(b);
        }

        const absent = Boolean(store.absences?.[active.id]?.[iso]);
        if(absent){
          cell.classList.add("calendar__cell--absent");
          const b3 = document.createElement("div");
          b3.className = "badge badge--absent";
          b3.textContent = "Unavailable";
          badges.appendChild(b3);
        }
      }

      if(finishIso && iso === finishIso){
        const b2 = document.createElement("div");
        b2.className = "badge badge--finish";
        b2.textContent = "Finish";
        badges.appendChild(b2);
      }

      cell.appendChild(dateEl);
      cell.appendChild(badges);

      cell.addEventListener("click", ()=>{
        loadDayIntoForm(iso);
        renderCalendar();
      });

      calendarGrid.appendChild(cell);
    }

    renderHeaderPills();
  }

  function refreshAll(){
    store = loadStore();
    renderProfileSelect();
    const active = getActiveProfile(store);
    if(active) profileSelect.value = active.id;

    renderCalendar();

    if(!selectedIso){
      selectedIso = isoDateFromDate(new Date());
    }
    loadDayIntoForm(selectedIso);
  }

  prevMonthBtn.addEventListener("click", ()=>{
    viewDate = new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1);
    renderCalendar();
  });

  nextMonthBtn.addEventListener("click", ()=>{
    viewDate = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1);
    renderCalendar();
  });

  todayBtn.addEventListener("click", ()=>{
    const now = new Date();
    viewDate = new Date(now.getFullYear(), now.getMonth(), 1);
    selectedIso = isoDateFromDate(now);
    loadDayIntoForm(selectedIso);
    renderCalendar();
  });

  profileSelect.addEventListener("change", ()=>{
    const id = profileSelect.value;
    if(!id) return;
    setActiveProfile(id);
  });

  addBreakBtn.addEventListener("click", ()=>{
    addBreak();
  });

  isAbsentEl.addEventListener("change", ()=>{
    setInputsEnabled(!isAbsentEl.checked);
    if(isAbsentEl.checked){
      overtimeHoursEl.value = "";
    }
    renderComputed();
  });

  startTimeEl.addEventListener("input", renderComputed);
  endTimeEl.addEventListener("input", renderComputed);
  overtimeHoursEl.addEventListener("input", renderComputed);
  notesEl.addEventListener("input", ()=>{});

  deleteDayBtn.addEventListener("click", ()=>{
    const active = getActiveProfile(store);
    if(!active || !selectedIso) return;
    const ok = confirm("Delete this day log?");
    if(!ok) return;
    deleteWorkLog(store, active.id, selectedIso);
    saveStore(store);
    loadDayIntoForm(selectedIso);
    renderCalendar();
  });

  form.addEventListener("submit", (e)=>{
    e.preventDefault();
    const active = getActiveProfile(store);
    if(!active){
      alert("Create a profile on the Main page first.");
      return;
    }
    if(!selectedIso){
      alert("Select a date first.");
      return;
    }

    try{
      if(isAbsentEl.checked){
        // Mark as unavailable and clear any work log for that day.
        setAbsent(store, active.id, selectedIso, true);
        deleteWorkLog(store, active.id, selectedIso);
      }else{
        const validationError = validateDay();
        if(validationError){
          showError(validationError);
          return;
        }
        setAbsent(store, active.id, selectedIso, false);
        upsertWorkLog(store, active.id, selectedIso, {
          startTime: startTimeEl.value,
          endTime: endTimeEl.value,
          breaks: getBreakValues(),
          notes: notesEl.value,
          overtimeHours: overtimeHoursEl.value
        });
      }
      saveStore(store);
      loadDayIntoForm(selectedIso);
      renderCalendar();
    }catch(err){
      alert(String(err?.message || err));
    }
  });

  copyDayBtn?.addEventListener("click", ()=>{
    showError(null);
    const active = getActiveProfile(store);
    if(!active || !selectedIso){
      showError("Select a date first.");
      return;
    }
    saveClipboard({
      savedAt: new Date().toISOString(),
      draft: getDraft()
    });
  });

  pasteDayBtn?.addEventListener("click", ()=>{
    showError(null);
    const active = getActiveProfile(store);
    if(!active){
      alert("Create a profile on the Main page first.");
      return;
    }
    if(!selectedIso){
      showError("Select a date first.");
      return;
    }

    const clip = loadClipboard();
    if(!clip?.draft){
      showError("Nothing copied yet. Click Copy day first.");
      return;
    }

    const targetHasLog = Boolean(store.workLogs?.[active.id]?.[selectedIso]);
    const targetAbsent = isAbsent(store, active.id, selectedIso);
    if(targetHasLog || targetAbsent){
      const ok = confirm("This date already has saved data. Overwrite it with the copied day?");
      if(!ok) return;
    }

    applyDraft(clip.draft);

    try{
      if(isAbsentEl.checked){
        setAbsent(store, active.id, selectedIso, true);
        deleteWorkLog(store, active.id, selectedIso);
      }else{
        const validationError = validateDay();
        if(validationError){
          showError(validationError);
          return;
        }
        setAbsent(store, active.id, selectedIso, false);
        upsertWorkLog(store, active.id, selectedIso, {
          startTime: startTimeEl.value,
          endTime: endTimeEl.value,
          breaks: getBreakValues(),
          notes: notesEl.value,
          overtimeHours: overtimeHoursEl.value
        });
      }
      saveStore(store);
      loadDayIntoForm(selectedIso);
      renderCalendar();
    }catch(err){
      showError(String(err?.message || err));
    }
  });

  // Initial
  refreshAll();

  window.addEventListener("internsync:storeUpdated", ()=>{
    refreshAll();
  });
})();
