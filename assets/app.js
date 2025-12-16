/* InternSync (local-only)
 * Shared helpers + storage + calculations.
 */

(function(){
  const STORAGE_KEY = "internsync:v1";
  const THEME_KEY = "internsync:theme";

  // Backend sync (Path B): same-origin Node API under /api.
  // Calculator simulation remains local-only (separate key in calculator page).
  const API_BASE = "api";
  const SERVER_REV_KEY = "internsync:serverRev";
  const SYNC_KEY = "default";

  let backendEnabled = false;
  let pushTimer = null;
  let pushing = false;

  function getTheme(){
    const t = localStorage.getItem(THEME_KEY);
    return (t === "dark" || t === "light") ? t : "light";
  }

  function applyTheme(theme){
    const t = (theme === "dark") ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", t);
    localStorage.setItem(THEME_KEY, t);
    for(const btn of document.querySelectorAll("[data-theme-toggle]")){
      btn.textContent = (t === "dark") ? "Light mode" : "Dark mode";
      btn.setAttribute("aria-pressed", t === "dark" ? "true" : "false");
    }
  }

  function initThemeToggle(){
    // Apply before first paint where possible.
    applyTheme(getTheme());
    for(const btn of document.querySelectorAll("[data-theme-toggle]")){
      btn.addEventListener("click", ()=>{
        const current = document.documentElement.getAttribute("data-theme") || "light";
        applyTheme(current === "dark" ? "light" : "dark");
      });
    }
  }

  function nowIso(){
    return new Date().toISOString();
  }

  function clampNumber(n, fallback){
    const x = Number(n);
    return Number.isFinite(x) ? x : fallback;
  }

  function pad2(n){
    return String(n).padStart(2, "0");
  }

  function isoDateFromDate(d){
    const year = d.getFullYear();
    const month = pad2(d.getMonth() + 1);
    const day = pad2(d.getDate());
    return `${year}-${month}-${day}`;
  }

  function parseIsoDate(iso){
    // ISO date-only parsing: treat as local date.
    const [y,m,d] = String(iso || "").split("-").map(Number);
    if(!y || !m || !d) return null;
    const dt = new Date(y, m-1, d);
    if(dt.getFullYear() !== y || dt.getMonth() !== (m-1) || dt.getDate() !== d) return null;
    return dt;
  }

  function parseTimeToMinutes(timeStr){
    // Accept simple manual formats: "H:MM", "HH:MM", or "HHMM".
    if(!timeStr) return null;
    const raw = String(timeStr).trim();
    if(!raw) return null;

    let hh = null;
    let mm = null;

    if(raw.includes(":")){
      const parts = raw.split(":");
      if(parts.length !== 2) return null;
      hh = Number(parts[0]);
      mm = Number(parts[1]);
    }else if(/^[0-9]{3,4}$/.test(raw)){
      // 930 -> 9:30, 0930 -> 9:30
      const padded = raw.padStart(4, "0");
      hh = Number(padded.slice(0,2));
      mm = Number(padded.slice(2,4));
    }else{
      return null;
    }

    if(!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
    if(hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  }

  function minutesToHhMm(mins){
    const m = Math.max(0, Math.floor(mins));
    const hh = Math.floor(m / 60);
    const mm = m % 60;
    return `${pad2(hh)}:${pad2(mm)}`;
  }

  function formatDateLong(d){
    return d.toLocaleDateString(undefined, { year:"numeric", month:"short", day:"numeric" });
  }

  function formatDateMedium(d){
    return d.toLocaleDateString(undefined, { year:"numeric", month:"short", day:"numeric" });
  }

  function formatTime12hFromMinutes(mins){
    const m = Math.max(0, Math.floor(mins));
    const hh = Math.floor(m / 60) % 24;
    const mm = m % 60;
    const suffix = hh >= 12 ? "PM" : "AM";
    const h12 = ((hh + 11) % 12) + 1;
    return `${h12}:${pad2(mm)} ${suffix}`;
  }

  function roundToQuarterHours(hours){
    return Math.round(hours * 4) / 4;
  }

  function generateId(){
    // Simple enough for local-only.
    return `p_${Math.random().toString(16).slice(2)}_${Date.now().toString(16)}`;
  }

  function defaultWorkdays(){
    return { mon:true, tue:true, wed:true, thu:true, fri:true, sat:false, sun:false };
  }

  function emptyStore(){
    return {
      version: 1,
      activeProfileId: null,
      profiles: {},
      workLogs: {},
      absences: {}
    };
  }

  function getLocalServerRev(){
    const raw = localStorage.getItem(SERVER_REV_KEY);
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }

  function setLocalServerRev(rev){
    const n = Number(rev);
    if(!Number.isFinite(n)) return;
    localStorage.setItem(SERVER_REV_KEY, String(Math.max(0, Math.floor(n))));
  }

  function dispatchStoreUpdated(){
    window.dispatchEvent(new CustomEvent("internsync:storeUpdated"));
  }

  function loadStoreLocal(){
    try{
      const raw = localStorage.getItem(STORAGE_KEY);
      if(!raw) return emptyStore();
      const parsed = JSON.parse(raw);
      if(!parsed || parsed.version !== 1) return emptyStore();
      parsed.profiles ||= {};
      parsed.workLogs ||= {};
      parsed.absences ||= {};
      return parsed;
    }catch{
      return emptyStore();
    }
  }

  function saveStoreLocal(store){
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  }

  async function backendHealthOk(){
    if(location.protocol === "file:") return false;
    try{
      const res = await fetch(`${API_BASE}/health`, { cache: "no-store" });
      if(!res.ok) return false;
      const data = await res.json();
      return Boolean(data?.ok);
    }catch{
      return false;
    }
  }

  async function fetchServerStore(){
    const res = await fetch(`${API_BASE}/store?sync_key=${encodeURIComponent(SYNC_KEY)}`, { cache: "no-store" });
    const data = await res.json().catch(()=>null);
    if(!res.ok || !data?.ok) throw new Error(data?.error?.message || "Failed to fetch store");
    const rev = Number(data?.server?.rev);
    return {
      rev: Number.isFinite(rev) ? rev : 0,
      store: data.store
    };
  }

  async function pushServerStore(store, expectedRev){
    const res = await fetch(`${API_BASE}/store`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sync_key: SYNC_KEY, expected_rev: expectedRev, store })
    });
    const data = await res.json().catch(()=>null);
    if(res.status === 409 && data?.error?.code === "REV_CONFLICT"){
      const err = new Error("REV_CONFLICT");
      err.code = "REV_CONFLICT";
      err.server_rev = data?.error?.server_rev;
      throw err;
    }
    if(!res.ok || !data?.ok) throw new Error(data?.error?.message || "Failed to push store");
    const rev = Number(data?.server?.rev);
    return Number.isFinite(rev) ? rev : expectedRev;
  }

  function isEmptyServerStore(s){
    const profilesCount = Object.keys(s?.profiles || {}).length;
    const logsCount = Object.keys(s?.workLogs || {}).length;
    const absCount = Object.keys(s?.absences || {}).length;
    return profilesCount === 0 && logsCount === 0 && absCount === 0;
  }

  async function initBackendSync(){
    const ok = await backendHealthOk();
    backendEnabled = ok;
    if(!backendEnabled) return;

    try{
      const local = loadStoreLocal();
      const localRev = getLocalServerRev();

      const { rev: serverRev, store: serverStore } = await fetchServerStore();
      const serverEmpty = isEmptyServerStore(serverStore);
      const localEmpty = isEmptyServerStore(local);

      // If server is empty but local has data, seed the server.
      if(serverRev === 0 && serverEmpty && !localEmpty){
        const newRev = await pushServerStore(local, 0);
        setLocalServerRev(newRev);
        return;
      }

      // If this is the first backend-enabled run, prefer server snapshot when it has data.
      if(localRev === 0 && !serverEmpty){
        saveStoreLocal(serverStore);
        setLocalServerRev(serverRev);
        dispatchStoreUpdated();
        return;
      }

      // If server is newer, overwrite local.
      if(serverRev > localRev){
        saveStoreLocal(serverStore);
        setLocalServerRev(serverRev);
        dispatchStoreUpdated();
      }
    }catch{
      // Silent fail; app continues local-only.
    }
  }

  function schedulePushToServer(store){
    if(!backendEnabled) return;
    if(pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(async ()=>{
      if(pushing) return;
      pushing = true;
      try{
        const expectedRev = getLocalServerRev();
        const newRev = await pushServerStore(store, expectedRev);
        setLocalServerRev(newRev);
      }catch(err){
        if(err?.code === "REV_CONFLICT"){
          try{
            const { rev: serverRev, store: serverStore } = await fetchServerStore();
            saveStoreLocal(serverStore);
            setLocalServerRev(serverRev);
            dispatchStoreUpdated();
          }catch{
            // ignore
          }
        }
      }finally{
        pushing = false;
      }
    }, 450);
  }

  function loadStore(){
    return loadStoreLocal();
  }

  function saveStore(store){
    saveStoreLocal(store);
    schedulePushToServer(store);
  }

  function getActiveProfile(store){
    const id = store.activeProfileId;
    if(id && store.profiles[id]) return store.profiles[id];
    const ids = Object.keys(store.profiles);
    if(ids.length === 0) return null;
    store.activeProfileId = ids[0];
    return store.profiles[store.activeProfileId] || null;
  }

  function ensureWorkLogsProfile(store, profileId){
    store.workLogs[profileId] ||= {};
    return store.workLogs[profileId];
  }

  function ensureAbsencesProfile(store, profileId){
    store.absences[profileId] ||= {};
    return store.absences[profileId];
  }

  function setAbsent(store, profileId, dateIso, isAbsent){
    const date = String(dateIso || "");
    const dt = parseIsoDate(date);
    if(!dt) throw new Error("Invalid date");
    const perProfile = ensureAbsencesProfile(store, profileId);
    if(isAbsent){
      perProfile[date] = true;
    }else{
      delete perProfile[date];
    }
  }

  function isAbsent(store, profileId, dateIso){
    const perProfile = ensureAbsencesProfile(store, profileId);
    return Boolean(perProfile[String(dateIso || "")]);
  }

  function upsertProfile(store, profile){
    const isNew = !profile.id;
    const id = profile.id || generateId();
    const createdAt = isNew ? nowIso() : (store.profiles[id]?.createdAt || nowIso());
    const merged = {
      id,
      name: String(profile.name || "").trim(),
      jobDescription: String(profile.jobDescription || "").trim(),
      hoursRequired: clampNumber(profile.hoursRequired, 0),
      startDate: String(profile.startDate || ""),
      expectedDailyHours: clampNumber(profile.expectedDailyHours, 0),
      workdays: profile.workdays || defaultWorkdays(),
      company: String(profile.company || ""),
      school: String(profile.school || ""),
      requirements: String(profile.requirements || ""),
      createdAt,
      updatedAt: nowIso()
    };

    store.profiles[id] = merged;
    store.activeProfileId = id;
    ensureWorkLogsProfile(store, id);
    return merged;
  }

  function deleteProfile(store, profileId){
    if(!store.profiles[profileId]) return;
    delete store.profiles[profileId];
    delete store.workLogs[profileId];
    if(store.activeProfileId === profileId){
      const ids = Object.keys(store.profiles);
      store.activeProfileId = ids[0] || null;
    }
  }

  function normalizeBreak(b){
    const start = parseTimeToMinutes(b?.startTime);
    const end = parseTimeToMinutes(b?.endTime);
    return {
      startTime: b?.startTime || "",
      endTime: b?.endTime || "",
      description: String(b?.description || "").trim(),
      _start: start,
      _end: end
    };
  }

  function computeWorkedMinutes(log){
    const start = parseTimeToMinutes(log?.startTime);
    const end = parseTimeToMinutes(log?.endTime);
    const overtimeMinutes = Math.max(0, clampNumber(log?.overtimeHours, 0) * 60);

    // If no valid base range, allow overtime-only logs.
    if(start === null || end === null) return overtimeMinutes;

    // Strict: end must be after start.
    const total = end - start;
    if(total <= 0) return overtimeMinutes;

    const breaks = Array.isArray(log?.breaks) ? log.breaks : [];
    let breakMinutes = 0;
    for(const br of breaks){
      const s = parseTimeToMinutes(br?.startTime);
      const e = parseTimeToMinutes(br?.endTime);
      if(s === null || e === null) continue;
      const dur = e - s;
      if(dur <= 0) continue;
      breakMinutes += dur;
    }
    const net = Math.max(0, total - breakMinutes);
    return net + overtimeMinutes;
  }

  function upsertWorkLog(store, profileId, dateIso, log){
    const date = String(dateIso || "");
    const dt = parseIsoDate(date);
    if(!dt) throw new Error("Invalid date");

    const perProfile = ensureWorkLogsProfile(store, profileId);
    const normalized = {
      date,
      startTime: String(log?.startTime || ""),
      endTime: String(log?.endTime || ""),
      breaks: Array.isArray(log?.breaks) ? log.breaks.map(normalizeBreak).map(({startTime,endTime,description})=>({startTime,endTime,description})) : [],
      notes: String(log?.notes || ""),
      overtimeHours: clampNumber(log?.overtimeHours, 0)
    };

    // If no start/end at all and no breaks/notes, treat as delete.
    const hasMeaningful = Boolean(
      normalized.startTime ||
      normalized.endTime ||
      normalized.notes ||
      (normalized.breaks && normalized.breaks.length) ||
      (normalized.overtimeHours > 0)
    );
    if(!hasMeaningful){
      delete perProfile[date];
      return null;
    }

    perProfile[date] = normalized;
    return normalized;
  }

  function deleteWorkLog(store, profileId, dateIso){
    const perProfile = ensureWorkLogsProfile(store, profileId);
    delete perProfile[String(dateIso || "")];
  }

  function listWorkLogsSorted(store, profileId){
    const perProfile = ensureWorkLogsProfile(store, profileId);
    const logs = Object.values(perProfile);
    logs.sort((a,b)=> String(a.date).localeCompare(String(b.date)));
    return logs;
  }

  function computeTotals(store, profileId){
    const logs = listWorkLogsSorted(store, profileId);
    let totalMinutes = 0;
    let dayCount = 0;
    for(const log of logs){
      const mins = computeWorkedMinutes(log);
      if(mins > 0) dayCount += 1;
      totalMinutes += mins;
    }
    return {
      totalMinutes,
      totalHours: totalMinutes / 60,
      dayCount
    };
  }

  function isWorkday(profile, dateObj){
    const dow = dateObj.getDay(); // 0 sun..6 sat
    const map = ["sun","mon","tue","wed","thu","fri","sat"];
    const key = map[dow];
    return Boolean(profile?.workdays?.[key]);
  }

  function computeFinishDate(store, profileId){
    const profile = store.profiles[profileId];
    if(!profile) return null;

    const required = clampNumber(profile.hoursRequired, 0);
    const expectedDaily = clampNumber(profile.expectedDailyHours, 0);
    const startDate = parseIsoDate(profile.startDate);
    if(!required || !expectedDaily || !startDate) return null;

    const logsByDate = ensureWorkLogsProfile(store, profileId);
    const absencesByDate = ensureAbsencesProfile(store, profileId);

    let accumulatedHours = 0;
    let cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());

    // Safety to avoid infinite loops if expectedDailyHours is 0.
    const maxDays = 3660; // ~10 years

    for(let i=0; i<maxDays; i++){
      const iso = isoDateFromDate(cursor);
      const logged = logsByDate[iso];
      const absent = Boolean(absencesByDate[iso]);

      if(logged){
        accumulatedHours += computeWorkedMinutes(logged) / 60;
      }else if(!absent && isWorkday(profile, cursor)){
        accumulatedHours += expectedDaily;
      }

      if(accumulatedHours >= required){
        return new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
      }

      cursor.setDate(cursor.getDate() + 1);
    }

    return null;
  }

  function formatHours(hours){
    const h = roundToQuarterHours(clampNumber(hours, 0));
    if(Number.isInteger(h)) return `${h} Hours`;
    return `${h} Hours`;
  }

  function formatHoursCompact(hours){
    const h = roundToQuarterHours(clampNumber(hours, 0));
    return Number.isInteger(h) ? `${h}` : `${h}`;
  }

  function setSelectOptions(selectEl, options, value){
    selectEl.innerHTML = "";
    for(const opt of options){
      const o = document.createElement("option");
      o.value = opt.value;
      o.textContent = opt.label;
      selectEl.appendChild(o);
    }
    if(value) selectEl.value = value;
  }

  function renderBreakRow(container, breakObj, onRemove){
    const row = document.createElement("div");
    row.className = "breakRow";

    const startField = document.createElement("label");
    startField.className = "field";
    startField.innerHTML = `<span class="field__label">From</span>`;
    const startInput = document.createElement("input");
    startInput.className = "input";
    startInput.type = "time";
    startInput.step = "60";
    startInput.value = breakObj.startTime || "";
    startField.appendChild(startInput);

    const endField = document.createElement("label");
    endField.className = "field";
    endField.innerHTML = `<span class="field__label">To</span>`;
    const endInput = document.createElement("input");
    endInput.className = "input";
    endInput.type = "time";
    endInput.step = "60";
    endInput.value = breakObj.endTime || "";
    endField.appendChild(endInput);

    const descField = document.createElement("label");
    descField.className = "field";
    descField.innerHTML = `<span class="field__label">Description</span>`;
    const descInput = document.createElement("input");
    descInput.className = "input";
    descInput.type = "text";
    descInput.placeholder = "e.g., Lunch Break";
    descInput.value = breakObj.description || "";
    descField.appendChild(descInput);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn breakRow__remove";
    removeBtn.textContent = "Remove";
    removeBtn.addEventListener("click", ()=> onRemove(row));

    row.appendChild(startField);
    row.appendChild(endField);
    row.appendChild(descField);
    row.appendChild(removeBtn);

    container.appendChild(row);

    return {
      row,
      getValue: ()=> ({
        startTime: startInput.value,
        endTime: endInput.value,
        description: descInput.value
      }),
      onChange: (fn)=>{
        startInput.addEventListener("input", fn);
        endInput.addEventListener("input", fn);
        descInput.addEventListener("input", fn);
      }
    };
  }

  // Expose a small API on window.
  window.InternSync = {
    STORAGE_KEY,
    THEME_KEY,
    initThemeToggle,
    initBackendSync,
    loadStore,
    saveStore,
    getActiveProfile,
    upsertProfile,
    deleteProfile,
    upsertWorkLog,
    deleteWorkLog,
    setAbsent,
    isAbsent,
    listWorkLogsSorted,
    computeWorkedMinutes,
    computeTotals,
    computeFinishDate,
    formatDateLong,
    formatDateMedium,
    parseIsoDate,
    isoDateFromDate,
    parseTimeToMinutes,
    minutesToHhMm,
    formatTime12hFromMinutes,
    formatHours,
    formatHoursCompact,
    setSelectOptions,
    renderBreakRow,
    defaultWorkdays
  };

  if(document.readyState === "loading"){
    document.addEventListener("DOMContentLoaded", ()=>{
      initThemeToggle();
      // Backend sync is best-effort; local-only still works.
      initBackendSync();
    });
  }else{
    initThemeToggle();
    initBackendSync();
  }
})();
