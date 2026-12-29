/**
 * Tobi Lawson — Editorial console.
 *
 * Every form on this page is generated from content-schema.js. There are no
 * hand-written field bindings, so a field cannot exist in the console without
 * also existing in storage, and vice versa. To add an editable section, add it
 * to the schema and put a `data-cms` attribute on the page element.
 */

import {
  GROUPS, COLLECTIONS, blankItem
} from "/content-schema.js?v=4.1";
import {
  loadContent, publish, seedDoc, normalize,
  esc, slugify, isSupabaseConfigured
} from "/content-store.js?v=4.1";
import {
  subscribeToCloud, currentUser, signIn, signOut, changePassword
} from "/supabase.js?v=3.28.0";
import { proseEditorMarkup, bindProseEditors } from "/prose-editor.js?v=3.30.0";

import { mountStudio } from "/studio.js?v=4.0";

const state = {
  doc: null,
  user: null,
  channel: null,
  dirty: false,
  activeTab: null,
  modal: null // { collectionId, index|null, draftSub: [] }
};

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Tab model — a tab is a group of singleton fields plus any collections bound to it
// ---------------------------------------------------------------------------

function tabs() {
  const list = GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    group: g,
    collections: COLLECTIONS.filter((c) => c.tab === g.id)
  }));
  list.unshift(list.splice(list.findIndex(t=>t.id==="writing"),1)[0],
    {id:"audience",label:"Analytics"}, {id:"evidence",label:"Debt inbox"});
  list.push({ id: "access", label: "Access", group: null, collections: [] });
  list.push({ id: "cloud", label: "Cloud & Backup", group: null, collections: [] });
  return list;
}

// ---------------------------------------------------------------------------
// Field rendering
// ---------------------------------------------------------------------------

function fieldControl(field, value, idPrefix) {
  const id = `${idPrefix}__${field.key}`;
  const v = value ?? "";
  const help = field.help ? `<div class="admin-help meta">${esc(field.help)}</div>` : "";
  const req = field.required ? " required" : "";
  let control;

  switch (field.type) {
    case "textarea":
      control = `<textarea id="${id}" class="admin-textarea" rows="${field.rows || 4}" data-field="${esc(field.key)}"${req}>${esc(v)}</textarea>`;
      break;

    case "prose":
      control = proseEditorMarkup(id, field, v, req);
      break;

    case "select":
      control = `<select id="${id}" class="admin-input" data-field="${esc(field.key)}">
        ${field.options.map((o) => `<option value="${esc(o.value)}"${o.value === v ? " selected" : ""}>${esc(o.label)}</option>`).join("")}
      </select>`;
      break;

    case "cover":
      control = `
        <input type="hidden" data-field="homeCover" value="${esc(v)}">
        <input type="file" hidden data-cover-file accept="image/jpeg,image/png,image/webp">
        <img data-cover-preview alt="Homepage cover preview" style="max-width:100%;max-height:190px;margin:0 auto 16px" ${v ? `src="${esc(v)}"` : "hidden"}>
        <button type="button" id="${id}" class="admin-btn admin-btn-secondary" data-cover-select>${v ? "Change cover" : "Add cover"}</button>
        <button type="button" class="admin-btn admin-btn-secondary" data-cover-remove ${v ? "" : "hidden"}>Remove cover</button>`;
      break;

    case "image":
      control = `
        <div style="display: flex; gap: 0.75rem; align-items: center;">
          <input type="text" id="${id}" class="admin-input" data-field="${esc(field.key)}" value="${esc(v)}" style="flex: 1;" />
          <label class="admin-btn admin-btn-secondary" style="margin: 0; cursor: pointer; flex-shrink: 0;">
            Upload…
            <input type="file" accept="image/*" data-upload-for="${id}" style="display: none;" />
          </label>
        </div>
        <div style="margin-top: 0.75rem;">
          <img data-preview-for="${id}" src="${esc(v)}" alt="" style="max-height: 90px; border: 1px solid var(--line); display: ${v ? "block" : "none"};" />
        </div>`;
      break;

    case "url":
      control = `<input type="url" id="${id}" class="admin-input" data-field="${esc(field.key)}" value="${esc(v)}"${req} />`;
      break;

    case "email":
      control = `<input type="email" id="${id}" class="admin-input" data-field="${esc(field.key)}" value="${esc(v)}"${req} />`;
      break;

    default:
      control = `<input type="text" id="${id}" class="admin-input" data-field="${esc(field.key)}" value="${esc(v)}"${req} />`;
  }

  const proseNote = field.type === "prose"
    ? `<div class="admin-help meta">Select words and press Link, or paste a URL over them. Cmd/Ctrl+K links, Cmd/Ctrl+B bolds. Source shows the plain text that gets stored.</div>`
    : "";

  const hidden = field.showIf ? ' data-show-if="' + esc(JSON.stringify(field.showIf)) + '"' : "";
  return `<div class="admin-form-group"${hidden}>
    <label for="${id}" class="meta">${esc(field.label)}</label>
    ${control}
    ${help}
    ${proseNote}
  </div>`;
}

