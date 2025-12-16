(function(){
  const {
    loadStore, saveStore, getActiveProfile,
    upsertProfile, deleteProfile,
    computeTotals, computeFinishDate,
    formatDateMedium, formatHoursCompact,
    setSelectOptions, defaultWorkdays
  } = window.InternSync;

  const profileSelect = document.getElementById("profileSelect");
  const newProfileBtn = document.getElementById("newProfileBtn");
  const deleteProfileBtn = document.getElementById("deleteProfileBtn");
  const profileStatus = document.getElementById("profileStatus");

  const profileForm = document.getElementById("profileForm");
  const profileName = document.getElementById("profileName");
  const hoursRequired = document.getElementById("hoursRequired");
  const jobDescription = document.getElementById("jobDescription");
  const startDate = document.getElementById("startDate");
  const expectedDailyHours = document.getElementById("expectedDailyHours");
  const company = document.getElementById("company");
  const school = document.getElementById("school");
  const requirements = document.getElementById("requirements");
  const workdaysWrap = document.getElementById("workdays");

  const statTotal = document.getElementById("statTotal");
  const statRemaining = document.getElementById("statRemaining");
  const statFinish = document.getElementById("statFinish");
  const statDays = document.getElementById("statDays");

  const DOWS = [
    { key:"mon", label:"Mon" },
    { key:"tue", label:"Tue" },
    { key:"wed", label:"Wed" },
    { key:"thu", label:"Thu" },
    { key:"fri", label:"Fri" },
    { key:"sat", label:"Sat" },
    { key:"sun", label:"Sun" }
  ];

  let store = loadStore();

  function notice(message, kind){
    profileStatus.innerHTML = "";
    if(!message) return;
    const div = document.createElement("div");
    div.className = `notice ${kind === "ok" ? "notice--ok" : kind === "danger" ? "notice--danger" : ""}`;
    div.textContent = message;
    profileStatus.appendChild(div);
  }

  function renderWorkdays(profile){
    workdaysWrap.innerHTML = "";
    const workdays = profile?.workdays || defaultWorkdays();
    for(const d of DOWS){
      const chip = document.createElement("label");
      chip.className = "chip";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = Boolean(workdays[d.key]);
      input.dataset.key = d.key;
      const span = document.createElement("span");
      span.className = "chip__label";
      span.textContent = d.label;
      chip.appendChild(input);
      chip.appendChild(span);
      workdaysWrap.appendChild(chip);
    }
  }

  function readWorkdays(){
    const out = defaultWorkdays();
    for(const input of workdaysWrap.querySelectorAll("input[type=checkbox]")){
      const key = input.dataset.key;
      out[key] = input.checked;
    }
    return out;
  }

  function renderProfileSelect(){
    const profiles = Object.values(store.profiles);
    profiles.sort((a,b)=> String(a.name).localeCompare(String(b.name)));
    if(profiles.length === 0){
      setSelectOptions(profileSelect, [{value:"", label:"No profiles yet"}], "");
      profileSelect.disabled = true;
      deleteProfileBtn.disabled = true;
      return;
    }

    profileSelect.disabled = false;
    deleteProfileBtn.disabled = false;

    setSelectOptions(
      profileSelect,
      profiles.map(p=>({ value:p.id, label:p.name || "(Unnamed profile)" })),
      store.activeProfileId
    );
  }

  function renderFormFromActiveProfile(){
    const active = getActiveProfile(store);
    if(!active){
      profileForm.reset();
      renderWorkdays(null);
      notice("Create your first profile to start tracking hours.", "");
      return;
    }

    notice("", "");
    profileName.value = active.name || "";
    hoursRequired.value = active.hoursRequired || "";
    jobDescription.value = active.jobDescription || "";
    startDate.value = active.startDate || "";
    expectedDailyHours.value = active.expectedDailyHours || "";
    company.value = active.company || "";
    school.value = active.school || "";
    requirements.value = active.requirements || "";
    renderWorkdays(active);
  }

  function renderStats(){
    const active = getActiveProfile(store);
    if(!active){
      statTotal.textContent = "—";
      statRemaining.textContent = "—";
      statFinish.textContent = "—";
      statDays.textContent = "—";
      return;
    }

    const totals = computeTotals(store, active.id);
    const totalHours = totals.totalHours;
    const remaining = Math.max(0, (active.hoursRequired || 0) - totalHours);
    const finish = computeFinishDate(store, active.id);

    statTotal.textContent = `${formatHoursCompact(totalHours)} h`;
    statRemaining.textContent = `${formatHoursCompact(remaining)} h`;
    statDays.textContent = String(totals.dayCount);
    statFinish.textContent = finish ? formatDateMedium(finish) : "—";
  }

  function setActiveProfile(profileId){
    store.activeProfileId = profileId;
    saveStore(store);
    renderProfileSelect();
    renderFormFromActiveProfile();
    renderStats();
  }

  function createNewProfile(){
    const dt = new Date();
    const iso = `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,"0")}-${String(dt.getDate()).padStart(2,"0")}`;
    const created = upsertProfile(store, {
      name: "New profile",
      jobDescription: "",
      hoursRequired: 0,
      startDate: iso,
      expectedDailyHours: 8,
      workdays: defaultWorkdays(),
      company: "",
      school: "",
      requirements: ""
    });
    saveStore(store);
    renderProfileSelect();
    setActiveProfile(created.id);
    notice("Profile created. Fill in details and Save.", "ok");
  }

  profileSelect.addEventListener("change", ()=>{
    const id = profileSelect.value;
    if(!id) return;
    setActiveProfile(id);
  });

  newProfileBtn.addEventListener("click", ()=>{
    createNewProfile();
  });

  deleteProfileBtn.addEventListener("click", ()=>{
    const active = getActiveProfile(store);
    if(!active) return;
    const ok = confirm(`Delete profile “${active.name || "(Unnamed)"}”? This also deletes its logs in this browser.`);
    if(!ok) return;
    deleteProfile(store, active.id);
    saveStore(store);
    renderProfileSelect();
    renderFormFromActiveProfile();
    renderStats();
    notice("Profile deleted.", "");
  });

  profileForm.addEventListener("submit", (e)=>{
    e.preventDefault();
    const active = getActiveProfile(store);
    if(!active){
      notice("Create a profile first.", "danger");
      return;
    }

    const updated = upsertProfile(store, {
      id: active.id,
      name: profileName.value,
      jobDescription: jobDescription.value,
      hoursRequired: hoursRequired.value,
      startDate: startDate.value,
      expectedDailyHours: expectedDailyHours.value,
      workdays: readWorkdays(),
      company: company.value,
      school: school.value,
      requirements: requirements.value
    });

    // Basic validation message.
    if(!updated.name || !updated.jobDescription || !updated.hoursRequired || !updated.startDate || !updated.expectedDailyHours){
      notice("Saved, but please ensure required fields are filled for accurate forecasting.", "");
    }else{
      notice("Profile saved.", "ok");
    }

    saveStore(store);
    renderProfileSelect();
    renderStats();
  });

  // Initial render
  renderProfileSelect();
  const active = getActiveProfile(store);
  if(!active){
    notice("Create your first profile to start.", "");
    renderWorkdays(null);
  }else{
    renderFormFromActiveProfile();
  }
  renderStats();

  // If there are no profiles, encourage creation.
  if(Object.keys(store.profiles).length === 0){
    // Keep the UI clean; no auto-create.
  }

  window.addEventListener("internsync:storeUpdated", ()=>{
    store = loadStore();
    renderProfileSelect();
    const active2 = getActiveProfile(store);
    if(!active2){
      notice("Create your first profile to start.", "");
      renderWorkdays(null);
    }else{
      renderFormFromActiveProfile();
    }
    renderStats();
  });
})();