/** Read every [data-field] control inside a container back into a plain object. */
function readFields(container) {
  const out = {};
  container.querySelectorAll("[data-field]").forEach((el) => {
    out[el.getAttribute("data-field")] = el.value;
  });
  return out;
}

/** Wire image pickers and conditional visibility inside a container. */
function bindHomepageCover(input) {
  const form = input.form;
  const value = form.querySelector('[data-field="homeCover"]');
  const alt = form.querySelector('[data-field="homeCoverAlt"]');
  const preview = form.querySelector("[data-cover-preview]");
  const select = form.querySelector("[data-cover-select]");
  const remove = form.querySelector("[data-cover-remove]");
  const save = form.querySelector('[type="submit"]');
  function update(src) {
    value.value = src;
    alt.value = "";
    for (const field of [value, alt]) field.dispatchEvent(new Event("input", { bubbles: true }));
    value.dispatchEvent(new Event("change"));
    preview.hidden = remove.hidden = !src;
    if (src) preview.src = src;
    else preview.removeAttribute("src");
    select.textContent = src ? "Change cover" : "Add cover";
    toast(src ? "Cover ready. Save Homepage to publish." : "Cover cleared. Save Homepage to remove it.");
  }
  select.onclick = () => input.click();
  remove.onclick = () => { update(""); select.focus(); };
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    input.value = "";
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 1.5 * 1024 * 1024) {
      toast("Choose a JPG, PNG or WebP up to 1.5 MB.");
      return;
    }
    select.disabled = remove.disabled = save.disabled = true;
    try {
      const src = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      });
      const image = new Image();
      image.src = src;
      await image.decode();
      if (input.isConnected) update(src);
    } catch {
      toast("Couldn’t open that image. Your cover is unchanged.");
    } finally {
      select.disabled = remove.disabled = save.disabled = false;
    }
  };
}

function bindFieldBehaviour(container) {
  container.querySelectorAll("[data-cover-file]").forEach(bindHomepageCover);
  container.querySelectorAll("[data-upload-for]").forEach((input) => {
    input.addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 1.5 * 1024 * 1024) {
        toast("That image is over 1.5 MB. Please use a smaller file or paste a URL.");
        e.target.value = "";
        return;
      }
      const reader = new FileReader();
      reader.onload = (evt) => {
        const target = $(input.getAttribute("data-upload-for"));
        if (target) {
          target.value = evt.target.result;
          target.dispatchEvent(new Event("input", { bubbles: true }));
        }
        const preview = container.querySelector(`[data-preview-for="${input.getAttribute("data-upload-for")}"]`);
        if (preview) {
          preview.src = evt.target.result;
          preview.style.display = "block";
        }
        toast("Image attached. Save to apply it.");
      };
      reader.readAsDataURL(file);
    });
  });

  const applyConditionals = () => {
    container.querySelectorAll("[data-show-if]").forEach((group) => {
      const cond = JSON.parse(group.getAttribute("data-show-if"));
      const driver = container.querySelector(`[data-field="${cond.key}"]`);
      if (!driver) return;
      const value = driver.value;
      const visible = "notEquals" in cond ? value !== cond.notEquals : value === cond.equals;
      group.style.display = visible ? "" : "none";
    });
  };
  bindProseEditors(container);

  container.querySelectorAll("[data-field]").forEach((el) => {
    el.addEventListener("change", applyConditionals);
    el.addEventListener("input", () => {
      state.dirty = true;
      // Settings panels are re-rendered from state.doc whenever a tab is
      // clicked, so an edit that lives only in the DOM is destroyed by the
      // next tab switch. Keep state.doc current on every keystroke; Save
      // still controls what reaches the cloud.
      const form = el.closest("form[data-group]");
      if (form) state.doc.settings[el.getAttribute("data-field")] = el.value;
    });
  });
  applyConditionals();
}

// ---------------------------------------------------------------------------
// Console rendering
// ---------------------------------------------------------------------------

function renderConsole() {
  const tabList = tabs();
  if (!state.activeTab) state.activeTab = tabList[0].id;

  $("adminTabs").innerHTML = tabList.slice(0,3)
    .map((t) => `<button class="admin-tab-btn${t.id === state.activeTab ? " active" : ""}" data-tab="${esc(t.id)}">${esc(t.label)}</button>`)
    .join("");

  const menu=document.createElement("select");
  menu.setAttribute("aria-label","Site settings");
  menu.add(new Option("Site settings", "", false, false));
  menu.options[0].disabled=true;
  for(const tab of tabList.slice(3)) menu.add(new Option(tab.label,tab.id,false,tab.id===state.activeTab));
  if(tabList.slice(0,3).some(t=>t.id===state.activeTab))menu.selectedIndex=0;
  menu.onchange=()=>{state.activeTab=menu.value;renderConsole()};
  $("adminTabs").append(menu);

  $("adminPanels").innerHTML = tabList.filter(t=>t.id===state.activeTab)
    .map((t) => `<div class="admin-tab-content${t.id === state.activeTab ? " active" : ""}" data-panel="${esc(t.id)}">${renderPanel(t)}</div>`)
    .join("");

  $("adminTabs").querySelectorAll(".admin-tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.getAttribute("data-tab");
      renderConsole();
    });
  });

  bindPanels();
  const studio = $("adminPanels").querySelector(".studio");
  if(studio) mountStudio(studio,state.activeTab);
}

function renderPanel(tab) {
  if(["audience","evidence"].includes(tab.id))return '<section class="studio"></section>';
  if (tab.id === "access") return renderAccessPanel();
  if (tab.id === "cloud") return renderCloudPanel();

  const g = tab.group;
  // Keep legacy fields in the stored document for backwards compatibility.
  const visible={
    home:["homeHeroSubtitle","homeCover","homeCoverAlt","homeCurrentlyLabel","homeWritingMore","homeProjectsMore","homeHeroImage","homeHeroImageAlt"],
    brand:["siteTitle","contactEmail","navWriting","navProjects","navAbout"],
    footer:g.fields.filter(f=>f.key.startsWith("footerLink")).map(f=>f.key),
    writing:g.fields.filter(f=>!f.key.startsWith("writingCatalog")).map(f=>f.key)
  };
  const fields=g.fields.filter(f=>!visible[g.id]||visible[g.id].includes(f.key)).map(f=>({
    ...f,...({
      homeHeroSubtitle:{label:"Introduction"},
      homeHeroImage:{label:"About portrait",help:"Shown when no separate About photo is set."},
      homeHeroImageAlt:{label:"Portrait description"}
    }[f.key]||{})
  }));
  const descriptions={home:"Leave the cover empty for a text-only introduction. Edit the current note in Projects.",brand:"The site name, contact address and primary links.",writing:"Archive, article and newsletter settings.",footer:"Links in the More menu."};
  const form = `
    <div class="admin-card" style="max-width: 100%;">
      <h2>${esc(g.heading)}</h2>
      <p>${esc(descriptions[g.id]||g.blurb)}</p>
      <form data-group="${esc(g.id)}">
        ${fields.map((f) => fieldControl(f, state.doc.settings[f.key], `set_${g.id}`)).join("")}
        <button type="submit" class="admin-btn" style="margin-top: 1rem;">Save ${esc(g.label)}</button>
      </form>
    </div>`;

  const lists = tab.collections.map(renderCollectionCard).join("");
  return tab.id === "writing" ? lists + '<details class="archive-options"><summary>Archive and newsletter settings</summary>' + form + "</details>" : form + lists;
}

function renderCollectionCard(col) {
  const items = state.doc.collections[col.id] || [];
  return `
    <div class="admin-card" style="max-width: 100%; margin-top: 2rem;">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap;">
        <div>
          <h2>${esc(col.heading)}</h2>
          <p>${esc(col.blurb)}</p>
        </div>
        <button class="admin-btn" data-add="${esc(col.id)}" style="flex-shrink: 0;">+ Add ${esc(col.singular)}</button>
      </div>
      ${col.id==="posts"?'<label class="essay-search"><input type="search" placeholder="Find an essay by title or summary" aria-label="Search essays"><output>'+items.length+' essays</output></label>':""}
      <div class="admin-list" style="display: grid; gap: 1rem; margin-top: 1.5rem;">
        ${items.length ? items.map((item, i) => renderCollectionRow(col, item, i, items.length)).join("")
                       : `<div class="meta" style="color: var(--text-muted); padding: 1.5rem 0;">Nothing here yet. Click “+ Add ${esc(col.singular)}”.</div>`}
      </div>
    </div>`;
}

function renderCollectionRow(col, item, index, total) {
  const sub = col.subCollection ? (item[col.subCollection.id] || []) : null;
  return `
    <div style="background: var(--bg); border: 1px solid var(--line); padding: 1.25rem; display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem;">
      <div style="min-width: 0;">
        <span class="meta" style="color: var(--accent); display: block; margin-bottom: 0.25rem;">${esc(item[col.subtitleField] || "")}</span>
        <h4 style="font-size: 1.15rem; margin-bottom: 0.5rem;">${esc(item[col.titleField] || "Untitled")}</h4>
        <p style="font-size: 0.95rem; color: var(--text-muted); line-height: 1.5;">${esc(item[col.bodyField] || "")}</p>
        ${sub ? `<div class="meta" style="margin-top: 0.5rem; color: var(--text-muted);">${sub.length} ${esc(col.subCollection.label.toLowerCase())}</div>` : ""}
        ${index === 0 && col.id === "books" ? `<div class="meta" style="margin-top: 0.5rem; color: var(--accent);">Featured on the books page</div>` : ""}
      </div>
      <div class="row-actions">
        <button class="admin-btn admin-btn-secondary" data-edit="${esc(col.id)}" data-index="${index}">Edit</button>
        <details><summary aria-label="More actions for ${esc(item[col.titleField])}">•••</summary><div>
        <button class="admin-btn admin-btn-secondary" data-move="${esc(col.id)}" data-index="${index}" data-dir="-1" ${index === 0 ? "disabled" : ""} title="Move up">↑</button>
        <button class="admin-btn admin-btn-secondary" data-move="${esc(col.id)}" data-index="${index}" data-dir="1" ${index === total - 1 ? "disabled" : ""} title="Move down">↓</button>
        <button class="admin-btn admin-btn-danger" data-delete="${esc(col.id)}" data-index="${index}">Delete</button>
        </div></details>
      </div>
    </div>`;
}

function renderAccessPanel() {
  return `
    <div class="admin-card" style="max-width: 100%;">
      <h2>Console Account</h2>
      <p>Signed in as <strong>${esc(state.user?.email || "unknown")}</strong>. A new password takes effect on every device the next time it signs in.</p>
      <form data-password-form>
        <div class="admin-form-group">
          <label for="newPassword" class="meta">New Password</label>
          <input type="password" id="newPassword" class="admin-input" autocomplete="new-password" minlength="12" required />
          <div class="admin-help meta">At least 12 characters.</div>
        </div>
        <div class="admin-form-group">
          <label for="confirmPassword" class="meta">Confirm New Password</label>
          <input type="password" id="confirmPassword" class="admin-input" autocomplete="new-password" required />
        </div>
        <button type="submit" class="admin-btn">Change Password</button>
      </form>
      <div style="margin-top: 2rem; padding-top: 1.5rem; border-top: 1px solid var(--line);">
        <div class="meta" style="color: var(--text-muted); line-height: 1.6;">
          The database only accepts saves from accounts listed in the <code>site_admins</code> table.
          Visitors, and anyone reading the page source, can read the site but cannot change it.
        </div>
      </div>
    </div>`;
}

function renderCloudPanel() {
  const stamp = state.doc.updatedAt && state.doc.updatedAt !== new Date(0).toISOString()
    ? new Date(state.doc.updatedAt).toLocaleString()
    : "never";
  return `
    <div class="admin-card" style="max-width: 100%;">
      <h2>Cloud & Backup</h2>
      <p>Cloud sync: <strong>${isSupabaseConfigured ? "connected to Supabase" : "not configured — this device only"}</strong>. Last published: <strong>${esc(stamp)}</strong>.</p>
      <div style="display: flex; gap: 1rem; flex-wrap: wrap; margin-top: 1.5rem;">
        <button class="admin-btn admin-btn-secondary" data-export>Download JSON Backup</button>
        <label class="admin-btn admin-btn-secondary" style="margin: 0; cursor: pointer;">
          Restore From Backup…
          <input type="file" accept="application/json" data-import style="display: none;" />
        </label>
        <button class="admin-btn admin-btn-secondary" data-repush>Re-publish Everything</button>
        <button class="admin-btn admin-btn-danger" data-reset>Reset To Factory Defaults</button>
      </div>
      <div class="admin-help meta" style="margin-top: 1.5rem;">
        “Re-publish everything” pushes this device's copy over the cloud copy — useful if two devices
        have drifted apart and you know which one is right.
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
// Panel behaviour
// ---------------------------------------------------------------------------

function bindPanels() {
  const root = $("adminPanels");
  bindFieldBehaviour(root);
  root.querySelectorAll(".row-actions details").forEach(menu=>{
    menu.addEventListener("toggle",()=>{
      if(menu.open)root.querySelectorAll(".row-actions details[open]").forEach(d=>{if(d!==menu)d.open=false});
    });
    menu.onkeydown=e=>{if(e.key==="Escape"){menu.open=false;menu.querySelector("summary").focus()}};
  });
  const search=root.querySelector(".essay-search input");
  if(search)search.oninput=()=>{
    const rows=root.querySelectorAll(".admin-list>div");
    let count=0;
    for(const row of rows){
      row.hidden=!row.textContent.toLowerCase().includes(search.value.trim().toLowerCase());
      if(!row.hidden)count++;
    }
    search.nextElementSibling.textContent=count+" essays";
  };

  root.querySelectorAll("form[data-group]").forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      Object.assign(state.doc.settings, readFields(form));
      await save(`${GROUPS.find((g) => g.id === form.getAttribute("data-group")).label} saved.`);
    });
  });

  root.querySelectorAll("[data-add]").forEach((btn) =>
    btn.addEventListener("click", () => openItemModal(btn.getAttribute("data-add"), null)));

  root.querySelectorAll("[data-edit]").forEach((btn) =>
    btn.addEventListener("click", () =>
      openItemModal(btn.getAttribute("data-edit"), Number(btn.getAttribute("data-index")))));

  root.querySelectorAll("[data-delete]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const col = COLLECTION(btn.getAttribute("data-delete"));
      const index = Number(btn.getAttribute("data-index"));
      const item = state.doc.collections[col.id][index];
      if (!confirm(`Delete “${item[col.titleField] || col.singular}”? This cannot be undone.`)) return;
      state.doc.collections[col.id].splice(index, 1);
      await save(`${col.singular} deleted.`);
    }));

  root.querySelectorAll("[data-move]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const col = COLLECTION(btn.getAttribute("data-move"));
      const index = Number(btn.getAttribute("data-index"));
      const target = index + Number(btn.getAttribute("data-dir"));
      const items = state.doc.collections[col.id];
      if (target < 0 || target >= items.length) return;
      [items[index], items[target]] = [items[target], items[index]];
      await save("Order updated.");
    }));

  const passwordForm = root.querySelector("[data-password-form]");
  if (passwordForm) {
    passwordForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const next = $("newPassword").value;
      if (next !== $("confirmPassword").value) return toast("Those two passwords don't match.");
      if (next.length < 12) return toast("Use at least 12 characters.");
      const { error } = await changePassword(next);
      if (error) return toast(`Password not changed: ${error.message}`);
      passwordForm.reset();
      toast("Password changed. Use the new one next time you sign in.");
    });
  }

  const exportBtn = root.querySelector("[data-export]");
  if (exportBtn) exportBtn.addEventListener("click", exportBackup);

  const importInput = root.querySelector("[data-import]");
  if (importInput) importInput.addEventListener("change", importBackup);

  const repush = root.querySelector("[data-repush]");
  if (repush) repush.addEventListener("click", async () => {
    if (!confirm("Overwrite the cloud copy with this device's content?")) return;
    await save("Re-published to the cloud.");
  });

  const reset = root.querySelector("[data-reset]");
  if (reset) reset.addEventListener("click", async () => {
    if (!confirm("Reset ALL content to factory defaults? Download a backup first if you're unsure.")) return;
    state.doc = seedDoc();
    await save("Content reset to factory defaults.");
  });
}

const COLLECTION = (id) => COLLECTIONS.find((c) => c.id === id);

// ---------------------------------------------------------------------------
// Add / edit modal
// ---------------------------------------------------------------------------

function openItemModal(collectionId, index) {
  const col = COLLECTION(collectionId);
  const existing = index === null ? null : state.doc.collections[col.id][index];
  const item = existing ? { ...existing } : blankItem(col.fields);
  const draftKey = collectionId==="posts" ? "essay-draft:"+state.user.id+":"+(existing?.id||"new") : null;
  if(draftKey){
    try{
      const draft=JSON.parse(localStorage.getItem(draftKey));
      if(draft && confirm("Restore the local draft from "+new Date(draft.time).toLocaleString()+"?")) Object.assign(item,draft.fields);
    }catch{}
  }
  $("itemModal").classList.toggle("essay-mode",!!draftKey);
  const wasDirty=state.dirty;

  state.modal = {
    collectionId,
    draftKey,
    wasDirty,
    index,
    draftSub: col.subCollection ? JSON.parse(JSON.stringify(existing?.[col.subCollection.id] || [])) : null
  };

  $("modalTitle").textContent = `${existing ? "Edit" : "Add"} ${col.singular}`;
  $("modalBody").innerHTML =
    col.fields.map((f) => fieldControl(f, item[f.key], "item")).join("") +
    (col.subCollection ? renderSubEditor(col.subCollection, state.modal.draftSub) : "");

  bindFieldBehaviour($("modalBody"));
  if (col.subCollection) bindSubEditor(col.subCollection);

  const body=$("modalBody");
  body.oninput=draftKey?()=>{
    const note=body.querySelector("[data-draft]");
    try{
      localStorage.setItem(draftKey,JSON.stringify({time:Date.now(),fields:readFields(body)}));
      note.textContent="Draft saved on this device";
    }catch{note.textContent="Local save unavailable. Keep this tab open."}
  }:null;
  if(draftKey){
    const groups=[...body.children];
    const details=document.createElement("details");
    details.innerHTML="<summary>Publication details</summary>";
    details.append(...groups.slice(1,-1));
    body.append(details);
    body.insertAdjacentHTML("afterbegin",'<small data-draft>Local draft · Publish when ready</small>');
  }
  $("itemModal").style.display = "flex";
  $("itemModal").scrollTop=0;
  const first = $("modalBody").querySelector("input, textarea, select");
  if (first) first.focus();
}

function closeItemModal() {
  $("itemModal").style.display = "none";
  if(state.modal?.draftKey)state.dirty=state.modal.wasDirty;
  $("modalBody").oninput=null;
  $("modalBody").replaceChildren();
  state.modal = null;
}

function renderSubEditor(sub, items) {
  return `
    <div style="margin-top: 2rem; padding-top: 1.5rem; border-top: 1px solid var(--line);">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
        <h3 style="font-size: 1.2rem;">${esc(sub.label)}</h3>
        <button type="button" class="admin-btn admin-btn-secondary" data-sub-add>+ Add ${esc(sub.singular)}</button>
      </div>
      <div data-sub-list style="display: grid; gap: 1rem;">
        ${items.map((item, i) => renderSubRow(sub, item, i)).join("")}
      </div>
    </div>`;
}

function renderSubRow(sub, item, index) {
  return `
    <div data-sub-row="${index}" style="border: 1px solid var(--line); padding: 1rem; background: var(--bg);">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
        <span class="meta" style="color: var(--text-muted);">${esc(sub.singular)} ${index + 1}</span>
        <div style="display: flex; gap: 0.4rem;">
          <button type="button" class="admin-btn admin-btn-secondary" data-sub-move="${index}" data-dir="-1" title="Move up">↑</button>
          <button type="button" class="admin-btn admin-btn-secondary" data-sub-move="${index}" data-dir="1" title="Move down">↓</button>
          <button type="button" class="admin-btn admin-btn-danger" data-sub-remove="${index}">Remove</button>
        </div>
      </div>
      <input type="hidden" data-sub-id value="${esc(item.id || "")}" />
      ${sub.fields.map((f) => fieldControl(f, item[f.key], `sub${index}`)).join("")}
    </div>`;
}

/** Read the sub-rows out of the DOM so edits survive add/remove/reorder. */
function captureSub(sub) {
  const rows = [];
  $("modalBody").querySelectorAll("[data-sub-row]").forEach((row) => {
    // Carry the existing id through, so renaming a chapter doesn't change its URL.
    const item = { id: row.querySelector("[data-sub-id]")?.value || "" };
    sub.fields.forEach((f) => {
      const el = row.querySelector(`[data-field="${f.key}"]`);
      item[f.key] = el ? el.value : (f.default ?? "");
    });
    if (!item.id) delete item.id; // let normalize() mint one from the title
    rows.push(item);
  });
  return rows;
}

function bindSubEditor(sub) {
  const body = $("modalBody");
  const refresh = () => {
    const list = body.querySelector("[data-sub-list]");
    list.innerHTML = state.modal.draftSub.map((item, i) => renderSubRow(sub, item, i)).join("");
    bindFieldBehaviour(list);
    bindSubButtons();
  };

  const bindSubButtons = () => {
    body.querySelectorAll("[data-sub-remove]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.modal.draftSub = captureSub(sub);
        state.modal.draftSub.splice(Number(btn.getAttribute("data-sub-remove")), 1);
        refresh();
      }));

    body.querySelectorAll("[data-sub-move]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.modal.draftSub = captureSub(sub);
        const i = Number(btn.getAttribute("data-sub-move"));
        const t = i + Number(btn.getAttribute("data-dir"));
        if (t < 0 || t >= state.modal.draftSub.length) return;
        [state.modal.draftSub[i], state.modal.draftSub[t]] = [state.modal.draftSub[t], state.modal.draftSub[i]];
        refresh();
      }));
  };

  const addBtn = body.querySelector("[data-sub-add]");
  if (addBtn) addBtn.addEventListener("click", () => {
    state.modal.draftSub = captureSub(sub);
    state.modal.draftSub.push(blankItem(sub.fields));
    refresh();
  });

  bindSubButtons();
}

async function submitItemModal(e) {
  e.preventDefault();
  const { collectionId, index } = state.modal;
  const col = COLLECTION(collectionId);

  // Only read the top-level fields, not the sub-rows, which share [data-field].
  const values = {};
  col.fields.forEach((f) => {
    const el = $("modalBody").querySelector(`#item__${f.key}`);
    if (el) values[f.key] = el.value;
  });

  if (!String(values[col.titleField] || "").trim()) {
    return toast(`${col.singular} needs a ${col.titleField}.`);
  }

  const items = state.doc.collections[col.id];
  const existing = index === null ? null : items[index];

  const item = {
    ...(existing || {}),
    ...values,
    id: existing?.id || uniqueId(items, slugify(values[col.titleField]))
  };

  if (col.subCollection) item[col.subCollection.id] = captureSub(col.subCollection);

  // Give new essays their own page if no URL was supplied. The server's render
  // job builds /writing/<id>.html from writing/post.html within a minute.
  if (col.id === "posts" && !String(item.url || "").trim()) {
    item.url = `/writing/${item.id}.html`;
  }

  if (existing) items[index] = item;
  else items.unshift(item);

  const draftKey=state.modal.draftKey;
  closeItemModal();
  const published=await save(`${col.singular} saved.`);
  if(published && draftKey)try{localStorage.removeItem(draftKey)}catch{}
}

function uniqueId(items, base) {
  let id = base;
  let n = 2;
  while (items.some((i) => i.id === id)) id = `${base}-${n++}`;
  return id;
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

async function save(successMessage) {
  const result = await publish(state.doc);
  state.dirty = false;
  renderConsole();

  if (result.success) toast(successMessage);
  else if (result.offline) toast("Saved on this device. Cloud sync isn't configured.");
  // 42501 is Postgres refusing the write under row-level security.
  else if (result.error?.code === "42501") toast("Saved on this device, but this account isn't allowed to publish. Add it to site_admins.");
  else toast(`Saved on this device, but the cloud rejected it: ${result.error?.message || "check the site_content table exists"}`);
  return result.success;
}

// ---------------------------------------------------------------------------
// Backup
// ---------------------------------------------------------------------------

function exportBackup() {
  const blob = new Blob([JSON.stringify(state.doc, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `tobi-lawson-content-${new Date().toISOString().split("T")[0]}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast("Backup downloaded.");
}

function importBackup(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (evt) => {
    let parsed;
    try {
      parsed = JSON.parse(evt.target.result);
    } catch {
      return toast("That file isn't valid JSON.");
    }
    if (!parsed || !parsed.settings) return toast("That doesn't look like a site backup.");
    if (!confirm("Replace all current content with this backup?")) return;

    state.doc = normalize(parsed);
    await save("Backup restored.");
  };
  reader.readAsText(file);
  e.target.value = "";
}

// ---------------------------------------------------------------------------
// Auth & boot
// ---------------------------------------------------------------------------

async function openConsole() {
  $("authOverlay").style.display = "none";
  $("adminConsole").style.display = "block";

  const pill = $("cloudStatusIndicator");
  if (pill) {
    pill.className = isSupabaseConfigured ? "cloud-status-pill meta" : "cloud-status-pill offline meta";
    pill.textContent = isSupabaseConfigured ? "Cloud connected" : "💾 This device only";
  }

  renderConsole();

  if (state.channel) return;
  state.channel = subscribeToCloud(async () => {
    // Don't yank content out from under an open modal or a half-typed form.
    if (state.modal || state.dirty || state.activeTab==="evidence") return;
    state.doc = await loadContent() || state.doc;
    renderConsole();
    toast("Synced changes from another device.");
  });
}

async function init() {
  state.doc = (await loadContent()) || seedDoc();

  const authForm = $("authForm");
  const email = $("emailInput");
  const password = $("passwordInput");
  const error = $("authError");

  // Supabase keeps the session in localStorage and refreshes it, so a signed-in
  // device goes straight to the console.
  state.user = await currentUser();
  if (state.user) await openConsole();

  authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const { user } = await signIn(email.value.trim(), password.value);
    if (!user) {
      error.style.display = "block";
      password.value = "";
      password.focus();
      return;
    }
    error.style.display = "none";
    password.value = "";
    state.user = user;
    await openConsole();
  });

  $("logoutBtn").addEventListener("click", async () => {
    await signOut();
    state.user = null;
    $("adminPanels").replaceChildren();
    closeItemModal();
    $("adminConsole").style.display = "none";
    $("authOverlay").style.display = "flex";
  });

  $("itemForm").addEventListener("submit", submitItemModal);
  $("modalCancel").addEventListener("click", closeItemModal);
  $("modalClose").addEventListener("click", closeItemModal);
  $("itemModal").addEventListener("click", (e) => {
    if (e.target === $("itemModal")) closeItemModal();
  });
  document.addEventListener("keydown", (e) => {
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"&&state.modal?.draftKey){
      e.preventDefault();$("modalBody").dispatchEvent(new Event("input"));return;
    }
    if(e.key==="Escape"&&!e.defaultPrevented&&document.querySelector(".focus-mode")&&!document.querySelector("dialog[open]")){
      document.querySelector(".focus-mode [data-focus]").click();return;
    }
    if (e.key === "Escape" && state.modal && !document.querySelector("dialog[open]") && !e.defaultPrevented) closeItemModal();
  });

  window.addEventListener("beforeunload", (e) => {
    if (state.dirty) { e.preventDefault(); e.returnValue = ""; }
  });
}

let toastTimer;
function toast(message) {
  const el = $("toastNotification");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 4000);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
